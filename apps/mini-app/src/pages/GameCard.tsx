import { Link, useNavigate } from "react-router-dom";
import { Icon } from "../Icon";
import { Photo } from "../Photo";
import { CURRENCY_SYMBOLS } from "../api";
import type { ApiGame, ApiGameParticipantUser } from "../api";
import { SkillBadge } from "../SkillBadge";
import { useI18n } from "../i18n";
import { formatGameDayShort, formatGameTimeOnly } from "../lib/datetime";
import { gameDisplayStatus, type GameDisplayStatus } from "../lib/game-status";
import "./GameCard.css";

function statusLabel(status: GameDisplayStatus, t: (key: string) => string): string {
  switch (status) {
    case "LIVE": return t('status.going');
    case "OPEN": return t('status.open');
    case "FULL": return t('status.full');
    case "CANCELLED": return t('status.cancelled');
    case "FINISHED": return t('status.finished');
    default: return status;
  }
}

/**
 * A stale React Query cache (older payload shape) can hand us join rows like
 * `{id, userId, user: {...}}` instead of the public user. Unwrap `.user`.
 */
function toParticipant(u: any): ApiGameParticipantUser {
  if (u && typeof u === 'object' && 'user' in u && u.user) {
    return u.user as ApiGameParticipantUser;
  }
  return u as ApiGameParticipantUser;
}

function formatMoney(minor: number): string {
  const v = minor / 100;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

/** zł and ₴ read after the number ("20 zł"); $ and € before it. */
function formatPrice(minor: number, currency: string): string {
  const sym = CURRENCY_SYMBOLS[currency as keyof typeof CURRENCY_SYMBOLS] ?? currency;
  const amount = formatMoney(minor);
  return currency === 'PLN' || currency === 'UAH' ? `${amount} ${sym}` : `${sym}${amount}`;
}

/** Seat squares per card; bigger lobbies are scaled to this many. */
const MAX_SEAT_SQUARES = 12;

interface GameCardProps {
  game: ApiGame;
}

/**
 * "Parket" game row: start time as the lead figure, then venue, a seat
 * strip (one dot per spot, filled = taken), and type · level · players.
 */
export function GameCard({ game }: GameCardProps) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const reserved = game.reservedCount ?? 0;
  const occupied = game.participantsCount + reserved;
  const squares = Math.min(game.spotsTotal, MAX_SEAT_SQUARES);
  const toSquares = (n: number) => Math.min(squares, Math.round((n / game.spotsTotal) * squares));
  const takenSquares = toSquares(game.participantsCount);
  const heldSquares = toSquares(occupied);
  const spotsLeft = Math.max(0, game.spotsTotal - occupied);
  const status = gameDisplayStatus(game);
  const inactive = status === "CANCELLED" || status === "FINISHED";

  const hostUser = toParticipant(game.host);
  const rest = (Array.isArray(game.participants) ? game.participants : [])
    .map(toParticipant)
    .filter((u) => u && u.id && u.id !== hostUser?.id);
  const people = [hostUser, ...rest].filter(Boolean);
  const visible = people.slice(0, 4);
  const overflow = people.length - visible.length;

  let spotsText: string;
  let spotsTone: "accent" | "muted" | "live";
  if (status === "LIVE") {
    spotsText = statusLabel(status, t);
    spotsTone = "live";
  } else if (inactive || status === "FULL" || spotsLeft === 0) {
    spotsText = statusLabel(inactive ? status : "FULL", t);
    spotsTone = "muted";
  } else {
    spotsText = t(spotsLeft === 1 ? 'game.spotsOneLeft' : 'game.spotsLeft', { n: spotsLeft });
    spotsTone = "accent";
  }

  return (
    <Link
      to={`/games/${game.id}`}
      className={`gameCard${inactive ? " isInactive" : ""}`}
    >
      <div className="gameCard-when">
        <span className="gameCard-time">
          {formatGameTimeOnly(game.startAt, { locale: lang })}
        </span>
        <span className="gameCard-day">
          {formatGameDayShort(game.startAt, { locale: lang })}
        </span>
      </div>

      <div className="gameCard-body">
        <div className="gameCard-row">
          <span className="gameCard-venue">{game.venue.name}</span>
          {game.totalCost > 0 && (
            <span className="gameCard-price">
              {formatPrice(game.perPlayerCost, game.currency)}
            </span>
          )}
        </div>

        <div className="gameCard-seatsRow" aria-label={`${occupied}/${game.spotsTotal}`}>
          {/* Squares for every lobby size. Up to MAX_SEAT_SQUARES one square is one
              seat; bigger lobbies are scaled down so every card looks the same. */}
          <span className="gameCard-seats" aria-hidden>
            {Array.from({ length: squares }, (_, i) => (
              <span
                key={i}
                className={`gameCard-seat${i < takenSquares ? " isTaken" : i < heldSquares ? " isHeld" : ""}`}
              />
            ))}
          </span>
          <span className={`gameCard-spots tone-${spotsTone}`}>
            {spotsTone === "live" && <span className="gameCard-liveDot" />}
            {spotsText}
          </span>
        </div>

        <div className="gameCard-row gameCard-meta">
          <span className="gameCard-tags">
            {/* Training replaces the court type here so the row fits on one line. */}
            {game.isTraining ? (
              <span className="gameCard-training">{t('game.training')}</span>
            ) : (
              <span>{t(`game.playType.${game.playType.toLowerCase()}`)}</span>
            )}
            <SkillBadge level={game.skillLevel} size="sm" />
            {game.isClosed && (
              <span className="gameCard-closed" title={t('game.closed')}>
                <Icon name="lock" size={12} />
                {t('game.closed')}
              </span>
            )}
          </span>
          <span className="gameCard-people">
            {visible.map((u) => {
              const hidden = !!u.identityHidden;
              return (
                <button
                  key={u.id}
                  type="button"
                  className="gameCard-person"
                  aria-label={
                    hidden
                      ? t('game.incognito')
                      : t('userProfile.viewNamed', { name: u.firstName ?? '' })
                  }
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!hidden && u.id) navigate(`/users/${u.id}`);
                  }}
                  data-analytics-label={hidden ? 'game-card-incognito' : 'game-card-open-profile'}
                >
                  <Photo
                    src={hidden ? null : (u.photoUrl ?? null)}
                    name={hidden ? t('game.incognito') : (u.firstName ?? null)}
                    size={24}
                  />
                </button>
              );
            })}
            {overflow > 0 && (
              <span className="gameCard-more" title={t('game.playersMore', { count: overflow })}>
                +{overflow}
              </span>
            )}
          </span>
        </div>
      </div>
    </Link>
  );
}
