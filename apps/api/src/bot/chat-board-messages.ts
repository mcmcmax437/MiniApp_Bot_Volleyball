/**
 * Texts and widget HTML for the group "board": a live list of upcoming
 * games for one city that the bot keeps in a chat.
 */
import { appTimeZone } from './notify-messages';

export type BoardLang = 'uk' | 'pl' | 'en' | 'ru';

/** Cities a chat can follow. `value` is what venues store. */
export const BOARD_CITIES = ['Poznań', 'Warsaw'] as const;
export type BoardCity = (typeof BOARD_CITIES)[number];

export type BoardGame = {
  id: string;
  startAt: Date;
  venueName: string;
  occupied: number;
  spotsTotal: number;
  isTraining: boolean;
};

export function boardLang(locale?: string | null): BoardLang {
  const code = (locale ?? '').slice(0, 2);
  if (code === 'pl' || code === 'ru' || code === 'en') return code;
  return 'uk';
}

const CITY_LABEL: Record<BoardCity, Record<BoardLang, string>> = {
  'Poznań': { uk: 'Познань', ru: 'Познань', pl: 'Poznań', en: 'Poznań' },
  Warsaw: { uk: 'Варшава', ru: 'Варшава', pl: 'Warszawa', en: 'Warsaw' },
};

export function cityLabel(city: string, lang: BoardLang): string {
  return CITY_LABEL[city as BoardCity]?.[lang] ?? city;
}

const COPY: Record<
  BoardLang,
  {
    title: string;
    pickCity: string;
    empty: string;
    full: string;
    training: string;
    open: string;
    adminsOnly: string;
    widgetsUnsupported: string;
  }
> = {
  uk: {
    title: 'Ігри',
    pickCity: 'Яке місто показувати в цьому чаті?',
    empty: 'Поки немає ігор.',
    full: 'повна',
    training: 'тренування',
    open: 'Відкрити VolleyBot',
    adminsOnly: 'Місто змінюють лише адміни групи.',
    widgetsUnsupported: 'Telegram поки не підтримує віджети в цьому чаті.',
  },
  ru: {
    title: 'Игры',
    pickCity: 'Какой город показывать в этом чате?',
    empty: 'Пока нет игр.',
    full: 'полная',
    training: 'тренировка',
    open: 'Открыть VolleyBot',
    adminsOnly: 'Город меняют только админы группы.',
    widgetsUnsupported: 'Telegram пока не поддерживает виджеты в этом чате.',
  },
  pl: {
    title: 'Gry',
    pickCity: 'Które miasto pokazywać na tym czacie?',
    empty: 'Na razie brak gier.',
    full: 'pełna',
    training: 'trening',
    open: 'Otwórz VolleyBot',
    adminsOnly: 'Miasto mogą zmienić tylko admini grupy.',
    widgetsUnsupported: 'Telegram nie obsługuje jeszcze widżetów na tym czacie.',
  },
  en: {
    title: 'Games',
    pickCity: 'Which city should this chat show?',
    empty: 'No games yet.',
    full: 'full',
    training: 'training',
    open: 'Open VolleyBot',
    adminsOnly: 'Only group admins can change the city.',
    widgetsUnsupported: 'Telegram does not support widgets in this chat yet.',
  },
};

export function boardCopy(lang: BoardLang) {
  return COPY[lang];
}

const LOCALE_TAG: Record<BoardLang, string> = {
  uk: 'uk-UA',
  pl: 'pl-PL',
  en: 'en-GB',
  ru: 'ru-RU',
};

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function fmt(date: Date, lang: BoardLang, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(LOCALE_TAG[lang], {
    ...opts,
    timeZone: appTimeZone(),
  }).format(date);
}

/** "Пн, 21 груд." */
export function dayLabel(date: Date, lang: BoardLang): string {
  const s = fmt(date, lang, { weekday: 'short', day: 'numeric', month: 'short' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "18:00" */
export function timeLabel(date: Date, lang: BoardLang): string {
  return fmt(date, lang, { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function gameLink(botUsername: string, gameId: string): string {
  return `https://t.me/${botUsername}?startapp=${encodeURIComponent(`g_${gameId}`)}`;
}

function seats(g: BoardGame, lang: BoardLang): string {
  if (g.occupied >= g.spotsTotal) return COPY[lang].full;
  return `${g.occupied}/${g.spotsTotal}`;
}

/** HTML body of the pinned board message. */
export function boardText(opts: {
  city: string;
  lang: BoardLang;
  games: BoardGame[];
  botUsername: string | null;
}): string {
  const { lang, games } = opts;
  const c = COPY[lang];
  const lines = [`🏐 <b>${c.title} · ${esc(cityLabel(opts.city, lang))}</b>`];
  if (!games.length) {
    lines.push('', c.empty);
    return lines.join('\n');
  }
  let day = '';
  for (const g of games) {
    const d = dayLabel(g.startAt, lang);
    if (d !== day) {
      day = d;
      lines.push('', `<b>${esc(d)}</b>`);
    }
    const name = `${timeLabel(g.startAt, lang)} ${esc(g.venueName)}`;
    const label = opts.botUsername
      ? `<a href="${gameLink(opts.botUsername, g.id)}">${name}</a>`
      : name;
    const extra = g.isTraining ? ` · ${c.training}` : '';
    lines.push(`${label} · ${seats(g, lang)}${extra}`);
  }
  return lines.join('\n');
}

/* ------------------------------------------------------------------ */
/* Widget                                                              */
/* ------------------------------------------------------------------ */

/** Widget rows must fit without scrolling (max height 600 px). */
export const WIDGET_MAX_GAMES = 6;
const WIDGET_DATA_LIMIT = 1000; // Telegram limit is 1024 bytes

/**
 * Compact state for the widget: {t: title, g: [[id, day, time, venue, taken, total, training]]}.
 * Drops games from the end until it fits in the 1 KB state limit.
 */
export function widgetData(opts: {
  city: string;
  lang: BoardLang;
  games: BoardGame[];
}): string {
  const { lang } = opts;
  const rows = opts.games.slice(0, WIDGET_MAX_GAMES).map((g) => [
    g.id,
    dayLabel(g.startAt, lang),
    timeLabel(g.startAt, lang),
    g.venueName.length > 22 ? `${g.venueName.slice(0, 21)}…` : g.venueName,
    g.occupied,
    g.spotsTotal,
    g.isTraining ? 1 : 0,
  ]);
  const title = `${COPY[lang].title} · ${cityLabel(opts.city, lang)}`;
  for (let n = rows.length; n >= 0; n--) {
    const s = JSON.stringify({ t: title, g: rows.slice(0, n) });
    if (Buffer.byteLength(s, 'utf8') <= WIDGET_DATA_LIMIT) return s;
  }
  return JSON.stringify({ t: title, g: [] });
}

/**
 * Self-contained widget HTML. It has no network access: state arrives
 * in chatData (updated by the bot), a tap opens the game in the Mini App.
 */
export function widgetHtml(opts: { lang: BoardLang; botUsername: string }): string {
  const c = COPY[opts.lang];
  const L = JSON.stringify({
    u: opts.botUsername,
    e: c.empty,
    f: c.full,
    tr: c.training,
  });
  return `<style>
body{margin:0;font:14px/1.3 system-ui,sans-serif;color:var(--tg-theme-text-color,#1d1a17);background:var(--tg-theme-bg-color,#fff)}
.w{padding:10px 12px}
h3{margin:0 0 6px;font-size:15px}
.d{margin:8px 0 2px;font-size:12px;color:var(--tg-theme-hint-color,#8a8178)}
button{display:flex;align-items:center;gap:8px;width:100%;padding:7px 0;border:0;border-top:1px solid rgba(127,127,127,.15);background:none;color:inherit;font:inherit;text-align:left}
.t{font-weight:600;min-width:42px}
.v{flex:1;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.s{font-size:12px;padding:2px 7px;border-radius:9px;background:rgba(200,80,42,.12);color:#c8502a}
.x .s{background:rgba(127,127,127,.15);color:var(--tg-theme-hint-color,#8a8178)}
.x .v,.x .t{opacity:.55}
.n{color:var(--tg-theme-hint-color,#8a8178)}
</style>
<div class="w"><h3 id="h">VolleyBot</h3><div id="l"></div></div>
<script>
var W=window.TelegramWidget,L=${L};
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
function draw(){
var s={t:'VolleyBot',g:[]};try{s=JSON.parse(W.chatData)||s}catch(e){}
document.getElementById('h').textContent='\\u{1F3D0} '+s.t;
var l=document.getElementById('l');l.textContent='';
if(!s.g||!s.g.length){l.appendChild(el('div','n',L.e));return}
var day='';
s.g.forEach(function(r){
if(r[1]!==day){day=r[1];l.appendChild(el('div','d',day))}
var full=r[4]>=r[5],b=el('button',full?'x':'');
b.appendChild(el('span','t',r[2]));
b.appendChild(el('span','v',r[3]+(r[6]?' \\u00b7 '+L.tr:'')));
b.appendChild(el('span','s',full?L.f:r[4]+'/'+r[5]));
b.addEventListener('click',function(){W.openTelegramLink('https://t.me/'+L.u+'?startapp=g_'+encodeURIComponent(r[0]))});
l.appendChild(b)})}
if(W){W.onEvent('chatDataChanged',draw);draw();W.ready()}
</script>`;
}
