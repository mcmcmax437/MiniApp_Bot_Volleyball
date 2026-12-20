import { Link, useNavigate } from "react-router-dom";
import { Icon } from "../Icon";
import { Photo } from "../Photo";
import { CURRENCY_SYMBOLS } from "../api";
import type { ApiGame, ApiGameParticipantUser } from "../api";
import { SkillBadge } from "../SkillBadge";
import { AdminCrownBadge, isAdminUser } from "../AdminCrownBadge";
import { useI18n } from "../i18n";
import { effectiveSkillLevel, hasSkillBadge } from "../lib/skill";
import { resolveGameCover } from "../lib/play-type";
import { formatGameDateOnly, formatGameTimeOnly } from "../lib/datetime";
import { gameDisplayStatus, type GameDisplayStatus } from "../lib/game-status";
import "./GameCard.css";

function statusToBadgeClass(status: GameDisplayStatus): string {
  return `badge badge-${status.toLowerCase()}`;
}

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

function playTypeIcon(playType: ApiGame["playType"]) {
  switch (playType) {
    case "INDOOR": return "building-01";
    case "BEACH": return "tennis-ball";
    case "OUTDOOR":
    default: return "globe";
  }
}

/**
 * Normalize a participant entry from the games list payload to a
 * `ApiGameParticipantUser`. The list endpoint ships the public user shape
 * directly (`{id, firstName, ...}`), but a stale React Query cache (from
 * the previous build where `participants` was a richer join row) can
 * briefly hand us rows shaped like `{id, userId, user: {...}}`. We unwrap
 * `.user` when present so the avatar row keeps working across the cache
 * transition until the user reloads.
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

function timeUntil(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms < 0) return "Started";
  const hours = Math.floor(ms / (1000 * 60 * 60));
  if (hours < 1) {
    const mins = Math.floor(ms / (1000 * 60));
    return `in ${mins} min`;
  }
  if (hours < 24) return `in ${hours}h`;
  const days = Math.floor(hours / 24);
  return `in ${days}d`;
}

interface GameCardProps {
  game: ApiGame;
}

export function GameCard({ game }: GameCardProps) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const spotsLeft = game.spotsTotal - game.participantsCount - (game.reservedCount ?? 0);
  const occupied = game.participantsCount + (game.reservedCount ?? 0);
  const displayStatus = gameDisplayStatus(game);

  return (
    <Link to={`/games/${game.id}`} className="gameCard-link">
      <article className="card card-hover gameCard">
        {/* Hero: cover image as background, info overlaid on a dark
            bottom gradient. Modeled on the Flutter `GameHeroCard`
            reference — keeps the card compact so the feed scrolls
            further per screen. */}
        <div className="gameCard-hero">
          <img
            className="gameCard-heroImg"
            src={resolveGameCover(game)}
            alt=""
            loading="lazy"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).classList.add('gameCard-heroImg-fallback');
            }}
          />
          <div className="gameCard-heroOverlay" aria-hidden />

          {/* Top row: status badge (left) + capacity pill (right) */}
          <div className="gameCard-heroTop">
            <div className="gameCard-heroStatus">
              <div className={statusToBadgeClass(displayStatus)}>
                <span className="badge-dot" />
                {statusLabel(displayStatus, t)}
              </div>
              {game.isClosed && (
                <span className="closedPill" title={t('game.closed')}>
                  <Icon name="lock" size={12} /> {t('game.closed')}
                </span>
              )}
            </div>
            <div className="gameCard-heroPill" aria-label={`${occupied} of ${game.spotsTotal}`}>
              {occupied}/{game.spotsTotal}
            </div>
          </div>

          {/* Bottom: title + meta (left) + start-time clock (right) */}
          <div className="gameCard-heroBody">
            <div className="gameCard-heroLeft">
              <div className="gameCard-heroTitle">
                <Icon name={playTypeIcon(game.playType)} size={16} className="gameCard-heroTitleIcon" />
                <span>{t(`game.playType.${game.playType.toLowerCase()}`)}</span>
                <SkillBadge
                  level={game.skillLevel}
                  size="md"
                  className="gameCard-heroSkill"
                />
              </div>
              <div className="gameCard-heroMeta">
                <span>
                  <Icon name="calendar-01" size={14} />
                  {formatGameDateOnly(game.startAt, { locale: lang })}
                </span>
                <span>
                  <Icon name="map-pin" size={14} />
                  {game.venue.name}
                </span>
              </div>
            </div>
            <div
              className="gameCard-heroClock"
              aria-label={formatGameTimeOnly(game.startAt, { locale: lang })}
            >
                            <span className="gameCard-heroTime">
                {formatGameTimeOnly(game.startAt, { locale: lang })}
              </span>
            </div>
          </div>
        </div>

        {/* Compact info row beneath the hero: a horizontal strip of
            participant avatars (host first, then the rest) with the
            weighted skill badge anchored to each photo, plus the
            per-player price on the right. */}
        <div className="gameCard-info">
          <div className="gameCard-playersRow">
            {(() => {
              // The list endpoint ships the full participant array
              // (id-only join on the query side, expanded on the server).
              // We render the host first (so the organizer is always
              // visible), then the other participants in their joinedAt
              // order.
              //
              // `participants` and `host` may both be undefined for one
              // render cycle if a stale React Query cache is feeding us
              // an older payload shape. We default to empty arrays so
              // the card still renders something sensible (the host
              // avatar) until the cache catches up.
              const allRaw: any[] = Array.isArray(game.participants)
                ? game.participants
                : [];
              const hostUser: ApiGameParticipantUser = toParticipant(game.host);
              const rest = allRaw
                .map(toParticipant)
                .filter((u) => u && u.id && u.id !== hostUser.id);
              const ordered = [hostUser, ...rest].filter(Boolean);
              // Cap the visible avatars so the row stays compact on
              // phones. 5 fits a 360px card with a `+N` overflow chip.
              const maxAvatars = 5;
              const visible = ordered.slice(0, maxAvatars);
              const overflow = ordered.length - visible.length;
              return (
                <>
                  {visible.map((u) => {
                    const hidden = !!u.identityHidden;
                    const lvl = effectiveSkillLevel(u);
                    const label = hidden
                      ? t('game.incognito')
                      : (u.firstName ?? t('game.incognito'));
                    return (
                      <button
                        key={u.id}
                        type="button"
                        className="gameCard-playerBtn"
                        title={label}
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
                        data-analytics-label={
                          hidden ? 'game-card-incognito' : 'game-card-open-profile'
                        }
                      >
                        <Photo
                          src={hidden ? null : (u.photoUrl ?? null)}
                          name={hidden ? t('game.incognito') : (u.firstName ?? null)}
                          size={36}
                          topLeftBadge={
                            !hidden && isAdminUser(u) ? (
                              <AdminCrownBadge title={t('profile.status.admin')} size="sm" />
                            ) : null
                          }
                          bottomRightBadge={
                            !hidden && hasSkillBadge(u) ? (
                              <SkillBadge
                                level={lvl}
                                wheelchair={!!u.showWheelchairBadge}
                                size="sm"
                                className="skillBadge-on-photo"
                              />
                            ) : null
                          }
                        />
                      </button>
                    );
                  })}
                  {overflow > 0 && (
                    <span
                      className="gameCard-playersMore"
                      title={t('game.playersMore', { count: overflow })}
                    >
                      +{overflow}
                    </span>
                  )}
                </>
              );
            })()}
          </div>

          <div className="gameCard-right">
            <div className="gameCard-hostSub">
              <strong>{occupied}</strong>/{game.spotsTotal} {t('game.playersShort')}
              {spotsLeft > 0 && (
                <span className="gameCard-capacityFree"> · {t('game.spotsLeftShort', { count: spotsLeft })}</span>
              )}
            </div>
            {game.totalCost > 0 && (
              <div className="gameCard-price">
                <span className="gameCard-priceValue">
                  {formatPrice(game.perPlayerCost, game.currency)}
                </span>
                <span className="gameCard-priceLabel">{t('game.perPlayerShort')}</span>
              </div>
            )}
          </div>
        </div>

        {spotsLeft > 0 && spotsLeft <= 3 && game.status === "OPEN" && (
          <div className="gameCard-urgent">
            <span>{t(spotsLeft === 1 ? 'game.spotsOneLeft' : 'game.spotsLeft', { n: spotsLeft })}</span>
          </div>
        )}
      </article>
    </Link>
  );
}
