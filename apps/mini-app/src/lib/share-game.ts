/**
 * Share a game into Telegram chats via the native share sheet.
 *
 * Deep link: https://t.me/<bot>/<app>?startapp=g_<gameId> when the server
 * knows the @BotFather Mini App short name (older Telegram clients open it),
 * otherwise https://t.me/<bot>?startapp=g_<gameId> (Main Mini App, newer
 * clients only; older ones just open the bot chat).
 * The Mini App reads `start_param` on launch and opens /games/:id.
 *
 * Note: t.me/share/url only supports plain text (no HTML). The whole invite
 * goes in `url` so Telegram does not show the link twice.
 */

import { trackAnalytics } from './analytics-bus';

export const GAME_START_PREFIX = 'g_';

export function gameStartParam(gameId: string): string {
  return `${GAME_START_PREFIX}${gameId}`;
}

export function parseGameStartParam(param: string | null | undefined): string | null {
  if (!param || !param.startsWith(GAME_START_PREFIX)) return null;
  const id = param.slice(GAME_START_PREFIX.length).trim();
  return id || null;
}

export function gameDeepLink(
  botUsername: string,
  gameId: string,
  appShortName?: string | null,
): string {
  const user = botUsername.replace(/^@/, '').trim();
  const app = appShortName?.trim().replace(/^\/+|\/+$/g, '');
  const path = app ? `${user}/${app}` : user;
  return `https://t.me/${path}?startapp=${encodeURIComponent(gameStartParam(gameId))}`;
}

export type GameShareDetails = {
  /** "Волейбол · У залі" */
  title: string;
  /** "Понеділок, 21.12 · 18:00–20:00" */
  when: string;
  venueName: string;
  address?: string | null;
  /** "Рівень 3 · 25 zł з гравця" */
  meta?: string | null;
  spotsLine?: string | null;
  closedLine?: string | null;
  cta: string;
  link: string;
};

/**
 * Plain-text invite for Telegram (and any other chat when copied).
 * Order follows what a player checks: what, when, where, level and price,
 * seats, then one link at the end.
 */
export function buildGameShareText(d: GameShareDetails): string {
  const venue = d.venueName.trim();
  const addr = d.address?.trim();
  const place = addr && addr !== venue ? `${venue}, ${addr}` : venue;
  const lines = [`🏐 ${d.title.trim()}`, `🗓 ${d.when.trim()}`, `📍 ${place}`];
  if (d.meta?.trim()) lines.push(d.meta.trim());
  if (d.spotsLine?.trim()) lines.push(d.spotsLine.trim());
  if (d.closedLine?.trim()) lines.push(`🔒 ${d.closedLine.trim()}`);
  lines.push('', `${d.cta.trim()} ${d.link.trim()}`);
  return lines.join('\n');
}

/** Copies the invite text. Returns false when the clipboard is unavailable. */
export async function copyGameShareText(text: string, gameId: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (!ok) return false;
  }
  trackAnalytics({ type: 'game_share', screen: `/games/${gameId}`, target: gameId, meta: { via: 'copy' } });
  return true;
}

export function shareGameToTelegram(opts: {
  botUsername: string;
  gameId: string;
  text: string;
}): boolean {
  const user = opts.botUsername.replace(/^@/, '').trim();
  if (!user || !opts.gameId) return false;

  // t.me/share/url prepends `url` to `text`, which showed the link twice.
  // The text already ends with the deep link, so it goes in `url` alone.
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(opts.text)}`;

  const tg = window.Telegram?.WebApp as
    | { openTelegramLink?: (url: string) => void }
    | null
    | undefined;

  if (tg && typeof tg.openTelegramLink === 'function') {
    tg.openTelegramLink(shareUrl);
    trackAnalytics({
      type: 'game_share',
      screen: `/games/${opts.gameId}`,
      target: opts.gameId,
      meta: { via: 'telegram_link' },
    });
    return true;
  }

  window.open(shareUrl, '_blank', 'noopener,noreferrer');
  trackAnalytics({
    type: 'game_share',
    screen: `/games/${opts.gameId}`,
    target: opts.gameId,
    meta: { via: 'window_open' },
  });
  return true;
}
