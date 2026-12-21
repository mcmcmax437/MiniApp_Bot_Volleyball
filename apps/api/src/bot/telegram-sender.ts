import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Bot, Context, InlineKeyboard } from 'grammy';
import { botAlertsEnabledMessage, welcomeMessage } from './notify-messages';

export type SendOptions = {
  /** Optional inline keyboard (e.g. Open App). */
  replyMarkup?: InlineKeyboard;
};

@Injectable()
export class TelegramSender implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TelegramSender.name);
  private bot: Bot<Context> | null = null;
  private readonly token: string | undefined;
  /** @username without @ — from getMe() or BOT_USERNAME env. */
  private botUsername: string | null = null;
  /** Extra handlers (e.g. group boards) registered before the bot starts. */
  private readonly setups: Array<(bot: Bot<Context>) => void> = [];

  constructor(private readonly config: ConfigService) {
    this.token = this.config.get<string>('BOT_TOKEN');
    const envUser = this.config.get<string>('BOT_USERNAME')?.trim().replace(/^@/, '');
    if (envUser) this.botUsername = envUser;
  }

  onModuleInit() {
    if (!this.token) {
      this.logger.warn('BOT_TOKEN not configured — bot will not start. API still works.');
      return;
    }
    // BOT_TEST_ENV=1 talks to Telegram's test server (needed for widgets in groups).
    const testEnv = ['1', 'true'].includes(
      (this.config.get<string>('BOT_TEST_ENV') ?? '').trim().toLowerCase(),
    );
    this.bot = new Bot<Context>(this.token, {
      client: testEnv ? { environment: 'test' } : undefined,
    });

    this.bot.use(async (ctx, next) => {
      const allowed = (ctx.update as { write_access_allowed?: unknown }).write_access_allowed;
      const from = ctx.from;
      if (!allowed || !from) {
        await next();
        return;
      }
      const text = botAlertsEnabledMessage(from.language_code);
      await ctx.api.sendMessage(from.id, text, { parse_mode: 'HTML' }).catch((err) => {
        this.logger.warn(`write_access confirm failed: ${(err as Error).message}`);
      });
    });

    this.bot.command('start', async (ctx) => {
      const webappUrl = this.config.get<string>('WEBAPP_URL')?.trim();
      const firstName = ctx.from?.first_name ?? 'friend';
      const text = welcomeMessage({ firstName, hasWebApp: !!webappUrl });
      if (webappUrl) {
        await ctx.reply(text, {
          parse_mode: 'HTML',
          reply_markup: this.openAppButton('Open VolleyBot'),
        });
      } else {
        await ctx.reply(text, { parse_mode: 'HTML' });
      }
    });

    for (const setup of this.setups) setup(this.bot);

    this.bot.api
      .getMe()
      .then((me) => {
        if (me.username) {
          this.botUsername = me.username;
          this.logger.log(`Bot username @${me.username}`);
        }
      })
      .catch((err) => this.logger.warn(`getMe failed: ${(err as Error).message}`));

    this.bot
      .start({
        // widget_query is not in grammY's types yet; listing updates
        // explicitly is the only way to receive it.
        allowed_updates: [
          'message',
          'callback_query',
          'my_chat_member',
          'widget_query',
        ] as unknown as ReadonlyArray<'message'>,
      })
      .catch((err) => this.logger.error(`bot.start failed: ${err?.message ?? err}`));
  }

  /** Register handlers on the bot. Must be called before module init (e.g. in a constructor). */
  onSetup(fn: (bot: Bot<Context>) => void) {
    this.setups.push(fn);
  }

  /** The running bot, or null when BOT_TOKEN is not set. */
  getBot(): Bot<Context> | null {
    return this.bot;
  }

  /** Public bot username (no @) for t.me deep links / share sheets. */
  getUsername(): string | null {
    return this.botUsername;
  }

  /**
   * Mini App short name from @BotFather /newapp (MINI_APP_SHORT_NAME).
   * When set, links use t.me/<bot>/<app>?startapp=…, which older Telegram
   * clients open too; t.me/<bot>?startapp=… (Main Mini App) needs a newer
   * client and otherwise only opens the bot chat.
   */
  getAppShortName(): string | null {
    const v = this.config.get<string>('MINI_APP_SHORT_NAME')?.trim().replace(/^\/+|\/+$/g, '');
    return v || null;
  }

  /** t.me path that opens the Mini App: "<bot>/<app>" or "<bot>". */
  getAppPath(): string | null {
    const user = this.botUsername;
    if (!user) return null;
    const app = this.getAppShortName();
    return app ? `${user}/${app}` : user;
  }

  async onModuleDestroy() {
    if (this.bot) await this.bot.stop();
  }

  /**
   * Shared “Open App” button used on invite / reminder / cancel messages.
   * Prefers a t.me deep link (opens the Mini App) when we know the bot
   * username; falls back to WEBAPP_URL.
   */
  openAppButton(label = 'Open app', startParam?: string): InlineKeyboard | undefined {
    const appPath = this.getAppPath();
    if (appPath) {
      const q = startParam ? `?startapp=${encodeURIComponent(startParam)}` : '';
      return new InlineKeyboard().url(label, `https://t.me/${appPath}${q}`);
    }
    const webappUrl = this.config.get<string>('WEBAPP_URL')?.trim();
    if (!webappUrl) return undefined;
    return new InlineKeyboard().url(label, webappUrl);
  }

  /**
   * Best-effort: send a message to a Telegram user by their telegramId.
   * Returns true on success, false on any failure (e.g. user blocked bot).
   */
  async sendToTelegramId(
    telegramId: string | bigint,
    text: string,
    opts: SendOptions = {},
  ): Promise<boolean> {
    if (!this.bot) return false;
    try {
      await this.bot.api.sendMessage(telegramId.toString(), text, {
        parse_mode: 'HTML',
        reply_markup: opts.replyMarkup,
      });
      return true;
    } catch (err) {
      this.logger.warn(`sendToTelegramId(${telegramId}) failed: ${(err as Error).message}`);
      return false;
    }
  }

  isReady(): boolean {
    return this.bot !== null;
  }
}
