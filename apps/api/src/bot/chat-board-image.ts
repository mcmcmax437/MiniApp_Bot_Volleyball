/**
 * Picture of the game list for the group board, in the look of the Mini App's
 * GameCard (see apps/mini-app/src/pages/GameCard.css). The
 * board is this photo with buttons under it.
 */
import * as path from 'node:path';
import type { ResvgRenderOptions } from '@resvg/resvg-js';
import {
  BOARD_BUTTON_GAMES,
  boardCopy,
  shortDay,
  timeLabel,
  type BoardGame,
  type BoardLang,
} from './chat-board-messages';

/**
 * Loaded on first use: it is a native module, and if it is missing on the
 * server only the picture should fail (the board falls back to text).
 */
function renderer(svg: string, options: ResvgRenderOptions) {
  const { Resvg } = require('@resvg/resvg-js') as typeof import('@resvg/resvg-js');
  return new Resvg(svg, options);
}

// dist/bot -> apps/api/assets/fonts (same depth from src/bot).
const FONT_DIR = path.join(__dirname, '..', '..', 'assets', 'fonts');
const FONT: ResvgRenderOptions['font'] = {
  fontFiles: ['Inter-400.ttf', 'Inter-500.ttf', 'Manrope-600.ttf'].map((f) => path.join(FONT_DIR, f)),
  loadSystemFonts: false,
  defaultFontFamily: 'Inter',
};

const C = {
  bg: '#f5f4f0',
  card: '#ffffff',
  border: '#e8e8e8',
  text: '#1c1b19',
  dim: '#6b6a65',
  empty: '#e9e7e1',
  accent: '#b8471f',
  // Trainings: tinted card, so they stand out from players' own games.
  coachCard: '#fbf1ec',
  coachBorder: '#e9bfae',
  // Full games: greyed out, but still readable (place, map and details stay useful).
  fullCard: '#e9e7e1',
  fullBorder: '#d9d6cd',
  fullSeat: '#aeaba2',
};

/** Same colors as .skillBadge-level_N in the Mini App. */
const SKILL_COLORS = ['#6b7280', '#5b7c99', '#5a8f78', '#9a7b4a', '#9a6a52', '#8a7a9a'];

const WIDTH = 400;
const SCALE = 3;
const PAD = 10;
const ROW = 98;
const GAP = 6;
/** Telegram crops very wide pictures, so one game still gets some height. */
const MIN_HEIGHT = 132;
const MAX_SQUARES = 12;
const BODY_X = PAD + 88;
const RIGHT_X = WIDTH - PAD - 14;

/** XML-safe text without emoji: the bundled fonts have no glyphs for them. */
function clean(s: string): string {
  return s
    .replace(/[\p{Extended_Pictographic}\p{Cc}\u200d\ufe0f]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

type TextStyle = { size: number; weight?: number; family?: string };

function text(x: number, y: number, s: string, o: TextStyle & { fill: string; anchor?: string }): string {
  return `<text x="${x}" y="${y}" font-family="${o.family ?? 'Inter'}" font-size="${o.size}" font-weight="${o.weight ?? 400}" fill="${o.fill}" text-anchor="${o.anchor ?? 'start'}">${esc(s)}</text>`;
}

function measure(s: string, o: TextStyle): number {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="50">${text(0, 30, s, { ...o, fill: '#000' })}</svg>`;
  return renderer(svg, { font: FONT }).getBBox()?.width ?? 0;
}

function fit(s: string, max: number, o: TextStyle): string {
  if (measure(s, o) <= max) return s;
  const chars = [...s];
  const cut = (n: number) => `${chars.slice(0, n).join('').trimEnd()}…`;
  let lo = 0;
  let hi = chars.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(cut(mid), o) <= max) lo = mid;
    else hi = mid - 1;
  }
  return cut(lo);
}

/** Address without the venue name in front (geocoded ones start with it). */
function address(g: BoardGame): string {
  const name = clean(g.venueName);
  const a = clean(g.address);
  if (!name || !a.toLowerCase().startsWith(name.toLowerCase())) return a;
  const rest = a.slice(name.length);
  return rest && !/^\s*,/.test(rest) ? a : rest.replace(/^[\s,]+/, '');
}

const SYMBOLS: Record<string, string> = { UAH: '₴', PLN: 'zł', EUR: '€', USD: '$' };

function price(g: BoardGame): string {
  if (g.pricePerPlayer <= 0) return '';
  const v = g.pricePerPlayer / 100;
  const amount = Number.isInteger(v) ? String(v) : v.toFixed(2);
  const sym = SYMBOLS[g.currency] ?? g.currency;
  return g.currency === 'EUR' || g.currency === 'USD' ? `${sym}${amount}` : `${amount} ${sym}`;
}

function row(g: BoardGame, y: number, lang: BoardLang): string {
  const c = boardCopy(lang);
  const left = Math.max(0, g.spotsTotal - g.occupied);
  const full = left === 0;
  const ink = full ? C.dim : C.text;
  const accent = full ? C.dim : C.accent;
  const card = full ? C.fullCard : g.isTraining ? C.coachCard : C.card;
  const border = full ? C.fullBorder : g.isTraining ? C.coachBorder : C.border;
  const out = [
    `<rect x="${PAD + 0.5}" y="${y + 0.5}" width="${WIDTH - PAD * 2 - 1}" height="${ROW - 1}" rx="14" fill="${card}" stroke="${border}"/>`,
    text(PAD + 14, y + 30, timeLabel(g.startAt, lang), {
      size: 21,
      weight: 600,
      family: 'Manrope',
      fill: ink,
    }),
    text(PAD + 14, y + 48, shortDay(g.startAt, lang), { size: 12, fill: C.dim }),
  ];

  const cost = price(g);
  let room = RIGHT_X - BODY_X;
  if (cost) {
    out.push(text(RIGHT_X, y + 27, cost, { size: 14, fill: C.dim, anchor: 'end' }));
    room -= measure(cost, { size: 14 }) + 10;
  }

  const name: TextStyle = { size: 15, weight: 500 };
  let nameX = BODY_X;
  if (g.isTraining) {
    const label = `${c.trainingLabel} ·`;
    out.push(text(nameX, y + 27, label, { ...name, fill: accent }));
    const w = measure(label, name) + 5;
    nameX += w;
    room -= w;
  }
  out.push(
    text(nameX, y + 27, fit(clean(g.venueName), room, name), { ...name, fill: ink }),
  );

  out.push(
    text(BODY_X, y + 44, fit(address(g), RIGHT_X - BODY_X - 34, { size: 12 }), { size: 12, fill: C.dim }),
  );

  // Who runs it: the coach of a training, or the player who set the game up.
  const role = `${g.isTraining ? c.coach : c.host}: `;
  const roleW = measure(`${role}|`, { size: 12 }) - measure('|', { size: 12 });
  const host = fit(clean(g.hostName) || '…', RIGHT_X - BODY_X - roleW, { size: 12, weight: 500 });
  out.push(
    text(BODY_X, y + 62, role, { size: 12, fill: C.dim }),
    text(BODY_X + roleW, y + 62, host, { size: 12, weight: 500, fill: g.isTraining ? accent : ink }),
  );

  // One square per seat; bigger games are scaled down, as in the app.
  const squares = Math.min(g.spotsTotal, MAX_SQUARES);
  const taken = Math.min(squares, Math.round((g.occupied / g.spotsTotal) * squares));
  for (let i = 0; i < squares; i++) {
    out.push(
      `<rect x="${BODY_X + i * 10}" y="${y + 75}" width="8" height="8" rx="2" fill="${full ? C.fullSeat : i < taken ? C.text : C.empty}"/>`,
    );
  }
  const labelX = BODY_X + squares * 10 + 6;
  if (full) {
    const style: TextStyle = { size: 11, weight: 500 };
    const w = measure(c.noSeatsShort, style) + 16;
    out.push(
      `<rect x="${labelX}" y="${y + 70}" width="${w}" height="18" rx="9" fill="${C.dim}"/>`,
      text(labelX + 8, y + 83, c.noSeatsShort, { ...style, fill: '#fff' }),
    );
  } else out.push(text(labelX, y + 83, c.spotsLeft(left), { size: 12, fill: C.accent }));

  // Not in the bottom corner: Telegram prints the message time over it.
  const badgeX = RIGHT_X - 26;
  out.push(
    `<rect x="${badgeX}" y="${y + 34}" width="26" height="16" rx="8" fill="${full ? C.fullSeat : (SKILL_COLORS[g.skill - 1] ?? SKILL_COLORS[0])}"/>`,
    text(badgeX + 13, y + 45.5, `S${g.skill}`, { size: 10, weight: 500, fill: '#fff', anchor: 'middle' }),
  );
  return out.join('');
}

/** SVG of the board. Also serves as the "did anything change" signature. */
export function boardSvg(opts: { lang: BoardLang; games: BoardGame[] }): string {
  const games = opts.games.slice(0, BOARD_BUTTON_GAMES);
  const content = games.length * ROW + Math.max(0, games.length - 1) * GAP;
  const height = Math.max(MIN_HEIGHT, content + PAD * 2);
  const top = (height - content) / 2;
  const body = games.length
    ? games.map((g, i) => row(g, top + i * (ROW + GAP), opts.lang)).join('')
    : text(WIDTH / 2, height / 2 + 5, boardCopy(opts.lang).empty, {
        size: 16,
        weight: 500,
        fill: C.dim,
        anchor: 'middle',
      });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}"><rect width="100%" height="100%" fill="${C.bg}"/>${body}</svg>`;
}

export function boardPng(svg: string): Buffer {
  return Buffer.from(
    renderer(svg, { font: FONT, fitTo: { mode: 'zoom', value: SCALE } }).render().asPng(),
  );
}
