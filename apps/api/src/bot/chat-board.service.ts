import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModuleRef } from '@nestjs/core';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Bot, Context, InlineKeyboard, InputFile } from 'grammy';
import type { MessageEntity, User } from 'grammy/types';
import type { ChatBoard, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { expandCityFilter } from '../shared/city';
import { TelegramSender } from './telegram-sender';
import { GamesService } from '../games/games.service';
import { boardPng, boardSvg } from './chat-board-image';

type TgPerson = { id: number; first_name: string; last_name?: string; username?: string };
import {
  BOARD_CITIES,
  boardCopy,
  boardLang,
  boardKeyboard,
  COMMAND_MENU,
  boardText,
  boardTitle,
  venueMapUrl,
  cityLabel,
  JOIN_CB_PREFIX,
  LEAVE_CB_PREFIX,
  QUICK_KEY_LABELS,
  quickKeyboard,
  quickKeyOf,
  type JoinAnswer,
  type LeaveAnswer,
  type BoardGame,
  type BoardLang,
} from './chat-board-messages';
import { playerShare } from '../games/price';

/** A board copy only one group member sees, in place of the shared one. */
type PersonalBoard = {
  chatId: number;
  tgId: number;
  messageId: number;
  sig: string;
  until: number;
  kind: PersonalKind;
  /** An admin's list: has "Show everyone". */
  showAll: boolean;
};
/**
 * Shown in place of the shared board, sent as an answer to /games, or the
 * member's own games ("My games" button).
 */
type PersonalKind = 'swap' | 'list' | 'mine';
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

/** Someone offline may still tap an old button: don't post about it each time. */
const KEYS_REMOVED_MS = 60 * 60 * 1000;

/** Callback data: `bc:<cityIndex>`. */
const CB_PREFIX = 'bc:';
/** "Show everyone" under an admin's own list. */
const SHOW_ALL_CB = 'ba';
/** "Show" on the prompt sent when the bot can't answer one member by itself. */
const SHOW_ME_CB = 'bs:';
/** That prompt is for one tap: removed after this long. */
const PROMPT_TTL_MS = 60_000;

/**
 * Live list of upcoming games in a Telegram chat.
 *
 * Group: add the bot, a group admin picks the city, the bot posts a board and
 * pins it, then keeps it up to date. Whoever
 * joins from a group gets the board with their own buttons, which only they see.
 * /games in a group answers only its sender; admins post for everyone with
 * /games_all.
 */
@Injectable()
export class ChatBoardService implements OnModuleDestroy {
  private readonly logger = new Logger(ChatBoardService.name);
  /** Last content sent per chat, to skip edits that change nothing. */
  private readonly lastSent = new Map<string, string>();
  /** "<telegram id>:<game id>" → until when a second tap leaves the game. */
  private readonly leaveAsked = new Map<string, number>();
  /** Boards whose hosts were checked since the bot started. */
  private readonly hostsSynced = new Set<bigint>();
  /** Chat id → the last greeting sent there. */
  private readonly greetings = new Map<number, number>();
  /** "<chat id>:<topic>" → until when not to take the old buttons away again. */
  private readonly keysRemoved = new Map<string, number>();
  /** "<chat id>:<telegram id>:<kind>" → that member's personal board, oldest first. */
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

    // "Leave": at once where only this person sees the button. Shared boards
    // sent before full games got "No spots" may still have it: second tap there.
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
        // With topics, stay silent: an admin sends /city in the topic they want.
        if ('is_forum' in chat && chat.is_forum) return;
        await this.sendCityPicker(ctx, chat.id, boardLang(ctx.from?.language_code));
      }
    });

    bot.command(['games', 'city'], async (ctx) => {
      const lang = boardLang(ctx.from?.language_code);
      const board = await this.find(ctx.chat.id);
      const isCity = !!ctx.message?.text?.startsWith('/city');
      if (isCity && !(await this.canManage(bot, ctx))) {
        if (!inOtherTopic(ctx, board)) {
          await ctx.reply(boardCopy(lang).adminsOnly).catch(() => undefined);
        }
        return;
      }
      if (isCity || !board) {
        await this.sendCityPicker(ctx, ctx.chat.id, board ? (board.lang as BoardLang) : lang);
        return;
      }
      if (inOtherTopic(ctx, board)) return;
      if (isGroup(ctx)) await this.sendPersonalList(bot, ctx, board);
      else await this.postBoard(bot, board);
    });

    // Admins: a fresh shared list, seen by the whole group and pinned. In a
    // group with topics it moves to the topic the command was sent in.
    bot.command('games_all', async (ctx) => {
      const lang = boardLang(ctx.from?.language_code);
      const board = await this.find(ctx.chat.id);
      if (!(await this.canManage(bot, ctx))) {
        if (!inOtherTopic(ctx, board)) {
          await ctx.reply(boardCopy(lang).adminsOnlyPost).catch(() => undefined);
        }
        return;
      }
      if (board) {
        const threadId = topicOf(ctx);
        const moved =
          board.threadId === threadId
            ? board
            : await this.prisma.chatBoard.update({
                where: { chatId: board.chatId },
                data: { threadId },
              });
        await this.postBoard(bot, await this.syncHosts(bot, moved));
        await this.sendQuickKeys(ctx, board.lang as BoardLang);
      } else await this.sendCityPicker(ctx, ctx.chat.id, lang);
    });

    // Buttons under the message field. In groups only a few people have them.
    bot.hears(QUICK_KEY_LABELS, async (ctx) => {
      const key = quickKeyOf(ctx.message?.text);
      const chat = ctx.chat;
      if (!key || !chat) return;
      const board = await this.find(chat.id);
      if (!board) {
        await this.sendCityPicker(ctx, chat.id, boardLang(ctx.from?.language_code));
        return;
      }
      if (isGroup(ctx)) {
        // The tap is a normal message everyone sees: tidy it away (needs admin).
        const tapId = ctx.message?.message_id;
        if (tapId) await ctx.api.deleteMessage(chat.id, tapId).catch(() => undefined);
        const elsewhere = inOtherTopic(ctx, board);
        if (!(await this.mayUseKeys(bot, ctx))) {
          const lang = board.lang as BoardLang;
          const removed = await this.removeQuickKeys(ctx, lang);
          if (removed && !elsewhere) await this.sendQuickKeys(ctx, lang);
          return;
        }
        if (elsewhere) return;
        const synced = await this.syncHosts(bot, board);
        await this.sendPersonalList(bot, ctx, synced, key === 'mine' ? 'mine' : 'list');
      } else if (key === 'mine') {
        await this.sendMine(bot, Number(board.chatId), board, ctx.from?.id);
      } else await this.postBoard(bot, board);
    });

    // "Show" on the prompt: a button tap lets the bot answer just this person.
    bot.callbackQuery(new RegExp(`^${SHOW_ME_CB}([gm])$`), async (ctx) => {
      const chat = ctx.chat;
      const board = chat ? await this.find(chat.id) : null;
      if (!chat || !board) {
        await ctx.answerCallbackQuery().catch(() => undefined);
        return;
      }
      const kind = ctx.match[1] === 'm' ? 'mine' : 'list';
      const tgId = ctx.from.id;
      try {
        const v = await this.personalView(bot, ctx, board, kind);
        const sent = (await (bot.api.raw as unknown as RawApi)[v.svg ? 'sendPhoto' : 'sendMessage']({
          ...(v.svg
            ? {
                photo: this.photo(v.svg),
                caption: v.caption,
                show_caption_above_media: true,
                reply_markup: v.photoMarkup,
              }
            : {
                text: v.text,
                link_preview_options: { is_disabled: true },
                reply_markup: v.textMarkup,
              }),
          chat_id: chat.id,
          parse_mode: 'HTML',
          ephemeral_message_parameters: {
            callback_query_id: ctx.callbackQuery.id,
            replace_callback_query_message: true,
          },
        })) as { ephemeral_message_id?: number };
        await this.dropPersonal(bot, chat.id, tgId, kind);
        if (v.svg && sent.ephemeral_message_id) {
          this.trackPersonal(chat.id, tgId, kind, sent.ephemeral_message_id, v.sig, v.showAll);
        }
        await ctx.answerCallbackQuery().catch(() => undefined);
      } catch (err) {
        this.logger.warn(`show-me in ${chat.id} failed: ${(err as Error).message}`);
        await ctx
          .answerCallbackQuery({ text: boardCopy(board.lang as BoardLang).failed, show_alert: true })
          .catch(() => undefined);
      }
    });

    // "Show everyone": an admin posts the list for the whole group.
    bot.callbackQuery(SHOW_ALL_CB, async (ctx) => {
      const chat = ctx.chat;
      const lang = boardLang(ctx.from.language_code);
      if (!chat || !(await this.canManage(bot, ctx))) {
        await ctx
          .answerCallbackQuery({ text: boardCopy(lang).adminsOnlyPost, show_alert: true })
          .catch(() => undefined);
        return;
      }
      await ctx.answerCallbackQuery().catch(() => undefined);
      const board = await this.find(chat.id);
      if (!board) return;
      await this.postBoard(bot, await this.syncHosts(bot, board));
      // The shared list is now pinned for everyone: close this person's own copies.
      await this.dropAllPersonal(bot, chat.id, ctx.from.id, ephemeralId(ctx));
    });

    bot.callbackQuery(/^bc:(\d+)(?::[bw])?$/, async (ctx) => {
      const chat = ctx.chat;
      const msg = ctx.callbackQuery.message;
      const city = BOARD_CITIES[Number(ctx.match[1])];
      if (!chat || !msg || !city) {
        await ctx.answerCallbackQuery();
        return;
      }
      const lang = boardLang(ctx.from.language_code);
      const existing = await this.find(chat.id);
      if (!(await this.canManage(bot, ctx))) {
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

      // The picker becomes the board. Drop the previous board, if any.
      if (existing?.messageId && existing.messageId !== msg.message_id) {
        await ctx.api.unpinChatMessage(chat.id, existing.messageId).catch(() => undefined);
        await ctx.api.deleteMessage(chat.id, existing.messageId).catch(() => undefined);
      }
      const updated = await this.prisma.chatBoard.update({
        where: { chatId: board.chatId },
        data: { messageId: msg.message_id, threadId: topicOf(ctx) },
      });
      const saved = await this.syncHosts(bot, updated);
      await this.renderBoard(bot, saved, await this.loadGames(saved));
      await this.pin(bot, chat.id, msg.message_id);
      await this.sendQuickKeys(ctx, lang);
    });
  }

  /**
   * Fill Telegram's "/" menu, so nobody has to type "/games@<bot>". In groups
   * only admins get one. Telegram has no menu per topic: they see it in all.
   */
  private async publishCommands(bot: Bot<Context>) {
    try {
      for (const lang of Object.keys(COMMAND_MENU) as BoardLang[]) {
        const c = COMMAND_MENU[lang];
        const games = { command: 'games', description: c.games };
        const city = { command: 'city', description: c.city };
        // Ephemeral (Bot API 10.2): in a group only the sender sees the command.
        const admins = [{ ...games, is_ephemeral: true }, { command: 'games_all', description: c.gamesAll }, city];
        const personal = [games, city];
        // No language code = everyone whose language isn't listed.
        const language = lang === 'uk' ? {} : { language_code: lang };
        // Members: none. Without a list of their own they'd get the default one.
        await bot.api.deleteMyCommands({ scope: { type: 'all_group_chats' }, ...language });
        await bot.api.deleteMyCommands({ scope: { type: 'default' }, ...language });
        await bot.api.setMyCommands(admins, { scope: { type: 'all_chat_administrators' }, ...language });
        await bot.api.setMyCommands(personal, { scope: { type: 'all_private_chats' }, ...language });
      }
    } catch (err) {
      this.logger.warn(`setMyCommands failed: ${(err as Error).message}`);
    }
  }

  /** GROUP_BUTTON_IDS: the only people with the button in groups. Empty: all admins. */
  private keyOwnerIds(): number[] {
    return (this.config.get<string>('GROUP_BUTTON_IDS') ?? '')
      .split(/[\s,;]+/)
      .map(Number)
      .filter((id) => Number.isSafeInteger(id) && id > 0);
  }

  /** The people who run games: everyone in GROUP_BUTTON_IDS but the first, technical one. */
  private organizerIds(): number[] {
    const ids = this.keyOwnerIds();
    return ids.length > 1 ? ids.slice(1) : ids;
  }

  /**
   * A group where an organizer is an admin is theirs: its list has only their
   * games, whoever asks for it. Other groups list every game in the city.
   */
  private async syncHosts(bot: Bot<Context>, board: ChatBoard): Promise<ChatBoard> {
    try {
      const organizers = board.chatType === 'private' ? [] : this.organizerIds();
      const admins = organizers.length
        ? await bot.api.getChatAdministrators(Number(board.chatId))
        : [];
      const hosts = organizers.filter((id) => admins.some((m) => m.user.id === id));
      const hostTgIds = hosts.join(',') || null;
      this.hostsSynced.add(board.chatId);
      if (hostTgIds === (board.hostTgIds ?? null)) return board;
      return await this.prisma.chatBoard.update({
        where: { chatId: board.chatId },
        data: { hostTgIds },
      });
    } catch (err) {
      this.logger.warn(`hosts of ${board.chatId} not checked: ${(err as Error).message}`);
      return board;
    }
  }

  private async mayUseKeys(bot: Bot<Context>, ctx: Context): Promise<boolean> {
    const ids = this.keyOwnerIds();
    return ids.length ? !!ctx.from && ids.includes(ctx.from.id) : this.canManage(bot, ctx);
  }

  /** Who gets the button in this group. */
  private async keyOwners(ctx: Context, chatId: number): Promise<User[]> {
    const ids = this.keyOwnerIds();
    if (!ids.length) {
      return (
        (await ctx.api.getChatAdministrators(chatId))
          // Naming an anonymous admin would give them away.
          .filter((m) => !m.user.is_bot && !m.is_anonymous)
          .map((m) => m.user)
      );
    }
    const users: User[] = [];
    for (const id of ids) {
      const m = await ctx.api.getChatMember(chatId, id).catch(() => null);
      if (m && m.status !== 'left' && m.status !== 'kicked') users.push(m.user);
    }
    return users;
  }

  /**
   * Puts the "Games" button under the message field. In a group it comes with a
   * greeting, and only the people named there get it: Telegram shows a selective
   * keyboard to whoever the message mentions.
   */
  private async sendQuickKeys(ctx: Context, lang: BoardLang) {
    const chat = ctx.chat;
    if (!chat) return;
    const c = boardCopy(lang);
    try {
      if (!isGroup(ctx)) {
        await ctx.api.sendMessage(chat.id, c.keysReady, {
          reply_markup: quickKeyboard(lang, false),
          disable_notification: true,
        });
        return;
      }
      const owners = await this.keyOwners(ctx, chat.id);
      if (!owners.length) return;
      // The first ID in GROUP_BUTTON_IDS runs the bot, the others run the games.
      const techId = owners.length > 1 ? this.keyOwnerIds()[0] : undefined;
      let text = `${c.hello(ctx.me.first_name)}\n`;
      const entities: MessageEntity[] = [];
      const line = (label: string, users: User[]) => {
        if (!users.length) return;
        text += `\n${label}: `;
        users.forEach((user, i) => {
          const name = user.first_name || 'Admin';
          if (i) text += ', ';
          entities.push({ type: 'text_mention', offset: text.length, length: name.length, user });
          text += name;
        });
      };
      line(c.askGames, owners.filter((u) => u.id !== techId));
      line(c.askTech, owners.filter((u) => u.id === techId));
      const sent = await ctx.api.sendMessage(chat.id, text, {
        ...inTopic(topicOf(ctx)),
        entities,
        reply_markup: quickKeyboard(lang, true),
        disable_notification: true,
      });
      // One greeting per chat is enough.
      const previous = this.greetings.get(chat.id);
      this.greetings.set(chat.id, sent.message_id);
      if (previous) await ctx.api.deleteMessage(chat.id, previous).catch(() => undefined);
    } catch (err) {
      this.logger.warn(`quick keys in ${chat.id} failed: ${(err as Error).message}`);
    }
  }

  /**
   * Members used to get the buttons too, and every tap notified the whole group.
   * A member's first tap on an old one takes them away from everyone in the
   * topic, then its owners get theirs back. False if that was done recently.
   */
  private async removeQuickKeys(ctx: Context, lang: BoardLang): Promise<boolean> {
    const chat = ctx.chat;
    if (!chat) return false;
    const key = `${chat.id}:${topicOf(ctx) ?? 0}`;
    if ((this.keysRemoved.get(key) ?? 0) > Date.now()) return false;
    this.keysRemoved.set(key, Date.now() + KEYS_REMOVED_MS);
    try {
      await ctx.api.sendMessage(chat.id, boardCopy(lang).keysGone, {
        ...inTopic(topicOf(ctx)),
        reply_markup: { remove_keyboard: true },
        disable_notification: true,
      });
      return true;
    } catch (err) {
      this.keysRemoved.delete(key);
      this.logger.warn(`removing keys in ${chat.id} failed: ${(err as Error).message}`);
      return false;
    }
  }

  private async sendCityPicker(ctx: Context, chatId: number, lang: BoardLang) {
    const kb = new InlineKeyboard();
    BOARD_CITIES.forEach((c, i) => kb.text(cityLabel(c, lang), `${CB_PREFIX}${i}`));
    await ctx.api
      .sendMessage(chatId, `🏐 ${boardCopy(lang).pickCity}`, {
        ...inTopic(topicOf(ctx)),
        reply_markup: kb,
      })
      .catch((err) => this.logger.warn(`city picker failed in ${chatId}: ${(err as Error).message}`));
  }

  /**
   * Who may change what the whole chat sees. Groups: admins only, the first pick
   * included. Private chat: its owner.
   */
  private async canManage(bot: Bot<Context>, ctx: Context): Promise<boolean> {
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
    const view = this.boardView(board, await this.loadGames(board));
    const chatId = Number(board.chatId);
    try {
      const sent = await this.sendBoard(bot, chatId, view, board.threadId);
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

  /** `viewer`: whose personal board it is, when not the shared one. */
  /** `mine`: the viewer's own games, under "My games". */
  /** `showAll`: an admin's own list, with "Show everyone" at the bottom. */
  private boardView(
    b: ChatBoard,
    games: BoardGame[],
    viewer?: number,
    mine = false,
    showAll = false,
  ) {
    const lang = b.lang as BoardLang;
    const appPath = this.sender.getAppPath();
    const text = boardText({ city: b.city, lang, games, mine });
    const svg = this.drawBoard(lang, games, mine ? boardCopy(lang).mineEmpty : undefined);
    const markup = (withSeats: boolean) => ({
      inline_keyboard: [
        ...boardKeyboard({
          lang,
          games,
          appPath,
          withSeats,
          viewerTgId: viewer ? String(viewer) : b.chatType === 'private' ? String(b.chatId) : null,
        }),
        ...(showAll ? [[{ text: boardCopy(lang).showAll, callback_data: SHOW_ALL_CB }]] : []),
      ],
    });
    return {
      showAll,
      caption: boardTitle({ city: b.city, lang, mine }),
      text,
      svg,
      photoMarkup: markup(false),
      textMarkup: markup(true),
      sig: text + svg + JSON.stringify(markup(true)),
    };
  }

  /** Null when the picture can't be drawn: the board is then text only. */
  private drawBoard(lang: BoardLang, games: BoardGame[], empty?: string): string | null {
    try {
      return boardSvg({ lang, games, empty });
    } catch (err) {
      this.logger.error(`board picture failed: ${(err as Error).message}`);
      return null;
    }
  }

  private photo(svg: string) {
    return new InputFile(boardPng(svg), 'games.png');
  }

  /** Photo board; text if the chat doesn't let the bot send photos. */
  private async sendBoard(
    bot: Bot<Context>,
    chatId: number,
    v: BoardView,
    threadId: number | null,
  ) {
    if (v.svg) {
      try {
        return await bot.api.sendPhoto(chatId, this.photo(v.svg), {
          ...inTopic(threadId),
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
      ...inTopic(threadId),
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: v.textMarkup,
    });
  }

  /** Forget what was sent, so the next render goes out even if unchanged. */
  private forget(chatId: number) {
    this.lastSent.delete(`${chatId}:b`);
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
      const loaded = new Map<string, BoardGame[]>();
      for (const found of boards) {
        // Once per run of the bot, in case GROUP_BUTTON_IDS changed.
        const b = this.hostsSynced.has(found.chatId) ? found : await this.syncHosts(bot, found);
        const key = `${b.city}|${b.hostTgIds ?? ''}`;
        if (!loaded.has(key)) loaded.set(key, await this.loadGames(b));
        const games = loaded.get(key)!;
        if (b.messageId) await this.renderBoard(bot, b, games);
        await this.renderPersonalBoards(bot, b, games);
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
    if (!query || !chat || !isGroup(ctx)) return false;
    try {
      const board = await this.find(chat.id);
      if (!board) return false;
      const v = this.boardView(board, await this.loadGames(board), query.from.id);
      if (!v.svg) return false;
      const raw = bot.api.raw as unknown as RawApi;
      let messageId = ephemeralId(ctx);
      let kind: PersonalKind = 'swap';
      if (messageId !== null) {
        await this.editPersonalBoard(bot, chat.id, query.from.id, messageId, v);
        const swapped = this.personal.get(personalKey(chat.id, query.from.id, 'swap'));
        if (swapped?.messageId !== messageId) kind = 'list';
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
      if (messageId !== null) {
        this.trackPersonal(chat.id, query.from.id, kind, messageId, v.sig);
      }
      return true;
    } catch (err) {
      this.logger.warn(`personal board in ${chat.id} failed: ${(err as Error).message}`);
      return false;
    }
  }

  /**
   * /games or a button under the message field, in a group: the list goes only
   * to whoever asked. Telegram lets a bot do that in answer to an ephemeral
   * command or a button tap, or any time if it is an admin. Otherwise the bot
   * posts a one-tap "Show" prompt, whose button then answers just that person.
   */
  private async sendPersonalList(
    bot: Bot<Context>,
    ctx: Context,
    board: ChatBoard,
    kind: 'list' | 'mine' = 'list',
  ) {
    const chatId = Number(board.chatId);
    const from = ctx.from;
    if (!from) return;
    const commandId = (ctx.message as { ephemeral_message_id?: number } | undefined)
      ?.ephemeral_message_id;
    try {
      const v = await this.personalView(bot, ctx, board, kind);
      const raw = bot.api.raw as unknown as RawApi;
      const common = {
        chat_id: chatId,
        ...inTopic(topicOf(ctx)),
        parse_mode: 'HTML',
        ephemeral_message_parameters: { receiver_user_id: from.id },
        ...(commandId ? { reply_parameters: { ephemeral_message_id: commandId } } : {}),
      };
      const sent = (await (v.svg
        ? raw.sendPhoto({
            ...common,
            photo: this.photo(v.svg),
            caption: v.caption,
            show_caption_above_media: true,
            reply_markup: v.photoMarkup,
          })
        : raw.sendMessage({
            ...common,
            text: v.text,
            link_preview_options: { is_disabled: true },
            reply_markup: v.textMarkup,
          }))) as { ephemeral_message_id?: number };
      await this.dropPersonal(bot, chatId, from.id, kind);
      if (v.svg && sent.ephemeral_message_id) {
        this.trackPersonal(chatId, from.id, kind, sent.ephemeral_message_id, v.sig, v.showAll);
      }
    } catch (err) {
      this.logger.log(`personal list in ${chatId} needs a tap: ${(err as Error).message}`);
      await this.sendShowPrompt(bot, ctx, board, kind);
    }
  }

  /** The list one member sees: an admin's city list also gets "Show everyone". */
  private async personalView(bot: Bot<Context>, ctx: Context, board: ChatBoard, kind: 'list' | 'mine') {
    const tgId = ctx.from!.id;
    if (kind === 'mine') {
      return this.boardView(board, await this.loadMyGames(tgId), tgId, true);
    }
    const admin = isGroup(ctx) && (await this.canManage(bot, ctx));
    return this.boardView(board, await this.loadGames(board), tgId, false, admin);
  }

  /**
   * Closes every list only this member sees in the chat that the bot still
   * knows of (it forgets them on restart), plus `alsoId` (the one tapped in).
   */
  private async dropAllPersonal(
    bot: Bot<Context>,
    chatId: number,
    tgId: number,
    alsoId: number | null,
  ) {
    const ids = new Set<number>();
    if (alsoId !== null) ids.add(alsoId);
    for (const [key, p] of [...this.personal]) {
      if (p.chatId !== chatId || p.tgId !== tgId) continue;
      ids.add(p.messageId);
      this.personal.delete(key);
    }
    const raw = bot.api.raw as unknown as RawApi;
    for (const id of ids) {
      await raw
        .deleteEphemeralMessage({ chat_id: chatId, receiver_user_id: tgId, ephemeral_message_id: id })
        .catch(() => undefined);
    }
  }

  /** Closes the member's previous copy of the same list. */
  private async dropPersonal(bot: Bot<Context>, chatId: number, tgId: number, kind: PersonalKind) {
    const previous = this.personal.get(personalKey(chatId, tgId, kind));
    if (!previous) return;
    this.personal.delete(personalKey(chatId, tgId, kind));
    await (bot.api.raw as unknown as RawApi)
      .deleteEphemeralMessage({
        chat_id: chatId,
        receiver_user_id: tgId,
        ephemeral_message_id: previous.messageId,
      })
      .catch(() => undefined);
  }

  /**
   * A bot that isn't an admin can only answer one member after they tap one of
   * its buttons. One short message with a "Show" button, gone after a minute.
   */
  private async sendShowPrompt(
    bot: Bot<Context>,
    ctx: Context,
    board: ChatBoard,
    kind: 'list' | 'mine',
  ) {
    const chatId = Number(board.chatId);
    const c = boardCopy(board.lang as BoardLang);
    const replyTo = ctx.message?.message_id;
    try {
      const sent = await bot.api.sendMessage(chatId, c.onlyYou, {
        ...inTopic(topicOf(ctx)),
        disable_notification: true,
        ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
        reply_markup: {
          inline_keyboard: [[{ text: c.show, callback_data: `${SHOW_ME_CB}${kind === 'mine' ? 'm' : 'g'}` }]],
        },
      });
      setTimeout(() => {
        void bot.api.deleteMessage(chatId, sent.message_id).catch(() => undefined);
      }, PROMPT_TTL_MS).unref?.();
    } catch (err) {
      this.logger.warn(`show prompt in ${chatId} failed: ${(err as Error).message}`);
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

  private trackPersonal(
    chatId: number,
    tgId: number,
    kind: PersonalKind,
    messageId: number,
    sig: string,
    showAll = false,
  ) {
    const key = personalKey(chatId, tgId, kind);
    this.personal.delete(key); // re-added at the end: the newest
    this.personal.set(key, {
      chatId,
      tgId,
      messageId,
      sig,
      until: Date.now() + PERSONAL_TTL_MS,
      kind,
      showAll,
    });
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
      const v =
        p.kind === 'mine'
          ? this.boardView(b, await this.loadMyGames(p.tgId), p.tgId, true)
          : this.boardView(b, games, p.tgId, false, p.showAll);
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

  /**
   * Join a game for a Telegram user, straight from a chat button.
   * Same rules as the app (GamesService.join), plus the ban check that the
   * HTTP route does with NotBannedGuard. Someone who never opened the app
   * gets a profile from their Telegram name ('new').
   */
  async joinFromChat(
    from: TgPerson,
    gameId: string,
    chatId: number,
  ): Promise<JoinAnswer | 'new'> {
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
   * Leave a game from a chat button. Never for the host: in
   * GamesService.leave that cancels the game for everyone.
   */
  async leaveFromChat(from: TgPerson, gameId: string): Promise<LeaveAnswer> {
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

  /** "My games" as a normal message, in a private chat with the bot. */
  private async sendMine(bot: Bot<Context>, chatId: number, board: ChatBoard, tgId?: number) {
    if (!tgId) return;
    const v = this.boardView(board, await this.loadMyGames(tgId), tgId, true);
    await this.sendBoard(bot, chatId, v, null).catch((err) =>
      this.logger.warn(`my games to ${chatId} failed: ${(err as Error).message}`),
    );
  }

  /** Upcoming games a Telegram user signed up for, in any city, private ones too. */
  async loadMyGames(tgId: number): Promise<BoardGame[]> {
    return this.queryGames({
      status: { in: ['OPEN', 'FULL'] },
      startAt: { gte: new Date() },
      participants: { some: { user: { telegramId: BigInt(tgId) } } },
    });
  }

  /** Upcoming open, public games in a city with taken seats. */
  async loadGames(board: Pick<ChatBoard, 'city' | 'hostTgIds'>): Promise<BoardGame[]> {
    const now = new Date();
    const aliases = expandCityFilter(board.city, this.config.get<string>('DEFAULT_CITY'));
    return this.queryGames({
      status: { in: ['OPEN', 'FULL'] },
      isClosed: false,
      startAt: { gte: now, lte: new Date(now.getTime() + BOARD_HORIZON_MS) },
      venue: { city: { in: aliases } },
      ...(board.hostTgIds
        ? { host: { telegramId: { in: board.hostTgIds.split(',').map(BigInt) } } }
        : {}),
    });
  }

  private async queryGames(where: Prisma.GameWhereInput): Promise<BoardGame[]> {
    const games = await this.prisma.game.findMany({
      where,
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
        host: { select: { firstName: true, lastName: true, telegramId: true } },
        _count: { select: { participants: true, reservations: true } },
        participants: { select: { user: { select: { telegramId: true } } } },
      },
    });
    return games.map((g) => ({
      id: g.id,
      startAt: g.startAt,
      venueName: g.venue.name,
      address: g.venue.address,
      mapUrl: venueMapUrl(g.venue),
      hostName: [g.host.firstName, g.host.lastName].filter(Boolean).join(' '),
      hostTgId: g.host.telegramId.toString(),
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

function personalKey(chatId: number, tgId: number, kind: PersonalKind): string {
  return `${chatId}:${tgId}:${kind}`;
}

/** The forum topic an update came from. Null: General, or a chat without topics. */
function topicOf(ctx: Context): number | null {
  const msg = ctx.msg;
  return msg?.is_topic_message ? (msg.message_thread_id ?? null) : null;
}

/**
 * The board has its own topic and this isn't it: the bot stays silent there,
 * except for an admin's /city and /games_all, which move the board.
 */
function inOtherTopic(ctx: Context, board: ChatBoard | null): boolean {
  return !!board?.threadId && topicOf(ctx) !== board.threadId;
}

function inTopic(threadId: number | null): { message_thread_id?: number } {
  return threadId ? { message_thread_id: threadId } : {};
}

function isGroup(ctx: Context): boolean {
  return ctx.chat?.type === 'group' || ctx.chat?.type === 'supergroup';
}
