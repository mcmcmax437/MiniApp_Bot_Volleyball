import { useEffect, useRef, useState } from 'react';
import { Icon } from '../Icon';
import { useI18n } from '../i18n';
import './DateTimeField.css';

type Part = 'day' | 'month' | 'year' | 'hour' | 'minute';
type Parts = Record<Part, number>;

const PARTS: Part[] = ['day', 'month', 'year', 'hour', 'minute'];
const MINUTE_STEP = 5;
const HOLD_DELAY_MS = 450;
const HOLD_REPEAT_MS = 110;

const pad = (n: number) => String(n).padStart(2, '0');
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

function parse(wall: string): Parts {
  const [y, mo, d, h, mi] = wall.split(/[-T:]/).map(Number);
  return { year: y, month: mo, day: d, hour: h, minute: mi };
}

function format(p: Parts): string {
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** One arrow press. Rolls over like a clock: 31 Dec + 1 day = 1 Jan. */
function step(p: Parts, part: Part, dir: 1 | -1): Parts {
  if (part === 'month' || part === 'year') {
    const months = p.year * 12 + (p.month - 1) + (part === 'year' ? 12 * dir : dir);
    const year = Math.floor(months / 12);
    const month = (months % 12) + 1;
    return { ...p, year, month, day: Math.min(p.day, daysIn(year, month)) };
  }
  const t = new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute));
  if (part === 'day') t.setUTCDate(p.day + dir);
  else if (part === 'hour') t.setUTCHours(p.hour + dir);
  else {
    const k = p.minute / MINUTE_STEP;
    t.setUTCMinutes((dir > 0 ? Math.floor(k) + 1 : Math.ceil(k) - 1) * MINUTE_STEP);
  }
  return parse(t.toISOString().slice(0, 16));
}

/** Typed number, clamped to what the part allows. */
function set(p: Parts, part: Part, value: number): Parts {
  const now = new Date().getUTCFullYear();
  const range: Record<Part, [number, number]> = {
    day: [1, daysIn(p.year, p.month)],
    month: [1, 12],
    year: [now, now + 5],
    hour: [0, 23],
    minute: [0, 59],
  };
  // "27" typed as a year means 2027.
  const v = part === 'year' && value < 100 ? 2000 + value : value;
  const next = { ...p, [part]: Math.min(range[part][1], Math.max(range[part][0], v)) };
  return { ...next, day: Math.min(next.day, daysIn(next.year, next.month)) };
}

interface Props {
  /** Wall clock `YYYY-MM-DDTHH:mm`, same as `<input type="datetime-local">`. */
  value: string;
  onChange: (value: string) => void;
}

/** Date and time as five blocks with arrows, plus the system calendar. */
export function DateTimeField({ value, onChange }: Props) {
  const { t, lang } = useI18n();
  const parts = parse(value);
  // Hold-to-repeat timers outlive a render, so they read the latest value here.
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  const timer = useRef<number>();
  const held = useRef(false);
  const [draft, setDraft] = useState<{ part: Part; text: string } | null>(null);

  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);

  const press = (part: Part, dir: 1 | -1) => {
    const { value: v, onChange: change } = latest.current;
    change(format(step(parse(v), part, dir)));
  };
  const hold = (part: Part, dir: 1 | -1) => {
    stop();
    held.current = false;
    const repeat = () => {
      held.current = true;
      press(part, dir);
      timer.current = window.setTimeout(repeat, HOLD_REPEAT_MS);
    };
    timer.current = window.setTimeout(repeat, HOLD_DELAY_MS);
  };

  const commit = () => {
    if (!draft) return;
    if (draft.text) onChange(format(set(parts, draft.part, Number(draft.text))));
    setDraft(null);
  };

  const arrow = (part: Part, dir: 1 | -1) => (
    <button
      type="button"
      className="dtField-arrow"
      aria-label={`${t(`datetime.${part}`)} ${dir > 0 ? '+' : '−'}`}
      onPointerDown={() => hold(part, dir)}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => {
        // The click that ends a long press has already been counted.
        if (!held.current) press(part, dir);
        held.current = false;
      }}
    >
      <Chevron up={dir > 0} />
    </button>
  );

  const date = value.slice(0, 10);
  const label = new Intl.DateTimeFormat(lang, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));

  return (
    <div className="dtField">
      <div className="dtField-calendar">
        <Icon name="calendar-01" size={16} />
        <span className="dtField-date">{label}</span>
        <span className="dtField-open">{t('datetime.calendar')}</span>
        {/* The real date input lies on top, so a tap opens the system calendar. */}
        <input
          type="date"
          value={date}
          aria-label={t('datetime.calendar')}
          onClick={(e) => {
            try {
              e.currentTarget.showPicker?.();
            } catch {
              /* The platform opens it by itself. */
            }
          }}
          onChange={(e) => {
            if (e.target.value) onChange(`${e.target.value}T${value.slice(11)}`);
          }}
        />
      </div>
      <div className="dtField-blocks">
        {PARTS.map((part) => (
          <div key={part} className={`dtField-block is-${part}`}>
            <span className="dtField-label">{t(`datetime.${part}`)}</span>
            {arrow(part, 1)}
            <input
              className="dtField-value"
              inputMode="numeric"
              maxLength={part === 'year' ? 4 : 2}
              aria-label={t(`datetime.${part}`)}
              value={
                draft?.part === part
                  ? draft.text
                  : part === 'year'
                    ? String(parts.year)
                    : pad(parts[part])
              }
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setDraft({ part, text: e.target.value.replace(/\D/g, '') })}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.blur();
                } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                  e.preventDefault();
                  setDraft(null);
                  press(part, e.key === 'ArrowUp' ? 1 : -1);
                }
              }}
            />
            {arrow(part, -1)}
          </div>
        ))}
      </div>
    </div>
  );
}

function Chevron({ up }: { up: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d={up ? 'M3 10.5 8 5.5l5 5' : 'M3 5.5l5 5 5-5'}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
