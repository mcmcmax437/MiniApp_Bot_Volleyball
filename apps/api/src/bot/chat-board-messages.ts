/**
 * Texts and buttons for the group "board": a live list of upcoming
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
  hostName: string;
  /** Host's Telegram id: their own game gets "Manage", not "Leave". */
  hostTgId: string;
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
    /** On a full game: in the picture and on its button. */
    noSeatsShort: string;
    trainingLabel: string;
    host: string;
    coach: string;
    spotsLeft: (n: number) => string;
    open: string;
    adminsOnly: string;
    adminsOnlyPost: string;
    /** Reply to the shared list when /games can't be answered privately. */
    listIsHere: string;
    join: string;
    leave: string;
    left: string;
    /** Group buttons look the same to everyone, so leaving takes a second tap. */
    alreadyTapAgain: string;
    leaveTapAgain: string;
    notIn: string;
    /** The host leaving would cancel the game, so chats don't allow it. */
    hostStays: string;
    /** The host's button on their own game: opens it in the app to manage or cancel. */
    manage: string;
    joined: string;
    already: string;
    /** Joined, and the bot created their profile. Telegram allows 200 characters. */
    joinedNew: string;
    noSeats: string;
    failed: string;
    /** Buttons under the message field (reply keyboard). */
    keyGames: string;
    keyMine: string;
    /** Sent with those buttons. */
    keysReady: string;
    /** Group greeting, then who to ask: about games, about the bot itself. */
    hello: (bot: string) => string;
    askGames: string;
    askTech: string;
    /** Group: members no longer have the buttons under the message field. */
    keysGone: string;
    mineTitle: string;
    mineEmpty: string;
    /** Admins only, under their own list: post it for the whole group. */
    showAll: string;
    /** When the bot can't answer one member by itself: a button to tap. */
    onlyYou: string;
    show: string;
  }
> = {
  uk: {
    title: 'Ігри',
    pickCity: 'Яке місто показувати в цьому чаті?',
    empty: 'Поки немає ігор.',
    full: 'повна',
    training: 'тренування',
    noSeatsShort: 'Місць немає',
    trainingLabel: 'Тренування',
    host: 'Організатор',
    coach: 'Тренер',
    spotsLeft: (n) => (n === 1 ? 'Залишилось 1 місце' : `Вільних місць: ${n}`),
    open: 'Відкрити VolleyBot',
    adminsOnly: 'Місто змінюють лише адміни групи.',
    adminsOnlyPost: 'Список для всіх надсилають лише адміни групи.',
    listIsHere: 'Список ігор тут ⬆️',
    join: 'Іду',
    leave: 'Покинути',
    left: 'Готово, тебе більше немає в грі',
    alreadyTapAgain: 'Ти вже в цій грі. Щоб покинути її, натисни ще раз.',
    leaveTapAgain: 'Точно покинути гру? Натисни ще раз.',
    notIn: 'Тебе немає в цій грі',
    hostStays: 'Ти організатор. Скасувати гру можна у VolleyBot.',
    manage: '⚙️ Керувати',
    joined: 'Ти в грі ✓',
    already: 'Ти вже в цій грі',
    joinedNew: 'Ти в грі ✓ Відкрий VolleyBot, щоб вказати свій рівень і отримувати нагадування.',
    noSeats: 'Місць уже немає',
    failed: 'Не вийшло. Спробуй у VolleyBot.',
    keyGames: '🏐 Ігри',
    keyMine: '✅ Мої записи',
    keysReady: 'Ігри тепер можна відкрити кнопкою під полем вводу ⬇️',
    hello: (bot) => `🏐 Привіт! Я ${bot}, відповідаю за запис на тренування з волейболу.`,
    askGames: 'Створення ігор і всі питання про них',
    askTech: 'Технічні питання',
    keysGone: 'Кнопки під полем вводу прибрано. Записатися можна у списку ігор ⬆️',
    mineTitle: 'Мої записи',
    mineEmpty: 'Ти ще нікуди не записаний.',
    showAll: '📢 Показати всім',
    onlyYou: 'Побачиш лише ти 👇',
    show: 'Показати',
  },
  ru: {
    title: 'Игры',
    pickCity: 'Какой город показывать в этом чате?',
    empty: 'Пока нет игр.',
    full: 'полная',
    training: 'тренировка',
    noSeatsShort: 'Мест нет',
    trainingLabel: 'Тренировка',
    host: 'Организатор',
    coach: 'Тренер',
    spotsLeft: (n) => (n === 1 ? 'Осталось 1 место' : `Свободных мест: ${n}`),
    open: 'Открыть VolleyBot',
    adminsOnly: 'Город меняют только админы группы.',
    adminsOnlyPost: 'Список для всех отправляют только админы группы.',
    listIsHere: 'Список игр здесь ⬆️',
    join: 'Иду',
    leave: 'Покинуть',
    left: 'Готово, тебя больше нет в игре',
    alreadyTapAgain: 'Ты уже в этой игре. Чтобы выйти, нажми ещё раз.',
    leaveTapAgain: 'Точно выйти из игры? Нажми ещё раз.',
    notIn: 'Тебя нет в этой игре',
    hostStays: 'Ты организатор. Отменить игру можно в VolleyBot.',
    manage: '⚙️ Управлять',
    joined: 'Ты в игре ✓',
    already: 'Ты уже в этой игре',
    joinedNew: 'Ты в игре ✓ Открой VolleyBot, чтобы указать свой уровень и получать напоминания.',
    noSeats: 'Мест уже нет',
    failed: 'Не получилось. Попробуй в VolleyBot.',
    keyGames: '🏐 Игры',
    keyMine: '✅ Мои записи',
    keysReady: 'Игры теперь можно открыть кнопкой под полем ввода ⬇️',
    hello: (bot) => `🏐 Привет! Я ${bot}, отвечаю за запись на тренировки по волейболу.`,
    askGames: 'Создание игр и все вопросы о них',
    askTech: 'Технические вопросы',
    keysGone: 'Кнопки под полем ввода убраны. Записаться можно в списке игр ⬆️',
    mineTitle: 'Мои записи',
    mineEmpty: 'Ты пока никуда не записан.',
    showAll: '📢 Показать всем',
    onlyYou: 'Увидишь только ты 👇',
    show: 'Показать',
  },
  pl: {
    title: 'Gry',
    pickCity: 'Które miasto pokazywać na tym czacie?',
    empty: 'Na razie brak gier.',
    full: 'pełna',
    training: 'trening',
    noSeatsShort: 'Brak miejsc',
    trainingLabel: 'Trening',
    host: 'Organizator',
    coach: 'Trener',
    spotsLeft: (n) => (n === 1 ? 'Zostało 1 miejsce' : `Wolne miejsca: ${n}`),
    open: 'Otwórz VolleyBot',
    adminsOnly: 'Miasto mogą zmienić tylko admini grupy.',
    adminsOnlyPost: 'Listę dla wszystkich mogą wysłać tylko admini grupy.',
    listIsHere: 'Lista gier jest tutaj ⬆️',
    join: 'Gram',
    leave: 'Opuść',
    left: 'Nie jesteś już w tej grze',
    alreadyTapAgain: 'Już jesteś w tej grze. Aby ją opuścić, naciśnij jeszcze raz.',
    leaveTapAgain: 'Na pewno opuścić grę? Naciśnij jeszcze raz.',
    notIn: 'Nie ma Cię w tej grze',
    hostStays: 'Jesteś organizatorem. Grę możesz odwołać w VolleyBot.',
    manage: '⚙️ Zarządzaj',
    joined: 'Jesteś w grze ✓',
    already: 'Już jesteś w tej grze',
    joinedNew: 'Jesteś w grze ✓ Otwórz VolleyBot, żeby podać swój poziom i dostawać przypomnienia.',
    noSeats: 'Brak miejsc',
    failed: 'Nie udało się. Spróbuj w VolleyBot.',
    keyGames: '🏐 Gry',
    keyMine: '✅ Moje zapisy',
    keysReady: 'Gry otworzysz teraz przyciskiem pod polem wiadomości ⬇️',
    hello: (bot) => `🏐 Cześć! Jestem ${bot}, odpowiadam za zapisy na treningi siatkówki.`,
    askGames: 'Tworzenie gier i wszystkie pytania o nie',
    askTech: 'Pytania techniczne',
    keysGone: 'Przyciski pod polem wiadomości zostały usunięte. Zapisy są na liście gier ⬆️',
    mineTitle: 'Moje zapisy',
    mineEmpty: 'Nie jesteś jeszcze nigdzie zapisany.',
    showAll: '📢 Pokaż wszystkim',
    onlyYou: 'Zobaczysz tylko ty 👇',
    show: 'Pokaż',
  },
  en: {
    title: 'Games',
    pickCity: 'Which city should this chat show?',
    empty: 'No games yet.',
    full: 'full',
    training: 'training',
    noSeatsShort: 'No spots',
    trainingLabel: 'Training',
    host: 'Host',
    coach: 'Coach',
    spotsLeft: (n) => (n === 1 ? '1 spot left' : `${n} spots left`),
    open: 'Open VolleyBot',
    adminsOnly: 'Only group admins can change the city.',
    adminsOnlyPost: 'Only group admins can post the list for everyone.',
    listIsHere: 'The list of games is here ⬆️',
    join: "I'm in",
    leave: 'Leave',
    left: 'You left the game',
    alreadyTapAgain: "You're already in this game. Tap again to leave it.",
    leaveTapAgain: 'Leave this game? Tap again.',
    notIn: "You're not in this game",
    hostStays: "You're the host. Cancel the game in VolleyBot.",
    manage: '⚙️ Manage',
    joined: "You're in ✓",
    already: "You're already in this game",
    joinedNew: "You're in ✓ Open VolleyBot to set your level and get reminders.",
    noSeats: 'No seats left',
    failed: "That didn't work. Try in VolleyBot.",
    keyGames: '🏐 Games',
    keyMine: '✅ My games',
    keysReady: 'Open games with the button under the message field ⬇️',
    hello: (bot) => `🏐 Hi! I'm ${bot}, I take sign-ups for volleyball practice.`,
    askGames: 'Creating games and all questions about them',
    askTech: 'Technical questions',
    keysGone: 'The buttons under the message field are gone. Sign up in the list of games ⬆️',
    mineTitle: 'My games',
    mineEmpty: "You haven't signed up for any game yet.",
    showAll: '📢 Show everyone',
    onlyYou: 'Only you will see it 👇',
    show: 'Show',
  },
};

export function boardCopy(lang: BoardLang) {
  return COPY[lang];
}

export type QuickKey = 'games' | 'mine';

/**
 * A button that stays under the message field, so nobody types /games. A tap
 * sends the label as a normal message; quickKeyOf() reads it back.
 * In groups that message notifies every member, so only a few people get it:
 * `selective` shows it just to the people the message mentions.
 * "My games" is hidden for now, but still answered where it was sent before.
 */
export function quickKeyboard(lang: BoardLang, selective: boolean) {
  const c = COPY[lang];
  return {
    keyboard: [[{ text: c.keyGames }]],
    selective,
    is_persistent: true,
    resize_keyboard: true,
  };
}

/** Which button a message came from, in any language; null for other text. */
export function quickKeyOf(text: string | undefined): QuickKey | null {
  const t = text?.trim();
  if (!t) return null;
  for (const c of Object.values(COPY)) {
    if (t === c.keyGames) return 'games';
    if (t === c.keyMine) return 'mine';
  }
  return null;
}

/** Every button label, for matching taps. */
export const QUICK_KEY_LABELS: string[] = Object.values(COPY).flatMap((c) => [c.keyGames, c.keyMine]);

/** Descriptions for Telegram's "/" menu. Ukrainian is the default. */
export const COMMAND_MENU: Record<BoardLang, { games: string; gamesAll: string; city: string }> = {
  uk: { games: 'Список ігор', gamesAll: 'Список ігор для всієї групи', city: 'Вибрати місто для цього чату' },
  ru: { games: 'Список игр', gamesAll: 'Список игр для всей группы', city: 'Выбрать город для этого чата' },
  pl: { games: 'Lista gier', gamesAll: 'Lista gier dla całej grupy', city: 'Wybierz miasto dla tego czatu' },
  en: { games: 'List of games', gamesAll: 'List of games for the whole group', city: 'Pick the city for this chat' },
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

/** Street and number for the map button; the place's name if there is no street. */
function shortAddress(g: BoardGame): string {
  const name = g.venueName.trim();
  const parts = g.address.split(',').map((p) => p.trim()).filter(Boolean);
  // Older addresses may start with the place's name.
  if (parts.length > 1 && parts[0].toLowerCase() === name.toLowerCase()) parts.shift();
  const street = (parts[0] ?? '').replace(/^(ul\.|ulica)\s*/i, '');
  // Only a postcode and a town: that says less than the name.
  const s = !street || /^\d{2}-\d{3}/.test(street) ? name || street : street;
  return s.length > 24 ? `${s.slice(0, 23)}…` : s;
}

/**
 * Google Maps: the exact point when the host set one on the map, otherwise a
 * search by address. Same rules as googleMapsUrl in the Mini App.
 */
export function venueMapUrl(v: {
  address: string;
  city: string;
  lat: number;
  lng: number;
  pinned: boolean;
}): string {
  const query = v.pinned
    ? `${v.lat},${v.lng}`
    : v.address.includes(v.city)
      ? v.address
      : `${v.address}, ${v.city}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** Title of the board, also the caption of its picture. */
export function boardTitle(opts: { city: string; lang: BoardLang; mine?: boolean }): string {
  if (opts.mine) return `✅ <b>${esc(COPY[opts.lang].mineTitle)}</b>`;
  return `🏐 <b>${COPY[opts.lang].title} · ${esc(cityLabel(opts.city, opts.lang))}</b>`;
}

/** Board without a picture. Games themselves are buttons (see boardKeyboard). */
export function boardText(opts: {
  city: string;
  lang: BoardLang;
  games: BoardGame[];
  mine?: boolean;
}): string {
  const title = boardTitle(opts);
  const empty = opts.mine ? COPY[opts.lang].mineEmpty : COPY[opts.lang].empty;
  return opts.games.length ? title : `${title}\n\n${empty}`;
}

export type KeyboardRow = Array<
  | { text: string; url: string }
  | { text: string; callback_data: string; style?: 'success' | 'danger' }
>;

/**
 * One row per game: its date and time (opens it in the Mini App), its address
 * (Google Maps) and "I'm in" (joins right from the chat). Last row opens the app.
 * A full game keeps its row, with "No spots" in place of "I'm in". Where only
 * one person sees the board, their own games get "Leave" instead. On a group's
 * shared board both other buttons bring a player their personal board.
 */
export function boardKeyboard(opts: {
  lang: BoardLang;
  games: BoardGame[];
  /** "<bot>/<app>" or "<bot>" (TelegramSender.getAppPath). */
  appPath: string | null;
  /** The picture already shows seats, so its buttons leave them out. */
  withSeats: boolean;
  /** Set when only this person sees the board. */
  viewerTgId?: string | null;
}): KeyboardRow[] {
  const { lang } = opts;
  const c = COPY[lang];
  const rows: KeyboardRow[] = [];
  if (opts.appPath) {
    for (const g of opts.games.slice(0, BOARD_BUTTON_GAMES)) {
      const day = fmt(g.startAt, lang, { day: '2-digit', month: '2-digit' });
      const label = `${day} · ${timeLabel(g.startAt, lang)}${opts.withSeats ? ` · ${seats(g, lang)}` : ''}`;
      const row: KeyboardRow = [
        { text: label, url: gameLink(opts.appPath, g.id) },
        { text: `${MAP_ICON} ${shortAddress(g)}`, url: g.mapUrl },
      ];
      const full = g.occupied >= g.spotsTotal;
      const join = `${JOIN_CB_PREFIX}${g.id}`;
      if (opts.viewerTgId && g.hostTgId === opts.viewerTgId) {
        // Leaving would cancel the game: the host manages it in the app.
        row.push({ text: c.manage, url: gameLink(opts.appPath, g.id) });
      } else if (opts.viewerTgId && g.playerTgIds.includes(opts.viewerTgId)) {
        row.push({ text: c.leave, callback_data: `${LEAVE_CB_PREFIX}${g.id}`, style: 'danger' });
      } else if (full) row.push({ text: `🔒 ${c.noSeatsShort}`, callback_data: join });
      else row.push({ text: c.join, callback_data: join, style: 'success' });
      rows.push(row);
    }
    rows.push([{ text: c.open, url: `https://t.me/${opts.appPath}` }]);
  }
  return rows;
}

/** Results of a tap on "I'm in" and on "Leave". */
export type JoinAnswer = 'ok' | 'already' | 'full' | 'err';
export type LeaveAnswer = 'left' | 'notin' | 'host' | 'err';
