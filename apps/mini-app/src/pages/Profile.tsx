import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "react-query";
import {
  useApi,
  ApiUser,
  Language,
  SUPPORTED_LANGUAGES,
} from "../api";
import { useTelegram } from "../tg";
import { Icon, IconName } from "../Icon";
import { Photo } from "../Photo";
import { SkillBadge } from "../SkillBadge";
import { AdminCrownBadge } from "../AdminCrownBadge";
import { useI18n, LANG_LABELS, LANG_FLAGS } from "../i18n";
import { CitySwitch } from "../components/CitySwitch";
import { ThemeSwitch } from "../components/ThemeSwitch";
import { cityKeyOf } from "../lib/cities";
import { effectiveSkillLevel, hasSkillBadge } from "../lib/skill";
import "./Profile.css";

function scrollIntoViewSafe(el: HTMLElement) {
  setTimeout(() => {
    el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, 280);
}

const REMINDER_PRESETS: {
  label: string;
  description: string;
  icon: IconName;
  offsets: number[];
}[] = [
  { label: "1h only", description: "Last-minute heads-up", icon: "clock-01", offsets: [60] },
  { label: "2h + 30m", description: "Just before the game", icon: "clock-01", offsets: [120, 30] },
  { label: "24h + 2h + 30m", description: "All the reminders", icon: "bell-dot", offsets: [1440, 120, 30] },
  { label: "Off", description: "Don't notify me", icon: "cancel-01", offsets: [] },
];

function formatOffsetsSummary(offsets: number[]): string {
  if (offsets.length === 0) return "Off";
  const sorted = [...offsets].sort((a, b) => b - a);
  return sorted
    .map((m) => {
      if (m >= 60 && m % 60 === 0) {
        const h = m / 60;
        return `${h}h`;
      }
      return `${m}m`;
    })
    .join(" + ");
}

export function ProfilePage() {
  const api = useApi();
  const qc = useQueryClient();
  const { t, lang, setLang } = useI18n();
  const meQ = useQuery<ApiUser | null>(["me"], () => api.me(), {
    refetchOnMount: "always",
    staleTime: 0,
  });
  const { photoUrl: tgPhotoUrl } = useTelegram();

  const [age, setAge] = useState<number | "">("");
  // Reminders default to "1h only" (matches the first preset). The section is
  // also collapsed by default — the user only sees a small chip with the
  // current summary, and taps to expand the picker if they want to change.
  const [offsets, setOffsets] = useState<number[]>([60]);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [language, setLanguageState] = useState<Language>(lang);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!meQ.data) return;
    setAge(meQ.data.age ?? "");
    setOffsets(meQ.data.reminderOffsets ?? []);
    if (meQ.data.language && SUPPORTED_LANGUAGES.includes(meQ.data.language)) {
      setLanguageState(meQ.data.language);
    }
  }, [meQ.data]);

  const activityRange = useMemo(() => {
    const from = new Date();
    from.setFullYear(from.getFullYear() - 2);
    const to = new Date();
    to.setFullYear(to.getFullYear() + 1);
    return { from: from.toISOString(), to: to.toISOString() };
  }, []);

  const hostedQ = useQuery(
    ["games", "hosted", meQ.data?.id],
    () =>
      api.listGames({
        hostId: meQ.data!.id,
        from: activityRange.from,
        to: activityRange.to,
        includeClosed: true,
      }),
    { enabled: !!meQ.data?.id },
  );
  const blacklistQ = useQuery(["blacklist"], () => api.listBlacklist(), {
    enabled: !!meQ.data?.id,
  });

  const save = useMutation(
    () =>
      api.updateMe({
        age: age === "" ? undefined : Number(age),
        reminderOffsets: offsets,
        language,
      }),
    {
      onSuccess: (updated) => {
        qc.setQueryData(["me"], updated);
        qc.invalidateQueries(["me"]);
        setEditing(false);
      },
    },
  );

  const cityKey = cityKeyOf(meQ.data?.city);

  if (meQ.isLoading) {
    return (
      <div className="profilePage">
        <div className="skeleton" style={{ width: "60%", height: 24, marginBottom: 24 }} />
        <div className="skeleton" style={{ width: "100%", height: 80, marginBottom: 16, borderRadius: 16 }} />
        <div className="skeleton" style={{ width: "100%", height: 200, borderRadius: 16 }} />
      </div>
    );
  }
  if (!meQ.data) {
    return (
      <div className="empty-state">
        <div className="empty-state-icon">
          <Icon name="user-account" size={24} />
        </div>
        <div className="empty-state-title">{t('empty.notSignedIn')}</div>
        <div className="empty-state-text">{t('empty.notSignedInText')}</div>
      </div>
    );
  }

  const canSave = !save.isLoading;
  const fullName =
    `${meQ.data.firstName}${meQ.data.lastName ? " " + meQ.data.lastName : ""}`;
  const isAdmin = meQ.data.isSuperAdmin;

  return (
    <div className="profilePage">
      <header className="card profileHead">
        <div className="profileHead-top">
          <Photo
            src={meQ.data.photoUrl ?? tgPhotoUrl}
            name={fullName}
            size={64}
            topLeftBadge={
              isAdmin ? <AdminCrownBadge title={t('profile.status.admin')} /> : null
            }
          />
          <div className="profileHead-info">
            <h1 className="profileHead-name">{fullName}</h1>
            <div className="profileHead-meta">
              {meQ.data.username && <span>@{meQ.data.username}</span>}
              {isAdmin && <span className="profileHead-role">{t('profile.status.admin')}</span>}
            </div>
            {hasSkillBadge(meQ.data) && (
              <div className="profileHead-skill" aria-label={t('profile.skill')}>
                <SkillBadge
                  level={effectiveSkillLevel(meQ.data)}
                  wheelchair={!!meQ.data.showWheelchairBadge}
                  size="md"
                  withLabel={!meQ.data.showWheelchairBadge}
                />
              </div>
            )}
          </div>
        </div>
        <div className="profileHead-stats">
          <div>
            <strong>{hostedQ.data?.length ?? '—'}</strong>
            <span>{t('profile.gamesHosted')}</span>
          </div>
          <div>
            <strong>{blacklistQ.data?.length ?? '—'}</strong>
            <span>{t('profile.blacklist')}</span>
          </div>
        </div>
      </header>

      <nav className="profileGroup" aria-label={t('nav.profile')}>
        <Link to="/calendar" className="profileRow" data-analytics-label="profile-calendar">
          <span className="profileRow-icon"><Icon name="calendar-02" size={18} /></span>
          <span className="profileRow-label">{t('calendar.title')}</span>
          <Icon name="arrow-right-01" size={16} className="profileRow-chevron" />
        </Link>
        <Link to="/invitations" className="profileRow" data-analytics-label="profile-invitations">
          <span className="profileRow-icon"><Icon name="mail-01" size={18} /></span>
          <span className="profileRow-label">{t('profile.invitations')}</span>
          <Icon name="arrow-right-01" size={16} className="profileRow-chevron" />
        </Link>
        <Link to="/blacklist" className="profileRow" data-analytics-label="profile-blacklist">
          <span className="profileRow-icon"><Icon name="user-remove-01" size={18} /></span>
          <span className="profileRow-label">{t('profile.blacklist')}</span>
          {!!blacklistQ.data?.length && (
            <span className="profileRow-value">{blacklistQ.data.length}</span>
          )}
          <Icon name="arrow-right-01" size={16} className="profileRow-chevron" />
        </Link>
      </nav>

      <div className="profileSectionHead">
        <h2>{t('profile.settings')}</h2>
        <button
          type="button"
          className="profileSectionHead-action"
          onClick={() => setEditing((v) => !v)}
          data-analytics-label="profile-toggle-edit"
        >
          {editing ? t('profile.doneEditing') : t('profile.edit')}
        </button>
      </div>

      <div className="card profileSettings">
        <div className="profileSetting">
          <span className="field-label">{t('profile.city')}</span>
          <CitySwitch />
        </div>
        <div className="profileSetting">
          <span className="field-label">{t('theme.label')}</span>
          <ThemeSwitch />
        </div>
        {!editing && (
          <div className="profileSummary">
            <div className="profileSummary-row">
              <span>{t('profile.language')}</span>
              <strong>{LANG_LABELS[language]}</strong>
            </div>
            <div className="profileSummary-row">
              <span>{t('profile.reminders')}</span>
              <strong>{formatOffsetsSummary(offsets)}</strong>
            </div>
            <div className="profileSummary-row">
              <span>{t('profile.age')}</span>
              <strong>{age === '' ? '—' : age}</strong>
            </div>
          </div>
        )}
      </div>

      {editing && (
      <>
      {/* === Section: About you (edit mode) === */}
      <section className="formSection">
        <h2 className="formSection-title">
          <span className="formSection-num"><Icon name="user-account" size={12} /></span>
          {t('profile.about')}
        </h2>

        <div className="card profileCard">
          <div className="field">
            <label className="field-label" htmlFor="age">
              <Icon name="calendar-01" size={12} className="icon-inline" />
              {t('profile.age')}
            </label>
            <input
              id="age"
              type="number"
              min={5}
              max={120}
              value={age}
              onChange={(e) => setAge(e.target.value === "" ? "" : Number(e.target.value))}
              onFocus={(e) => scrollIntoViewSafe(e.currentTarget)}
              placeholder={t('common.optional')}
            />
          </div>


        </div>
      </section>

      {/* === Section: Language === */}
      <section className="formSection">
        <h2 className="formSection-title">
          <span className="formSection-num"><Icon name="globe" size={12} /></span>
          {t('profile.language')}
        </h2>
        <div className="langGrid">
          {SUPPORTED_LANGUAGES.map((l) => (
            <button
              type="button"
              key={l}
              className={`langOption ${language === l ? "langOption-active" : ""}`}
              onClick={() => {
                setLanguageState(l);
                setLang(l); // optimistic local switch
              }}
              aria-pressed={language === l}
            >
              <span className="langOption-flag">{LANG_FLAGS[l]}</span>
              <span className="langOption-label">{LANG_LABELS[l]}</span>
            </button>
          ))}
        </div>
      </section>

      {/* === Section: Reminders (collapsible) === */}
      <section className={`formSection ${remindersOpen ? 'isOpen' : 'formSection-collapsible'}`}>
        <h2 className="formSection-title">
          <span className="formSection-num"><Icon name="bell-dot" size={12} /></span>
          {t('profile.reminders')}
          <button
            type="button"
            className="formSection-toggle"
            onClick={() => setRemindersOpen((v) => !v)}
            aria-expanded={remindersOpen}
            aria-label="Toggle reminders"
            style={{ marginLeft: 'auto' }}
          >
            <Icon name={remindersOpen ? 'minus-sign' : 'plus-sign'} size={12} />
            {remindersOpen ? 'Hide' : 'Change'}
          </button>
        </h2>

        {!remindersOpen && (
          <button
            type="button"
            className="reminderSummary"
            onClick={() => setRemindersOpen(true)}
            aria-label="Open reminders"
          >
            <span className="reminderSummary-icon">
              <Icon name="clock-01" size={12} />
            </span>
            <span>{formatOffsetsSummary(offsets)}</span>
          </button>
        )}

        {remindersOpen && (
          <div className="reminderList">
            {REMINDER_PRESETS.map((p) => {
              const isActive = JSON.stringify(offsets) === JSON.stringify(p.offsets);
              return (
                <button
                  type="button"
                  key={p.label}
                  className={`reminderOption ${isActive ? "reminderOption-active" : ""}`}
                  onClick={() => setOffsets(p.offsets)}
                  aria-pressed={isActive}
                >
                  <div className="reminderOption-icon">
                    <Icon name={p.icon} size={18} />
                  </div>
                  <div className="reminderOption-text">
                    <div className="reminderOption-label">{p.label}</div>
                    <div className="reminderOption-desc">{p.description}</div>
                  </div>
                  <div className="reminderOption-radio">
                    <span className="radio-dot" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {save.isError && (
        <div className="error">
          <Icon name="bell-dot" size={16} />
          <span>{(save.error as Error).message}</span>
        </div>
      )}
      {save.isSuccess && (
        <div className="success-banner">
          <Icon name="checkmark-square-01" size={16} />
          <span>{t('profile.saved')}</span>
        </div>
      )}

      <button
        type="button"
        className="btn"
        disabled={!canSave}
        onClick={() => save.mutate()}
      >
        <Icon name="checkmark-square-01" size={18} />
        {save.isLoading ? t('common.loading') : t('profile.save')}
      </button>
      </>
      )}

      <button
        type="button"
        className="profileLogout"
        onClick={async () => {
          if (!window.confirm(t('profile.signOutConfirm'))) return;
          try {
            await fetch("/api/v1/auth/logout", { method: "POST", credentials: "include" });
          } catch {}
          try {
            localStorage.removeItem("volley:lang:v1");
            sessionStorage.removeItem("volley:analytics:queue:v1");
          } catch {}
          // Clear react-query cache so a fresh login doesn't see stale data
          qc.clear();
          // Tell Telegram WebApp we're done — this closes the mini-app.
          try {
            const tg = (window as any).Telegram?.WebApp;
            if (tg?.close) tg.close();
          } catch {}
          // Fallback reload if WebApp.close isn't available
          setTimeout(() => window.location.reload(), 250);
        }}
      >
        {t('profile.signOut')}
      </button>
    </div>
  );
}
