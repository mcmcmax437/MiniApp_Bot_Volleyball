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
  address: string;
  /** Google Maps link to the venue. */
  mapUrl: string;
  /** What the map link searches for: "lat,lng" or an address. */
  mapQuery: string;
  hostName: string;
  occupied: number;
  spotsTotal: number;
  isTraining: boolean;
  /** 1-6, shown as S1-S6. */
  skill: number;
  /** Planned share per player in minor units, 0 = free. */
  pricePerPlayer: number;
  currency: string;
  /** Telegram ids of players in the game (to mark "you're in"). */
  playerTgIds: string[];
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
    /** Capitalized forms for the board picture. */
    fullLabel: string;
    trainingLabel: string;
    host: string;
    coach: string;
    /** Name of the map button (it shows an icon). */
    place: string;
    spotsLeft: (n: number) => string;
    open: string;
    adminsOnly: string;
    widgetsUnsupported: string;
    join: string;
    leave: string;
    left: string;
    /** Group buttons look the same to everyone, so leaving takes a second tap. */
    alreadyTapAgain: string;
    leaveTapAgain: string;
    notIn: string;
    /** The host leaving would cancel the game, so chats don't allow it. */
    hostStays: string;
    joined: string;
    already: string;
    /** Joined, and the bot created their profile. Telegram allows 200 characters. */
    joinedNew: string;
    noSeats: string;
    failed: string;
  }
> = {
  uk: {
    title: 'Ігри',
    pickCity: 'Яке місто показувати в цьому чаті?',
    empty: 'Поки немає ігор.',
    full: 'повна',
    training: 'тренування',
    fullLabel: 'Заповнена',
    trainingLabel: 'Тренування',
    host: 'Організатор',
    coach: 'Тренер',
    place: 'Місце',
    spotsLeft: (n) => (n === 1 ? 'Залишилось 1 місце' : `Вільних місць: ${n}`),
    open: 'Відкрити VolleyBot',
    adminsOnly: 'Місто змінюють лише адміни групи.',
    widgetsUnsupported: 'Telegram поки не підтримує віджети в цьому чаті.',
    join: 'Іду',
    leave: 'Покинути',
    left: 'Готово, тебе більше немає в грі',
    alreadyTapAgain: 'Ти вже в цій грі. Щоб покинути її, натисни ще раз.',
    leaveTapAgain: 'Точно покинути гру? Натисни ще раз.',
    notIn: 'Тебе немає в цій грі',
    hostStays: 'Ти організатор. Скасувати гру можна у VolleyBot.',
    joined: 'Ти в грі ✓',
    already: 'Ти вже в цій грі',
    joinedNew: 'Ти в грі ✓ Відкрий VolleyBot, щоб вказати свій рівень і отримувати нагадування.',
    noSeats: 'Місць уже немає',
    failed: 'Не вийшло. Спробуй у VolleyBot.',
  },
  ru: {
    title: 'Игры',
    pickCity: 'Какой город показывать в этом чате?',
    empty: 'Пока нет игр.',
    full: 'полная',
    training: 'тренировка',
    fullLabel: 'Заполнена',
    trainingLabel: 'Тренировка',
    host: 'Организатор',
    coach: 'Тренер',
    place: 'Место',
    spotsLeft: (n) => (n === 1 ? 'Осталось 1 место' : `Свободных мест: ${n}`),
    open: 'Открыть VolleyBot',
    adminsOnly: 'Город меняют только админы группы.',
    widgetsUnsupported: 'Telegram пока не поддерживает виджеты в этом чате.',
    join: 'Иду',
    leave: 'Покинуть',
    left: 'Готово, тебя больше нет в игре',
    alreadyTapAgain: 'Ты уже в этой игре. Чтобы выйти, нажми ещё раз.',
    leaveTapAgain: 'Точно выйти из игры? Нажми ещё раз.',
    notIn: 'Тебя нет в этой игре',
    hostStays: 'Ты организатор. Отменить игру можно в VolleyBot.',
    joined: 'Ты в игре ✓',
    already: 'Ты уже в этой игре',
    joinedNew: 'Ты в игре ✓ Открой VolleyBot, чтобы указать свой уровень и получать напоминания.',
    noSeats: 'Мест уже нет',
    failed: 'Не получилось. Попробуй в VolleyBot.',
  },
  pl: {
    title: 'Gry',
    pickCity: 'Które miasto pokazywać na tym czacie?',
    empty: 'Na razie brak gier.',
    full: 'pełna',
    training: 'trening',
    fullLabel: 'Pełna',
    trainingLabel: 'Trening',
    host: 'Organizator',
    coach: 'Trener',
    place: 'Miejsce',
    spotsLeft: (n) => (n === 1 ? 'Zostało 1 miejsce' : `Wolne miejsca: ${n}`),
    open: 'Otwórz VolleyBot',
    adminsOnly: 'Miasto mogą zmienić tylko admini grupy.',
    widgetsUnsupported: 'Telegram nie obsługuje jeszcze widżetów na tym czacie.',
    join: 'Gram',
    leave: 'Opuść',
    left: 'Nie jesteś już w tej grze',
    alreadyTapAgain: 'Już jesteś w tej grze. Aby ją opuścić, naciśnij jeszcze raz.',
    leaveTapAgain: 'Na pewno opuścić grę? Naciśnij jeszcze raz.',
    notIn: 'Nie ma Cię w tej grze',
    hostStays: 'Jesteś organizatorem. Grę możesz odwołać w VolleyBot.',
    joined: 'Jesteś w grze ✓',
    already: 'Już jesteś w tej grze',
    joinedNew: 'Jesteś w grze ✓ Otwórz VolleyBot, żeby podać swój poziom i dostawać przypomnienia.',
    noSeats: 'Brak miejsc',
    failed: 'Nie udało się. Spróbuj w VolleyBot.',
  },
  en: {
    title: 'Games',
    pickCity: 'Which city should this chat show?',
    empty: 'No games yet.',
    full: 'full',
    training: 'training',
    fullLabel: 'Full',
    trainingLabel: 'Training',
    host: 'Host',
    coach: 'Coach',
    place: 'Place',
    spotsLeft: (n) => (n === 1 ? '1 spot left' : `${n} spots left`),
    open: 'Open VolleyBot',
    adminsOnly: 'Only group admins can change the city.',
    widgetsUnsupported: 'Telegram does not support widgets in this chat yet.',
    join: "I'm in",
    leave: 'Leave',
    left: 'You left the game',
    alreadyTapAgain: "You're already in this game. Tap again to leave it.",
    leaveTapAgain: 'Leave this game? Tap again.',
    notIn: "You're not in this game",
    hostStays: "You're the host. Cancel the game in VolleyBot.",
    joined: "You're in ✓",
    already: "You're already in this game",
    joinedNew: "You're in ✓ Open VolleyBot to set your level and get reminders.",
    noSeats: 'No seats left',
    failed: "That didn't work. Try in VolleyBot.",
  },
};

export function boardCopy(lang: BoardLang) {
  return COPY[lang];
}

/** Descriptions for Telegram's "/" menu. Ukrainian is the default. */
export const COMMAND_MENU: Record<BoardLang, { games: string; city: string; widget: string; start: string }> = {
  uk: { games: 'Список ігор', city: 'Вибрати місто для цього чату', widget: 'Ігри віджетом', start: 'Почати' },
  ru: { games: 'Список игр', city: 'Выбрать город для этого чата', widget: 'Игры виджетом', start: 'Начать' },
  pl: { games: 'Lista gier', city: 'Wybierz miasto dla tego czatu', widget: 'Gry w widżecie', start: 'Start' },
  en: { games: 'List of games', city: 'Pick the city for this chat', widget: 'Games as a widget', start: 'Start' },
};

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

/** appPath: "<bot>/<app>" or "<bot>" (TelegramSender.getAppPath). */
export function gameLink(appPath: string, gameId: string): string {
  return `https://t.me/${appPath}?startapp=${encodeURIComponent(`g_${gameId}`)}`;
}

function seats(g: BoardGame, lang: BoardLang): string {
  if (g.occupied >= g.spotsTotal) return COPY[lang].full;
  return `${g.occupied}/${g.spotsTotal}`;
}

/** "Пт 25.12" */
export function shortDay(date: Date, lang: BoardLang): string {
  const wd = fmt(date, lang, { weekday: 'short' }).replace('.', '');
  const dm = fmt(date, lang, { day: '2-digit', month: '2-digit' });
  return `${wd.charAt(0).toUpperCase()}${wd.slice(1)} ${dm}`;
}

/** Games on a group board. More would make the picture too tall to read. */
export const BOARD_BUTTON_GAMES = 6;

/** Callback data for "I'm in" on a group board. */
export const JOIN_CB_PREFIX = 'bj:';
/** Callback data for "Leave". */
export const LEAVE_CB_PREFIX = 'bl:';
const MAP_ICON = '🗺️';

/**
 * Google Maps: the exact point when the host set one on the map, otherwise a
 * search by address. Same rules as googleMapsUrl in the Mini App.
 */
export function venueMapQuery(v: {
  address: string;
  city: string;
  lat: number;
  lng: number;
  pinned: boolean;
}): string {
  if (v.pinned) return `${v.lat},${v.lng}`;
  return v.address.includes(v.city) ? v.address : `${v.address}, ${v.city}`;
}

const MAP_URL = 'https://www.google.com/maps/search/?api=1&query=';

export function mapUrl(query: string): string {
  return MAP_URL + encodeURIComponent(query);
}

/** Title of the board, also the caption of its picture. */
export function boardTitle(opts: { city: string; lang: BoardLang }): string {
  return `🏐 <b>${COPY[opts.lang].title} · ${esc(cityLabel(opts.city, opts.lang))}</b>`;
}

/** Board without a picture. Games themselves are buttons (see boardKeyboard). */
export function boardText(opts: { city: string; lang: BoardLang; games: BoardGame[] }): string {
  const title = boardTitle(opts);
  return opts.games.length ? title : `${title}\n\n${COPY[opts.lang].empty}`;
}

export type KeyboardRow = Array<
  { text: string; url: string } | { text: string; callback_data: string }
>;

/**
 * One row per game: the game itself (opens it in the Mini App), its address
 * (Google Maps) and "I'm in" (joins right from the chat). Last row opens the app.
 * In a private chat a game the viewer is in gets "Leave" instead. A group shows
 * one keyboard to everyone: "I'm in" also leaves there, and a full game, which
 * nobody can join, gets "Leave".
 */
export function boardKeyboard(opts: {
  lang: BoardLang;
  games: BoardGame[];
  /** "<bot>/<app>" or "<bot>" (TelegramSender.getAppPath). */
  appPath: string | null;
  /** The picture already shows seats, so its buttons leave them out. */
  withSeats: boolean;
  /** Set in private chats only. */
  viewerTgId?: string | null;
}): KeyboardRow[] {
  const { lang } = opts;
  const c = COPY[lang];
  const rows: KeyboardRow[] = [];
  if (opts.appPath) {
    for (const g of opts.games.slice(0, BOARD_BUTTON_GAMES)) {
      const venue = g.venueName.length > 18 ? `${g.venueName.slice(0, 17)}…` : g.venueName;
      const day = fmt(g.startAt, lang, { day: '2-digit', month: '2-digit' });
      // Three buttons share the row, so the date and time go first: the end gets cut.
      const label = `${day} ${timeLabel(g.startAt, lang)} · ${venue}${opts.withSeats ? ` · ${seats(g, lang)}` : ''}`;
      const row: KeyboardRow = [
        { text: label, url: gameLink(opts.appPath, g.id) },
        { text: MAP_ICON, url: g.mapUrl },
      ];
      const full = g.occupied >= g.spotsTotal;
      const mine = opts.viewerTgId ? g.playerTgIds.includes(opts.viewerTgId) : full;
      if (mine) row.push({ text: c.leave, callback_data: `${LEAVE_CB_PREFIX}${g.id}` });
      else if (!full) row.push({ text: c.join, callback_data: `${JOIN_CB_PREFIX}${g.id}` });
      rows.push(row);
    }
    rows.push([{ text: c.open, url: `https://t.me/${opts.appPath}` }]);
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* Widget                                                              */
/* ------------------------------------------------------------------ */

/** Widget rows must fit without scrolling (max height 600 px). */
export const WIDGET_MAX_GAMES = 6;
const WIDGET_DATA_LIMIT = 1000; // Telegram limit is 1024 bytes
const WIDGET_URL_LIMIT = 256; // Telegram refuses longer links in a widget

/** Widget request: `j:<gameId>` = join that game. */
export const WIDGET_JOIN_PREFIX = 'j:';
/** `l:<gameId>` = leave it. */
export const WIDGET_LEAVE_PREFIX = 'l:';

/** Drops the address's last parts (country, city) until the link is short enough. */
function widgetMapQuery(query: string): string {
  const parts = query.split(', ');
  while (parts.length && mapUrl(parts.join(', ')).length > WIDGET_URL_LIMIT) parts.pop();
  return parts.join(', ');
}

/**
 * Compact state for the widget:
 * {t: title, g: [[id, day, time, venue, taken, total, training, mine, map]]}.
 * `map` is what the map link searches for, or "" when there was no room.
 * `viewerTgId` marks games the viewer is in (private chats only).
 * Drops games from the end until it fits in the 1 KB state limit.
 */
export function widgetData(opts: {
  city: string;
  lang: BoardLang;
  games: BoardGame[];
  viewerTgId?: string | null;
}): string {
  const { lang, viewerTgId } = opts;
  const row = (g: BoardGame, withMap: boolean) => [
    g.id,
    dayLabel(g.startAt, lang),
    timeLabel(g.startAt, lang),
    g.venueName.length > 22 ? `${g.venueName.slice(0, 21)}…` : g.venueName,
    g.occupied,
    g.spotsTotal,
    g.isTraining ? 1 : 0,
    viewerTgId && g.playerTgIds.includes(viewerTgId) ? 1 : 0,
    withMap ? widgetMapQuery(g.mapQuery) : '',
  ];
  const games = opts.games.slice(0, WIDGET_MAX_GAMES);
  const title = `${COPY[lang].title} · ${cityLabel(opts.city, lang)}`;
  // Too long: give up map links from the end first, then whole games.
  const tries = [
    ...games.map((_, i) => ({ n: games.length, maps: games.length - i })),
    ...games.map((_, i) => ({ n: games.length - i, maps: 0 })),
  ];
  for (const { n, maps } of tries) {
    const s = JSON.stringify({ t: title, g: games.slice(0, n).map((g, i) => row(g, i < maps)) });
    if (Buffer.byteLength(s, 'utf8') <= WIDGET_DATA_LIMIT) return s;
  }
  return JSON.stringify({ t: title, g: [] });
}

/** Answers the widget understands after a join or leave request. */
export type WidgetJoinAnswer = 'ok' | 'already' | 'full' | 'err';
export type WidgetLeaveAnswer = 'left' | 'notin' | 'host' | 'err';

/**
 * Self-contained widget HTML. It has no network access: state arrives in
 * chatData (updated by the bot). Tapping a game opens it in the Mini App;
 * The map icon opens Google Maps, "I'm in" / "Leave" ask the bot and show the answer.
 */
export function widgetHtml(opts: { lang: BoardLang; appPath: string }): string {
  const c = COPY[opts.lang];
  const L = JSON.stringify({
    u: opts.appPath,
    e: c.empty,
    f: c.full,
    tr: c.training,
    j: c.join,
    q: c.leave,
    p: c.place,
    g: MAP_URL,
    m: {
      ok: c.joined,
      already: c.already,
      full: c.noSeats,
      left: c.left,
      notin: c.notIn,
      host: c.hostStays,
      err: c.failed,
    },
  });
  return `<style>
body{margin:0;font:14px/1.3 system-ui,sans-serif;color:var(--tg-theme-text-color,#1d1a17);background:var(--tg-theme-bg-color,#fff)}
.w{padding:10px 12px}
h3{margin:0 0 6px;font-size:15px}
.d{margin:8px 0 2px;font-size:12px;color:var(--tg-theme-hint-color,#8a8178)}
.r{display:flex;align-items:center;gap:8px;border-top:1px solid rgba(127,127,127,.15)}
button{border:0;background:none;color:inherit;font:inherit;padding:0}
.o{display:flex;align-items:center;gap:8px;flex:1;min-width:0;padding:8px 0;text-align:left}
.t{font-weight:600;min-width:42px}
.v{flex:1;min-width:0}
.v div{white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.s{font-size:12px;color:var(--tg-theme-hint-color,#8a8178)}
.j{font-size:13px;font-weight:600;padding:5px 11px;border-radius:14px;background:#c8502a;color:#fff}
.j[disabled]{opacity:.5}
.p{font-size:13px;font-weight:600;padding:4px 10px;border-radius:14px;border:1px solid rgba(127,127,127,.4)}
.p[disabled]{opacity:.5}
.p svg{display:block;width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round}
.x .v,.x .t{opacity:.55}
.n{color:var(--tg-theme-hint-color,#8a8178)}
#m{margin-top:6px;font-size:12px;color:var(--tg-theme-hint-color,#8a8178);min-height:15px}
</style>
<div class="w"><h3 id="h">VolleyBot</h3><div id="l"></div><div id="m"></div></div>
<script>
var W=window.TelegramWidget,L=${L};
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
function say(k){document.getElementById('m').textContent=L.m[k]||L.m.err}
function ask(q,r,b){b.disabled=true;W.request(q+r[0]).then(function(a){
var k=String(a&&a.result!=null?a.result:a);
if(k==='ok'){r[7]=1;r[4]++}else if(k==='already')r[7]=1;else if(k==='left'){r[7]=0;r[4]--}else if(k==='notin')r[7]=0;else b.disabled=false;
if(k==='ok'||k==='left'){if(W.HapticFeedback)W.HapticFeedback.notificationOccurred('success')}
say(k);show()},function(){say('err');b.disabled=false})}
function map(r){var p=el('button','p');p.setAttribute('aria-label',L.p);
p.innerHTML='<svg viewBox="0 0 24 24"><path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15"/></svg>';
p.addEventListener('click',function(){W.openLink(L.g+encodeURIComponent(r[8]))});return p}
var s={t:'VolleyBot',g:[]};
function draw(){
try{s=JSON.parse(W.chatData)||s}catch(e){}
show()}
function show(){
document.getElementById('h').textContent='\\u{1F3D0} '+s.t;
var l=document.getElementById('l');l.textContent='';
if(!s.g||!s.g.length){l.appendChild(el('div','n',L.e));return}
var day='';
s.g.forEach(function(r){
if(r[1]!==day){day=r[1];l.appendChild(el('div','d',day))}
var full=r[4]>=r[5],row=el('div',full&&!r[7]?'r x':'r'),o=el('button','o');
o.appendChild(el('span','t',r[2]));
var v=el('div','v');v.appendChild(el('div','',r[3]));
v.appendChild(el('div','s',(full?L.f:r[4]+'/'+r[5])+(r[6]?' \\u00b7 '+L.tr:'')));o.appendChild(v);
o.addEventListener('click',function(){W.openTelegramLink('https://t.me/'+L.u+'?startapp=g_'+encodeURIComponent(r[0]))});
row.appendChild(o);
if(r[8])row.appendChild(map(r));
if(r[7]||!full){var b=el('button',r[7]?'p':'j',r[7]?L.q:L.j);b.addEventListener('click',function(){ask(r[7]?'${WIDGET_LEAVE_PREFIX}':'${WIDGET_JOIN_PREFIX}',r,b)});row.appendChild(b)}
l.appendChild(row)})}
if(W){W.onEvent('chatDataChanged',draw);draw();W.ready()}
</script>`;
}
