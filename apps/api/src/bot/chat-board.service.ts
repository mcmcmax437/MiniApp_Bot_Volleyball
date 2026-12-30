import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModuleRef } from '@nestjs/core';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Bot, Context, InlineKeyboard, InputFile } from 'grammy';
import type { ChatBoard } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { expandCityFilter } from '../shared/city';
import { TelegramSender } from './telegram-sender';
import { GamesService } from '../games/games.service';
import { boardPng, boardSvg } from './chat-board-image';

type TgPerson = { id: number; first_name: string; last_name?: string; username?: string };
type WidgetQuery = { id: string; from: TgPerson; data?: string };
import {
  BOARD_CITIES,
  boardCopy,
  boardLang,
  boardKeyboard,
  COMMAND_MENU,
  boardText,
  boardTitle,
  mapUrl,
  venueMapQuery,
  cityLabel,
  JOIN_CB_PREFIX,
  LEAVE_CB_PREFIX,
  WIDGET_JOIN_PREFIX,
  WIDGET_LEAVE_PREFIX,
  type WidgetJoinAnswer,
  type WidgetLeaveAnswer,
  widgetData,
  widgetHtml,
  type BoardGame,
  type BoardLang,
} from './chat-board-messages';
import { playerShare } from '../games/price';

/** A board copy only one group member sees, in place of the shared one. */
type PersonalBoard = { chatId: number; tgId: number; messageId: number; sig: string; until: number };
type RawApi = Record<string, (p: object) => Promise<unknown>>;

type BoardView = ReturnType<ChatBoardService['boardView']>;

const BOARD_MAX_GAMES = 10;
const BOARD_HORIZON_MS = 14 * 24 * 60 * 60 * 1000;
/** Coalesce bursts of game changes into one refresh. */
const TOUCH_DEBOUNCE_MS = 2000;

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

/** Personal boards kept up to date: the newest ones per chat, for a day. */
const PERSONAL_MAX_PER_CHAT = 30;
const PERSONAL_TTL_MS = 24 * 60 * 60 * 1000;

/** How long a group's "tap again to leave" stays valid. */
const LEAVE_CONFIRM_MS = 20_000;

/** Callback data: `bc:<cityIndex>:<b|w>` (b = text board, w = widget). */
const CB_PREFIX = 'bc:';

/**
 * Live list of upcoming games in a Telegram chat.
 *
 * Group: add the bot, a group admin picks the city, the bot posts a board and
 * pins it, then keeps it up to date. `/widget` sends the same list as a
 * Telegram widget (Bot API 10.4). Whoever joins from a group gets the board
 * with their own buttons, which only they see. Telegram allows widgets in private chats
 * now and in groups on the test server only (BOT_TEST_ENV=1).
 */
@Injectable()
export class ChatBoardService implements OnModuleDestroy {
  private readonly logger = new Logger(ChatBoardService.name);
  /** Last content sent per chat, to skip edits that change nothing. */
  private readonly lastSent = new Map<string, string>();
  /** "<telegram id>:<game id>" → until when a second tap leaves the game. */
  private readonly leaveAsked = new Map<string, number>();
  /** "<chat id>:<telegram id>" → that member's personal board, oldest first. */
  private readonly personal = new Map<string, PersonalBoard>();
  private touchTimer: NodeJS.Timeout | null = null;
  private refreshing = false;
  /** Something changed while a refresh was running: do one more after it. */
  private refreshAgain = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: TelegramSender,
    private readonly config: ConfigService,
    private readonly moduleRef: ModuleRef,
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
    void this.publishCommands(bot);

    // "I'm in" under a game on a group board.
    bot.callbackQuery(new RegExp(`^${JOIN_CB_PREFIX}(.+)$`), async (ctx) => {
      const lang = boardLang(ctx.from.language_code);
      const c = boardCopy(lang);
      const gameId = ctx.match[1];
      if (this.confirmsLeave(ctx.from.id, gameId)) {
        await this.answerLeave(bot, ctx, gameId);
        return;
      }
      const answer = await this.joinFromChat(ctx.from, gameId, ctx.chat?.id ?? ctx.from.id);
      const joined = answer === 'ok' || answer === 'new' || answer === 'already';
      const shown = joined && (await this.showPersonalBoard(bot, ctx));
      if (answer === 'already' && !shown) {
        this.askLeave(ctx.from.id, gameId);
        await ctx
          .answerCallbackQuery({ text: c.alreadyTapAgain, show_alert: true })
          .catch(() => undefined);
        return;
      }
      const text =
        answer === 'ok' ? c.joined
        : answer === 'already' ? c.already
        : answer === 'full' ? c.noSeats
        : answer === 'new' ? c.joinedNew
        : c.failed;
      await ctx
        .answerCallbackQuery({ text, show_alert: answer === 'new' || answer === 'err' })
        .catch(() => undefined);
    });

    // "Leave": at once where only this person sees the button, after a second
    // tap on a group's shared board.
    bot.callbackQuery(new RegExp(`^${LEAVE_CB_PREFIX}(.+)$`), async (ctx) => {
      const gameId = ctx.match[1];
      const own = ctx.chat?.type === 'private' || ephemeralId(ctx) !== null;
      if (own || this.confirmsLeave(ctx.from.id, gameId)) {
        await this.answerLeave(bot, ctx, gameId);
        return;
      }
      const c = boardCopy(boardLang(ctx.from.language_code));
      const playing = await this.prisma.gameParticipant.count({
        where: { gameId, user: { telegramId: BigInt(ctx.from.id) } },
      });
      if (playing) this.askLeave(ctx.from.id, gameId);
      await ctx
        .answerCallbackQuery({ text: playing ? c.leaveTapAgain : c.notIn, show_alert: !!playing })
        .catch(() => undefined);
    });

    // Taps inside a widget (Bot API 10.4). grammY has no type for it yet.
    bot.use(async (ctx, next) => {
      const q = (ctx.update as { widget_query?: WidgetQuery }).widget_query;
      if (!q) return next();
      let answer: WidgetJoinAnswer | WidgetLeaveAnswer = 'err';
      if (q.data?.startsWith(WIDGET_JOIN_PREFIX)) {
        const res = await this.joinFromChat(q.from, q.data.slice(WIDGET_JOIN_PREFIX.length), q.from.id);
        answer = res === 'new' ? 'ok' : res;
      } else if (q.data?.startsWith(WIDGET_LEAVE_PREFIX)) {
        answer = await this.leaveFromChat(q.from, q.data.slice(WIDGET_LEAVE_PREFIX.length));
      }
      const raw = bot.api.raw as unknown as Record<string, (p: object) => Promise<unknown>>;
      await raw
        .answerWidgetQuery({ widget_query_id: q.id, data: answer })
        .catch((err) => this.logger.warn(`answerWidgetQuery failed: ${(err as Error).message}`));
    });

    bot.on('my_chat_member', async (ctx) => {
      const chat = ctx.chat;
      const status = ctx.myChatMember.new_chat_member.status;
      const old = ctx.myChatMember.old_chat_member.status;
      if (chat.type !== 'group' && chat.type !== 'supergroup') return;
      if (status === 'left' || status === 'kicked') {
        await this.prisma.chatBoard.deleteMany({ where: { chatId: BigInt(chat.id) } });
        this.forget(chat.id);
        return;
      }
      if (old === 'left' || old === 'kicked') {
        await this.sendCityPicker(ctx, chat.id, boardLang(ctx.from?.language_code), 'b');
      }
    });

    bot.command(['games', 'city'], async (ctx) => {
      const lang = boardLang(ctx.from?.language_code);
      const board = await this.find(ctx.chat.id);
      const isCity = !!ctx.message?.text?.startsWith('/city');
      if (isCity && !(await this.canSetCity(bot, ctx))) {
        await ctx.reply(boardCopy(lang).adminsOnly).catch(() => undefined);
        return;
      }
      if (isCity || !board) {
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
      if (!(await this.canSetCity(bot, ctx))) {
        await ctx.answerCallbackQuery({ text: boardCopy(lang).adminsOnly, show_alert: true });
        return;
      }
      await ctx.answerCallbackQuery();

      const board = await this.prisma.chatBoard.upsert({
        where: { chatId: BigInt(chat.id) },
        create: { chatId: BigInt(chat.id), chatType: chat.type, city, lang },
        update: { city, lang, chatType: chat.type },
      });
      this.forget(chat.id);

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

  /**
   * Fill Telegram's "/" menu, so nobody has to type "/games@<bot>".
   * /widget is left out: Telegram doesn't let ordinary bots send widgets now.
   * The command still works and starts sending widgets once Telegram allows it.
   */
  private async publishCommands(bot: Bot<Context>) {
    try {
      for (const lang of Object.keys(COMMAND_MENU) as BoardLang[]) {
        const c = COMMAND_MENU[lang];
        const members = [{ command: 'games', description: c.games }];
        const admins = [...members, { command: 'city', description: c.city }];
        const personal = [
          ...admins,
          { command: 'start', description: c.start },
        ];
        // No language code = everyone whose language isn't listed.
        const language = lang === 'uk' ? {} : { language_code: lang };
        await bot.api.setMyCommands(members, { scope: { type: 'all_group_chats' }, ...language });
        await bot.api.setMyCommands(admins, { scope: { type: 'all_chat_administrators' }, ...language });
        await bot.api.setMyCommands(personal, { scope: { type: 'all_private_chats' }, ...language });
      }
    } catch (err) {
      this.logger.warn(`setMyCommands failed: ${(err as Error).message}`);
    }
  }

  private async sendCityPicker(ctx: Context, chatId: number, lang: BoardLang, mode: 'b' | 'w') {
    const kb = new InlineKeyboard();
    BOARD_CITIES.forEach((c, i) => kb.text(cityLabel(c, lang), `${CB_PREFIX}${i}:${mode}`));
    await ctx.api
      .sendMessage(chatId, `🏐 ${boardCopy(lang).pickCity}`, { reply_markup: kb })
      .catch((err) => this.logger.warn(`city picker failed in ${chatId}: ${(err as Error).message}`));
  }

  /** Groups: admins only, the first pick included. Private chat: its owner. */
  private async canSetCity(bot: Bot<Context>, ctx: Context): Promise<boolean> {
    const chat = ctx.chat;
    if (!chat || !ctx.from) return false;
    if (chat.type === 'private') return true;
    // An admin who writes anonymously, as the group itself.
    if (ctx.message?.sender_chat?.id === chat.id) return true;
    const userId = ctx.from.id;
    try {
      // Unlike getChatMember, works when the bot itself isn't an admin.
      const admins = await bot.api.getChatAdministrators(chat.id);
      return admins.some((m) => m.user.id === userId);
    } catch (err) {
      this.logger.warn(`admin check in ${chat.id} failed: ${(err as Error).message}`);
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
    const view = this.boardView(board, await this.loadGames(board.city));
    const chatId = Number(board.chatId);
    try {
      const sent = await this.sendBoard(bot, chatId, view);
      if (board.messageId) {
        await bot.api.unpinChatMessage(chatId, board.messageId).catch(() => undefined);
        await bot.api.deleteMessage(chatId, board.messageId).catch(() => undefined);
      }
      await this.prisma.chatBoard.update({
        where: { chatId: board.chatId },
        data: { messageId: sent.message_id },
      });
      this.lastSent.set(`${chatId}:b`, view.sig);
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
        html: widgetHtml({ lang, appPath: this.sender.getAppPath() ?? username }),
        chat_data: widgetData({
          city: board.city,
          lang,
          games,
          viewerTgId: board.chatType === 'private' ? String(board.chatId) : null,
        }),
        allow_queries: true,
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
      // Telegram refuses widgets from ordinary bots since 13 Nov 2026
      // (INPUT_MEDIA_WIDGET_NOT_ALLOWED), so send the same list as a board.
      await this.postBoard(bot, board);
    }
  }

  private openButton(lang: BoardLang): InlineKeyboard | undefined {
    return this.sender.openAppButton(boardCopy(lang).open);
  }

  /** `viewer`: whose personal board it is, when not the shared one. */
  private boardView(b: ChatBoard, games: BoardGame[], viewer?: number) {
    const lang = b.lang as BoardLang;
    const appPath = this.sender.getAppPath();
    const text = boardText({ city: b.city, lang, games });
    const svg = this.drawBoard(lang, games);
    const markup = (withSeats: boolean) => ({
      inline_keyboard: boardKeyboard({
        lang,
        games,
        appPath,
        withSeats,
        viewerTgId: viewer ? String(viewer) : b.chatType === 'private' ? String(b.chatId) : null,
      }),
    });
    return {
      caption: boardTitle({ city: b.city, lang }),
      text,
      svg,
      photoMarkup: markup(false),
      textMarkup: markup(true),
      sig: text + svg + JSON.stringify(markup(true)),
    };
  }

  /** Null when the picture can't be drawn: the board is then text only. */
  private drawBoard(lang: BoardLang, games: BoardGame[]): string | null {
    try {
      return boardSvg({ lang, games });
    } catch (err) {
      this.logger.error(`board picture failed: ${(err as Error).message}`);
      return null;
    }
  }

  private photo(svg: string) {
    return new InputFile(boardPng(svg), 'games.png');
  }

  /** Photo board; text if the chat doesn't let the bot send photos. */
  private async sendBoard(bot: Bot<Context>, chatId: number, v: BoardView) {
    if (v.svg) {
      try {
        return await bot.api.sendPhoto(chatId, this.photo(v.svg), {
          caption: v.caption,
          parse_mode: 'HTML',
          show_caption_above_media: true,
          reply_markup: v.photoMarkup,
        });
      } catch (err) {
        this.logger.warn(`board photo to ${chatId} failed, sending text: ${(err as Error).message}`);
      }
    }
    return bot.api.sendMessage(chatId, v.text, {
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: v.textMarkup,
    });
  }

  /** Forget what was sent, so the next render goes out even if unchanged. */
  private forget(chatId: number) {
    this.lastSent.delete(`${chatId}:b`);
    this.lastSent.delete(`${chatId}:w`);
  }

  /* ------------------------------ refreshing ----------------------------- */

  async refreshAll() {
    const bot = this.sender.getBot();
    if (!bot) return;
    if (this.refreshing) {
      this.refreshAgain = true;
      return;
    }
    this.refreshing = true;
    try {
      const boards = await this.prisma.chatBoard.findMany();
      const byCity = new Map<string, BoardGame[]>();
      for (const b of boards) {
        if (!byCity.has(b.city)) byCity.set(b.city, await this.loadGames(b.city));
        const games = byCity.get(b.city)!;
        if (b.messageId) await this.renderBoard(bot, b, games);
        await this.renderPersonalBoards(bot, b, games);
        if (b.widgetMessageId) await this.renderWidget(bot, b, games);
      }
    } catch (err) {
      this.logger.warn(`refreshAll failed: ${(err as Error).message}`);
    } finally {
      this.refreshing = false;
      if (this.refreshAgain) {
        this.refreshAgain = false;
        this.touch();
      }
    }
  }

  private async renderBoard(bot: Bot<Context>, b: ChatBoard, games: BoardGame[]) {
    if (!b.messageId) return;
    const v = this.boardView(b, games);
    const chatId = Number(b.chatId);
    const key = `${b.chatId}:b`;
    if (this.lastSent.get(key) === v.sig) return;
    try {
      await this.editBoard(bot, chatId, b.messageId, v);
      this.lastSent.set(key, v.sig);
    } catch (err) {
      const m = (err as Error).message;
      if (m.includes('not modified')) this.lastSent.set(key, v.sig);
      else if (m.includes('message to edit not found')) {
        await this.prisma.chatBoard.update({ where: { chatId: b.chatId }, data: { messageId: null } });
      } else this.logger.warn(`board edit ${b.chatId} failed: ${m}`);
    }
  }

  /** Also turns a text message (old board, city picker) into the photo board. */
  private async editBoard(bot: Bot<Context>, chatId: number, messageId: number, v: BoardView) {
    if (v.svg) {
      try {
        await bot.api.editMessageMedia(
          chatId,
          messageId,
          {
            type: 'photo',
            media: this.photo(v.svg),
            caption: v.caption,
            parse_mode: 'HTML',
            show_caption_above_media: true,
          },
          { reply_markup: v.photoMarkup },
        );
        return;
      } catch (err) {
        const m = (err as Error).message;
        if (m.includes('not modified') || m.includes('message to edit not found')) throw err;
        this.logger.warn(`board photo edit ${chatId} failed, trying text: ${m}`);
      }
    }
    await bot.api.editMessageText(chatId, messageId, v.text, {
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: v.textMarkup,
    });
  }

  /**
   * Group only: swap the shared board for a copy with this person's own buttons
   * ("Leave" on their games). Ephemeral message, Bot API 10.4: the others keep
   * seeing the shared board. False when it couldn't be shown.
   */
  private async showPersonalBoard(bot: Bot<Context>, ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    const chat = ctx.chat;
    if (!query || !chat || (chat.type !== 'group' && chat.type !== 'supergroup')) return false;
    try {
      const board = await this.find(chat.id);
      if (!board) return false;
      const v = this.boardView(board, await this.loadGames(board.city), query.from.id);
      if (!v.svg) return false;
      const raw = bot.api.raw as unknown as RawApi;
      let messageId = ephemeralId(ctx);
      if (messageId !== null) {
        await this.editPersonalBoard(bot, chat.id, query.from.id, messageId, v);
      } else {
        const sent = (await raw.sendPhoto({
          photo: this.photo(v.svg),
          caption: v.caption,
          parse_mode: 'HTML',
          show_caption_above_media: true,
          reply_markup: v.photoMarkup,
          ephemeral_message_parameters: {
            callback_query_id: query.id,
            replace_callback_query_message: true,
          },
        })) as { ephemeral_message_id?: number };
        messageId = sent.ephemeral_message_id ?? null;
      }
      if (messageId !== null) this.trackPersonal(chat.id, query.from.id, messageId, v.sig);
      return true;
    } catch (err) {
      this.logger.warn(`personal board in ${chat.id} failed: ${(err as Error).message}`);
      return false;
    }
  }

  private async editPersonalBoard(
    bot: Bot<Context>,
    chatId: number,
    tgId: number,
    messageId: number,
    v: BoardView,
  ) {
    if (!v.svg) return;
    await (bot.api.raw as unknown as RawApi).editEphemeralMessageMedia({
      chat_id: chatId,
      receiver_user_id: tgId,
      ephemeral_message_id: messageId,
      media: {
        type: 'photo',
        media: this.photo(v.svg),
        caption: v.caption,
        parse_mode: 'HTML',
        show_caption_above_media: true,
      },
      reply_markup: v.photoMarkup,
    });
  }

  private trackPersonal(chatId: number, tgId: number, messageId: number, sig: string) {
    const key = `${chatId}:${tgId}`;
    this.personal.delete(key); // re-added at the end: the newest
    this.personal.set(key, { chatId, tgId, messageId, sig, until: Date.now() + PERSONAL_TTL_MS });
    const inChat = [...this.personal].filter(([, p]) => p.chatId === chatId);
    for (const [k] of inChat.slice(0, -PERSONAL_MAX_PER_CHAT)) this.personal.delete(k);
  }

  /** Keep the personal copies in step with the shared board. */
  private async renderPersonalBoards(bot: Bot<Context>, b: ChatBoard, games: BoardGame[]) {
    for (const [key, p] of [...this.personal]) {
      if (p.chatId !== Number(b.chatId)) continue;
      if (p.until < Date.now()) {
        this.personal.delete(key);
        continue;
      }
      const v = this.boardView(b, games, p.tgId);
      if (v.sig === p.sig) continue;
      try {
        await this.editPersonalBoard(bot, p.chatId, p.tgId, p.messageId, v);
        p.sig = v.sig;
      } catch (err) {
        // Too many edits at once: the rest catch up on the next refresh.
        if ((err as { error_code?: number }).error_code === 429) return;
        this.personal.delete(key); // closed by Telegram or by its owner
      }
    }
  }

  private async renderWidget(bot: Bot<Context>, b: ChatBoard, games: BoardGame[]) {
    if (!b.widgetMessageId) return;
    const data = widgetData({
      city: b.city,
      lang: b.lang as BoardLang,
      games,
      viewerTgId: b.chatType === 'private' ? String(b.chatId) : null,
    });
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

  /**
   * Join a game for a Telegram user, straight from a chat button or widget.
   * Same rules as the app (GamesService.join), plus the ban check that the
   * HTTP route does with NotBannedGuard. Someone who never opened the app
   * gets a profile from their Telegram name ('new').
   */
  async joinFromChat(
    from: TgPerson,
    gameId: string,
    chatId: number,
  ): Promise<WidgetJoinAnswer | 'new'> {
    try {
      let user = await this.prisma.user.findUnique({ where: { telegramId: BigInt(from.id) } });
      if (user?.isBanned) return 'err';
      const game = await this.prisma.game.findUnique({
        where: { id: gameId },
        select: {
          isClosed: true,
          status: true,
          participants: { where: { userId: user?.id ?? '' }, select: { userId: true } },
        },
      });
      if (!game || game.isClosed) return 'err';
      if (game.participants.length) return 'already';
      if (!user && game.status !== 'OPEN') return game.status === 'FULL' ? 'full' : 'err';
      const isNew = !user;
      user ??= await this.createUser(from, chatId);
      const games = this.moduleRef.get(GamesService, { strict: false });
      await games.join(user, gameId);
      return isNew ? 'new' : 'ok';
    } catch (err) {
      const m = (err as Error).message ?? '';
      if (/full/i.test(m)) return 'full';
      this.logger.log(`joinFromChat(${from.id}, ${gameId}): ${m}`);
      return 'err';
    }
  }

  private askLeave(tgId: number, gameId: string) {
    const now = Date.now();
    for (const [key, until] of this.leaveAsked) if (until < now) this.leaveAsked.delete(key);
    this.leaveAsked.set(`${tgId}:${gameId}`, now + LEAVE_CONFIRM_MS);
  }

  /** True for the second tap in time. One question confirms one leave. */
  private confirmsLeave(tgId: number, gameId: string): boolean {
    const key = `${tgId}:${gameId}`;
    const until = this.leaveAsked.get(key) ?? 0;
    this.leaveAsked.delete(key);
    return until >= Date.now();
  }

  private async answerLeave(bot: Bot<Context>, ctx: Context, gameId: string) {
    if (!ctx.from) return;
    const c = boardCopy(boardLang(ctx.from.language_code));
    const answer = await this.leaveFromChat(ctx.from, gameId);
    if (answer === 'left' || answer === 'notin') await this.showPersonalBoard(bot, ctx);
    const text =
      answer === 'left' ? c.left
      : answer === 'notin' ? c.notIn
      : answer === 'host' ? c.hostStays
      : c.failed;
    await ctx
      .answerCallbackQuery({ text, show_alert: answer === 'host' || answer === 'err' })
      .catch(() => undefined);
  }

  /**
   * Leave a game from a chat button or widget. Never for the host: in
   * GamesService.leave that cancels the game for everyone.
   */
  async leaveFromChat(from: TgPerson, gameId: string): Promise<WidgetLeaveAnswer> {
    try {
      const user = await this.prisma.user.findUnique({ where: { telegramId: BigInt(from.id) } });
      if (!user) return 'notin';
      if (user.isBanned) return 'err';
      const game = await this.prisma.game.findUnique({
        where: { id: gameId },
        select: {
          hostId: true,
          status: true,
          participants: { where: { userId: user.id }, select: { userId: true } },
        },
      });
      if (!game || (game.status !== 'OPEN' && game.status !== 'FULL')) return 'err';
      if (game.hostId === user.id) return 'host';
      if (!game.participants.length) return 'notin';
      const games = this.moduleRef.get(GamesService, { strict: false });
      await games.leave(user, gameId);
      return 'left';
    } catch (err) {
      this.logger.log(`leaveFromChat(${from.id}, ${gameId}): ${(err as Error).message}`);
      return 'err';
    }
  }

  /**
   * Same starting values as the first login (AuthService). No level and no
   * welcomeSeenAt, so the app still offers the level picker on first open.
   */
  private async createUser(from: TgPerson, chatId: number) {
    const board = await this.find(chatId);
    return this.prisma.user.upsert({
      where: { telegramId: BigInt(from.id) },
      update: {},
      create: {
        telegramId: BigInt(from.id),
        firstName: from.first_name,
        lastName: from.last_name ?? null,
        username: from.username ?? null,
        city: board?.city ?? this.config.get<string>('DEFAULT_CITY') ?? BOARD_CITIES[0],
        reminderOffsets: [1440, 120, 30],
      },
    });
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
        skillLevel: true,
        totalCost: true,
        currency: true,
        venue: {
          select: { name: true, address: true, city: true, lat: true, lng: true, pinned: true },
        },
        host: { select: { firstName: true, lastName: true } },
        _count: { select: { participants: true, reservations: true } },
        participants: { select: { user: { select: { telegramId: true } } } },
      },
    });
    return games.map((g) => ({
      id: g.id,
      startAt: g.startAt,
      venueName: g.venue.name,
      address: g.venue.address,
      mapUrl: mapUrl(venueMapQuery(g.venue)),
      mapQuery: venueMapQuery(g.venue),
      hostName: [g.host.firstName, g.host.lastName].filter(Boolean).join(' '),
      spotsTotal: g.spotsTotal,
      occupied: Math.min(g._count.participants + g._count.reservations, g.spotsTotal),
      isTraining: g.isTraining,
      skill: Number(g.skillLevel.slice(-1)),
      // Same planned split as the game cards in the app (total / spots).
      pricePerPlayer: playerShare(g.totalCost, g.spotsTotal),
      currency: g.currency,
      playerTgIds: g.participants.map((p) => p.user.telegramId.toString()),
    }));
  }
}

/** Id of the ephemeral message a button was tapped in; null for a normal one. */
function ephemeralId(ctx: Context): number | null {
  const m = ctx.callbackQuery?.message as { ephemeral_message_id?: number } | undefined;
  return m?.ephemeral_message_id ?? null;
}
