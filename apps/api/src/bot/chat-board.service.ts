import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Bot, Context, InlineKeyboard } from 'grammy';
import type { ChatBoard } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { expandCityFilter } from '../shared/city';
import { TelegramSender } from './telegram-sender';
import {
  BOARD_CITIES,
  boardCopy,
  boardLang,
  boardText,
  cityLabel,
  widgetData,
  widgetHtml,
  type BoardGame,
  type BoardLang,
} from './chat-board-messages';

const BOARD_MAX_GAMES = 10;
const BOARD_HORIZON_MS = 14 * 24 * 60 * 60 * 1000;
/** Coalesce bursts of game changes into one refresh. */
const TOUCH_DEBOUNCE_MS = 3000;

/** Writes to these models can change what a board shows. */
const WATCHED_MODELS = new Set(['Game', 'GameParticipant', 'GameReservation', 'Venue']);
const WRITE_ACTIONS = new Set([
  'create',
  'createMany',
  'update',
  'updateMany',
  'upsert',
  'delete',
  'deleteMany',
]);

/** Callback data: `bc:<cityIndex>:<b|w>` (b = text board, w = widget). */
const CB_PREFIX = 'bc:';

/**
 * Live list of upcoming games in a Telegram chat.
 *
 * Group: add the bot, a member picks the city (later changes: admins only), the bot posts a board and
 * pins it, then keeps it up to date. `/widget` sends the same list as a
 * Telegram widget (Bot API 10.4). Telegram allows widgets in private chats
 * now and in groups on the test server only (BOT_TEST_ENV=1).
 */
@Injectable()
export class ChatBoardService implements OnModuleDestroy {
  private readonly logger = new Logger(ChatBoardService.name);
  /** Last content sent per chat, to skip edits that change nothing. */
  private readonly lastSent = new Map<string, string>();
  private touchTimer: NodeJS.Timeout | null = null;
  private refreshing = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: TelegramSender,
    private readonly config: ConfigService,
  ) {
    this.sender.onSetup((bot) => this.register(bot));
    // Every write that can move a game or a seat refreshes the boards, from
    // any code path (players, hosts, admins, scheduler).
    this.prisma.$use(async (params, next) => {
      const result = await next(params);
      if (params.model && WATCHED_MODELS.has(params.model) && WRITE_ACTIONS.has(params.action)) {
        this.touch();
      }
      return result;
    });
  }

  onModuleDestroy() {
    if (this.touchTimer) clearTimeout(this.touchTimer);
  }

  /** Call after any change to games or seats. Cheap, debounced. */
  touch() {
    if (!this.sender.isReady() || this.touchTimer) return;
    this.touchTimer = setTimeout(() => {
      this.touchTimer = null;
      void this.refreshAll();
    }, TOUCH_DEBOUNCE_MS);
  }

  /** Safety net: catches games that started and anything touch() missed. */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async cron() {
    if (this.sender.isReady()) await this.refreshAll();
  }

  /* ------------------------------ handlers ------------------------------ */

  private register(bot: Bot<Context>) {
    bot.on('my_chat_member', async (ctx) => {
      const chat = ctx.chat;
      const status = ctx.myChatMember.new_chat_member.status;
      const old = ctx.myChatMember.old_chat_member.status;
      if (chat.type !== 'group' && chat.type !== 'supergroup') return;
      if (status === 'left' || status === 'kicked') {
        await this.prisma.chatBoard.deleteMany({ where: { chatId: BigInt(chat.id) } });
        this.lastSent.delete(String(chat.id));
        return;
      }
      if (old === 'left' || old === 'kicked') {
        await this.sendCityPicker(ctx, chat.id, boardLang(ctx.from?.language_code), 'b');
      }
    });

    bot.command(['games', 'city'], async (ctx) => {
      const lang = boardLang(ctx.from?.language_code);
      const board = await this.find(ctx.chat.id);
      if (ctx.message?.text?.startsWith('/city') || !board) {
        await this.sendCityPicker(ctx, ctx.chat.id, board ? (board.lang as BoardLang) : lang, 'b');
        return;
      }
      await this.postBoard(bot, board);
    });

    bot.command('widget', async (ctx) => {
      const board = await this.find(ctx.chat.id);
      if (!board) {
        await this.sendCityPicker(ctx, ctx.chat.id, boardLang(ctx.from?.language_code), 'w');
        return;
      }
      await this.postWidget(bot, board);
    });

    bot.callbackQuery(/^bc:(\d+):([bw])$/, async (ctx) => {
      const chat = ctx.chat;
      const msg = ctx.callbackQuery.message;
      const city = BOARD_CITIES[Number(ctx.match[1])];
      const mode = ctx.match[2] as 'b' | 'w';
      if (!chat || !msg || !city) {
        await ctx.answerCallbackQuery();
        return;
      }
      const lang = boardLang(ctx.from.language_code);
      const existing = await this.find(chat.id);
      // First pick: any member. Changing a city already set: admins only.
      if (
        existing &&
        existing.city !== city &&
        chat.type !== 'private' &&
        !(await this.isAdmin(bot, chat.id, ctx.from.id))
      ) {
        await ctx.answerCallbackQuery({ text: boardCopy(lang).adminsOnly, show_alert: true });
        return;
      }
      await ctx.answerCallbackQuery();

      const board = await this.prisma.chatBoard.upsert({
        where: { chatId: BigInt(chat.id) },
        create: { chatId: BigInt(chat.id), chatType: chat.type, city, lang },
        update: { city, lang, chatType: chat.type },
      });
      this.lastSent.delete(String(chat.id));

      if (mode === 'w') {
        await ctx.api.deleteMessage(chat.id, msg.message_id).catch(() => undefined);
        await this.postWidget(bot, board);
        return;
      }
      // The picker becomes the board. Drop the previous board, if any.
      if (existing?.messageId && existing.messageId !== msg.message_id) {
        await ctx.api.unpinChatMessage(chat.id, existing.messageId).catch(() => undefined);
        await ctx.api.deleteMessage(chat.id, existing.messageId).catch(() => undefined);
      }
      const saved = await this.prisma.chatBoard.update({
        where: { chatId: board.chatId },
        data: { messageId: msg.message_id },
      });
      await this.renderBoard(bot, saved, await this.loadGames(saved.city));
      await this.pin(bot, chat.id, msg.message_id);
      if (saved.widgetMessageId) await this.renderWidget(bot, saved, await this.loadGames(city));
    });
  }

  private async sendCityPicker(ctx: Context, chatId: number, lang: BoardLang, mode: 'b' | 'w') {
    const kb = new InlineKeyboard();
    BOARD_CITIES.forEach((c, i) => kb.text(cityLabel(c, lang), `${CB_PREFIX}${i}:${mode}`));
    await ctx.api
      .sendMessage(chatId, `🏐 ${boardCopy(lang).pickCity}`, { reply_markup: kb })
      .catch((err) => this.logger.warn(`city picker failed in ${chatId}: ${(err as Error).message}`));
  }

  private async isAdmin(bot: Bot<Context>, chatId: number, userId: number): Promise<boolean> {
    try {
      const m = await bot.api.getChatMember(chatId, userId);
      return m.status === 'creator' || m.status === 'administrator';
    } catch {
      return false;
    }
  }

  private async pin(bot: Bot<Context>, chatId: number | bigint, messageId: number) {
    await bot.api
      .pinChatMessage(Number(chatId), messageId, { disable_notification: true })
      .catch((err) => this.logger.log(`pin skipped in ${chatId}: ${(err as Error).message}`));
  }

  private find(chatId: number | bigint) {
    return this.prisma.chatBoard.findUnique({ where: { chatId: BigInt(chatId) } });
  }

  /* ------------------------------- posting ------------------------------- */

  /** Send a fresh board message, pin it, and forget the old one. */
  private async postBoard(bot: Bot<Context>, board: ChatBoard) {
    const games = await this.loadGames(board.city);
    const lang = board.lang as BoardLang;
    const chatId = Number(board.chatId);
    try {
      const sent = await bot.api.sendMessage(
        chatId,
        boardText({ city: board.city, lang, games, botUsername: this.sender.getUsername() }),
        {
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
          reply_markup: this.openButton(lang),
        },
      );
      if (board.messageId) {
        await bot.api.unpinChatMessage(chatId, board.messageId).catch(() => undefined);
        await bot.api.deleteMessage(chatId, board.messageId).catch(() => undefined);
      }
      await this.prisma.chatBoard.update({
        where: { chatId: board.chatId },
        data: { messageId: sent.message_id },
      });
      this.lastSent.delete(String(chatId));
      await this.pin(bot, chatId, sent.message_id);
    } catch (err) {
      this.logger.warn(`postBoard(${chatId}) failed: ${(err as Error).message}`);
    }
  }

  private async postWidget(bot: Bot<Context>, board: ChatBoard) {
    const username = this.sender.getUsername();
    const lang = board.lang as BoardLang;
    const chatId = Number(board.chatId);
    if (!username) return;
    const games = await this.loadGames(board.city);
    const title = `🏐 ${boardCopy(lang).title} · ${cityLabel(board.city, lang)}`;
    try {
      // grammY has no typed sendWidget yet; raw calls go through by name.
      const raw = bot.api.raw as unknown as Record<string, (p: object) => Promise<{ message_id: number }>>;
      const sent = await raw.sendWidget({
        chat_id: chatId,
        html: widgetHtml({ lang, botUsername: username }),
        chat_data: widgetData({ city: board.city, lang, games }),
        caption: `${title}\nhttps://t.me/${username}`,
        reply_markup: this.openButton(lang),
      });
      await this.prisma.chatBoard.update({
        where: { chatId: board.chatId },
        data: { widgetMessageId: sent.message_id },
      });
      if (board.widgetMessageId) {
        await bot.api.deleteMessage(chatId, board.widgetMessageId).catch(() => undefined);
      }
    } catch (err) {
      this.logger.warn(`sendWidget(${chatId}) failed: ${(err as Error).message}`);
      await bot.api
        .sendMessage(chatId, boardCopy(lang).widgetsUnsupported)
        .catch(() => undefined);
    }
  }

  private openButton(lang: BoardLang): InlineKeyboard | undefined {
    return this.sender.openAppButton(boardCopy(lang).open);
  }

  /* ------------------------------ refreshing ----------------------------- */

  async refreshAll() {
    const bot = this.sender.getBot();
    if (!bot || this.refreshing) return;
    this.refreshing = true;
    try {
      const boards = await this.prisma.chatBoard.findMany();
      const byCity = new Map<string, BoardGame[]>();
      for (const b of boards) {
        if (!byCity.has(b.city)) byCity.set(b.city, await this.loadGames(b.city));
        const games = byCity.get(b.city)!;
        if (b.messageId) await this.renderBoard(bot, b, games);
        if (b.widgetMessageId) await this.renderWidget(bot, b, games);
      }
    } catch (err) {
      this.logger.warn(`refreshAll failed: ${(err as Error).message}`);
    } finally {
      this.refreshing = false;
    }
  }

  private async renderBoard(bot: Bot<Context>, b: ChatBoard, games: BoardGame[]) {
    if (!b.messageId) return;
    const lang = b.lang as BoardLang;
    const text = boardText({ city: b.city, lang, games, botUsername: this.sender.getUsername() });
    const key = `${b.chatId}:b`;
    if (this.lastSent.get(key) === text) return;
    try {
      await bot.api.editMessageText(Number(b.chatId), b.messageId, text, {
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        reply_markup: this.openButton(lang),
      });
      this.lastSent.set(key, text);
    } catch (err) {
      const m = (err as Error).message;
      if (m.includes('not modified')) this.lastSent.set(key, text);
      else if (m.includes('message to edit not found')) {
        await this.prisma.chatBoard.update({ where: { chatId: b.chatId }, data: { messageId: null } });
      } else this.logger.warn(`board edit ${b.chatId} failed: ${m}`);
    }
  }

  private async renderWidget(bot: Bot<Context>, b: ChatBoard, games: BoardGame[]) {
    if (!b.widgetMessageId) return;
    const data = widgetData({ city: b.city, lang: b.lang as BoardLang, games });
    const key = `${b.chatId}:w`;
    if (this.lastSent.get(key) === data) return;
    try {
      const raw = bot.api.raw as unknown as Record<string, (p: object) => Promise<unknown>>;
      await raw.editMessageWidgetData({
        chat_id: Number(b.chatId),
        message_id: b.widgetMessageId,
        chat_data: data,
      });
      this.lastSent.set(key, data);
    } catch (err) {
      const m = (err as Error).message;
      if (m.includes('not modified')) this.lastSent.set(key, data);
      else if (m.includes('not found')) {
        await this.prisma.chatBoard.update({ where: { chatId: b.chatId }, data: { widgetMessageId: null } });
      } else this.logger.warn(`widget edit ${b.chatId} failed: ${m}`);
    }
  }

  /** Upcoming open, public games in a city with taken seats. */
  async loadGames(city: string): Promise<BoardGame[]> {
    const now = new Date();
    const aliases = expandCityFilter(city, this.config.get<string>('DEFAULT_CITY'));
    const games = await this.prisma.game.findMany({
      where: {
        status: { in: ['OPEN', 'FULL'] },
        isClosed: false,
        startAt: { gte: now, lte: new Date(now.getTime() + BOARD_HORIZON_MS) },
        venue: { city: { in: aliases } },
      },
      orderBy: { startAt: 'asc' },
      take: BOARD_MAX_GAMES,
      select: {
        id: true,
        startAt: true,
        spotsTotal: true,
        isTraining: true,
        venue: { select: { name: true } },
        _count: { select: { participants: true, reservations: true } },
      },
    });
    return games.map((g) => ({
      id: g.id,
      startAt: g.startAt,
      venueName: g.venue.name,
      spotsTotal: g.spotsTotal,
      occupied: Math.min(g._count.participants + g._count.reservations, g.spotsTotal),
      isTraining: g.isTraining,
    }));
  }
}
