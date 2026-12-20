import { useMemo, useState } from "react";
import { useQuery } from "react-query";
import { Link, useNavigate } from "react-router-dom";
import { useApi } from "../api";
import { botAlertsGranted, requestBotAlerts, useTelegram } from "../tg";
import { Icon } from "../Icon";
import { Photo } from "../Photo";
import { SkillBadge } from "../SkillBadge";
import { useI18n } from "../i18n";
import { effectiveSkillLevel, hasSkillBadge } from "../lib/skill";
import { isEvalDone } from "../lib/eval-done";
import { FILTER_GAMES_BY_CITY } from "../lib/city-filter";
import { cityFilterFor, cityKeyOf } from "../lib/cities";
import { isGameLive } from "../lib/game-status";
import { gameDayParts } from "../lib/datetime";
import { CitySwitch } from "../components/CitySwitch";
import { GameCard } from "./GameCard";
import "./Home.css";

function hasOnboardedLocally(): boolean {
  try {
    return localStorage.getItem("volley:onboarded:v1") === "1";
  } catch {
    return false;
  }
}

/** Ukrainian/Russian/Polish-safe plural pick (one / few / many). */
function pluralForm(n: number): "one" | "few" | "many" {
  const a = n % 10;
  const b = n % 100;
  if (a === 1 && b !== 11) return "one";
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return "few";
  return "many";
}

export function HomePage() {
  const api = useApi();
  const { user, webApp, photoUrl } = useTelegram();
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const meQ = useQuery(["me"], () => api.me(), {
    refetchOnMount: "always",
    staleTime: 0,
  });
  const cityQ = useQuery(["default-city"], () => api.defaultCity());

  // The player picks Warsaw or Poznań explicitly (CitySwitch). Until they
  // do, every city's games are listed.
  const cityKey = cityKeyOf(meQ.data?.city);
  const filterCity = FILTER_GAMES_BY_CITY ? cityFilterFor(meQ.data?.city) : undefined;
  const gamesQ = useQuery(
    ["games", filterCity ?? "ALL", "HOME", "v6"],
    () => api.listGames(filterCity ? { city: filterCity } : {}),
    { enabled: !!meQ.data || cityQ.isFetched },
  );
  const pendingEvalQ = useQuery(
    ["evaluations", "pending"],
    () => api.listPendingEvaluations(),
    {
      enabled: !!meQ.data?.id,
      staleTime: 15_000,
      refetchOnWindowFocus: true,
    },
  );
  const rateGames = useMemo(
    () =>
      (pendingEvalQ.data?.games ?? []).filter((g) => !isEvalDone(g.id)).slice(0, 3),
    [pendingEvalQ.data],
  );

  const [alertsOn, setAlertsOn] = useState(botAlertsGranted);
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const firstName = meQ.data?.firstName ?? user?.first_name ?? "";

  // Joinable / live lobbies only, live first, then by kickoff.
  const upcoming = useMemo(() => {
    const now = Date.now();
    return (gamesQ.data ?? [])
      .filter((g) => g.status === "OPEN" || g.status === "FULL")
      .filter((g) => new Date(g.startAt).getTime() >= now - 5 * 60 * 60 * 1000)
      .sort((a, b) => {
        const aLive = isGameLive(a) ? 0 : 1;
        const bLive = isGameLive(b) ? 0 : 1;
        if (aLive !== bLive) return aLive - bLive;
        return new Date(a.startAt).getTime() - new Date(b.startAt).getTime();
      });
  }, [gamesQ.data]);

  const openGames = upcoming.filter((g) => g.status === "OPEN");
  const freeSpots = openGames.reduce(
    (sum, g) => sum + Math.max(0, g.spotsTotal - g.participantsCount - (g.reservedCount ?? 0)),
    0,
  );

  // Next 7 days, each marked when it has a game.
  const week = useMemo(() => {
    const busy = new Set(upcoming.map((g) => gameDayParts(g.startAt).key));
    return Array.from({ length: 7 }, (_, i) => {
      const p = gameDayParts(new Date(Date.now() + i * 24 * 3600_000), { locale: lang });
      return { ...p, hasGames: busy.has(p.key), isToday: i === 0 };
    });
  }, [upcoming, lang]);

  const listed = pickedDay
    ? upcoming.filter((g) => gameDayParts(g.startAt).key === pickedDay)
    : upcoming.slice(0, 5);

  const needsOnboarding =
    meQ.data != null &&
    effectiveSkillLevel(meQ.data) == null &&
    !hasOnboardedLocally();

  const goCreate = () => {
    webApp?.HapticFeedback?.impactOccurred?.("medium");
    navigate("/create");
  };
  const goWelcome = () => {
    webApp?.HapticFeedback?.impactOccurred?.("light");
    navigate("/welcome");
  };

  const heading = cityKey ? t(`home.heading.${cityKey}`) : t("home.heading.all");
  const openForm = pluralForm(openGames.length);
  const freeForm = pluralForm(freeSpots);

  return (
    <div className="home">
      <div className="home-top">
        <CitySwitch className="home-city" />
        <Link to="/profile" className="home-avatar" aria-label={t("nav.profile")}>
          <Photo src={meQ.data?.photoUrl ?? photoUrl ?? null} name={firstName} size={40} />
        </Link>
      </div>

      <header className="home-hero">
        <div className="home-hero-titleRow">
          <h1 className="home-hero-title">{heading}</h1>
          {meQ.data?.isSuperAdmin && (
            <span className="home-hero-adminPill" data-analytics-label="home-admin-pill">
              {t("profile.status.admin")}
            </span>
          )}
        </div>
        {!cityKey && meQ.data && <p className="home-hero-sub">{t("city.pick")}</p>}
        <div className="home-hero-meta">
          {hasSkillBadge(meQ.data) ? (
            <SkillBadge
              level={effectiveSkillLevel(meQ.data)}
              wheelchair={!!meQ.data?.showWheelchairBadge}
              size="sm"
            />
          ) : !hasOnboardedLocally() ? (
            <button
              type="button"
              className="home-hero-skillPick"
              onClick={goWelcome}
              data-analytics-label="home-skill-pick"
            >
              {t("home.pickYourLevel")}
            </button>
          ) : null}
          <span className="home-hero-stats">
            <strong>{openGames.length}</strong> {t(`home.stat.open.${openForm}`)}
            <span className="home-hero-dot">·</span>
            <strong>{freeSpots}</strong> {t(`home.stat.free.${freeForm}`)}
          </span>
        </div>
      </header>

      <button type="button" className="btn btn-block home-create" onClick={goCreate}>
        <Icon name="plus-sign" size={18} />
        {t("home.createGame")}
      </button>

      {webApp && !alertsOn && (
        <button
          type="button"
          className="home-onboardBanner"
          onClick={() => {
            webApp.HapticFeedback?.impactOccurred?.("light");
            void requestBotAlerts(cityQ.data?.botUsername).then((ok) => {
              if (ok) setAlertsOn(true);
            });
          }}
        >
          <div className="home-onboardBanner-icon">
            <Icon name="bell-dot" size={18} />
          </div>
          <div className="home-onboardBanner-text">
            <div className="home-onboardBanner-title">{t("home.botAlerts")}</div>
            <div className="home-onboardBanner-sub">{t("home.botAlertsSub")}</div>
          </div>
          <Icon name="arrow-right-01" size={16} />
        </button>
      )}

      {needsOnboarding && (
        <button type="button" className="home-onboardBanner" onClick={goWelcome}>
          <div className="home-onboardBanner-icon">
            <Icon name="award-01" size={18} />
          </div>
          <div className="home-onboardBanner-text">
            <div className="home-onboardBanner-title">{t("home.pickYourLevel")}</div>
            <div className="home-onboardBanner-sub">{t("home.pickYourLevelSub")}</div>
          </div>
          <Icon name="arrow-right-01" size={16} />
        </button>
      )}

      {rateGames.length > 0 && (
        <section className="section home-rateSection">
          <div className="section-header">
            <h2 className="section-title">{t("home.ratePlayers")}</h2>
          </div>
          {rateGames.map((g) => (
            <button
              key={g.id}
              type="button"
              className="home-rateCard"
              onClick={() => navigate(`/games/${g.id}`)}
              data-analytics-label="home-rate-game"
            >
              <div className="home-rateCard-body">
                <div className="home-rateCard-title">{g.venueName}</div>
                <div className="home-rateCard-sub">{t("home.ratePlayersSub")}</div>
              </div>
              <Icon name="arrow-right-01" size={16} />
            </button>
          ))}
        </section>
      )}

      <div className="home-week" role="group" aria-label={t("home.week")}>
        {week.map((d) => {
          const active = pickedDay === d.key;
          return (
            <button
              key={d.key}
              type="button"
              className={`home-weekDay${active ? " isActive" : ""}${d.isToday ? " isToday" : ""}`}
              aria-pressed={active}
              onClick={() => setPickedDay(active ? null : d.key)}
              data-analytics-label="home-week-day"
            >
              <span className="home-weekDay-name">{d.weekday}</span>
              <span className="home-weekDay-num">{d.day}</span>
              <span className={`home-weekDay-dot${d.hasGames ? " isOn" : ""}`} />
            </button>
          );
        })}
      </div>

      <section className="section">
        <div className="section-header">
          <h2 className="section-title">{t("home.nextGames")}</h2>
          <Link to="/games" className="section-action" data-analytics-label="home-see-all">
            {t("home.seeAll")}
          </Link>
        </div>

        {gamesQ.isLoading &&
          [0, 1, 2].map((i) => (
            <div key={i} className="gameCard" style={{ height: 96 }}>
              <div className="skeleton" style={{ width: 56, height: 24 }} />
              <div style={{ flex: 1 }}>
                <div className="skeleton" style={{ width: "60%", height: 16, marginBottom: 12 }} />
                <div className="skeleton" style={{ width: "80%", height: 8 }} />
              </div>
            </div>
          ))}

        {gamesQ.isError && (
          <div className="error">
            <Icon name="bell-dot" size={16} />
            <span>{(gamesQ.error as Error).message}</span>
          </div>
        )}

        {!gamesQ.isLoading && listed.length === 0 && (
          <div className="empty-state">
            <div className="empty-state-title">
              {pickedDay ? t("home.noGamesDay") : t("home.noGames")}
            </div>
            <div className="empty-state-text">{t("home.emptyCta")}</div>
          </div>
        )}

        {listed.map((g) => (
          <GameCard key={g.id} game={g} />
        ))}
      </section>
    </div>
  );
}
