import { useI18n } from '../i18n';
import { useThemeMode, type ThemeMode } from '../lib/theme';
import './CitySwitch.css';

const MODES: ThemeMode[] = ['auto', 'light', 'dark'];

/** Auto (follows Telegram) / Light / Dark. Saved on this device. */
export function ThemeSwitch() {
  const { t } = useI18n();
  const [mode, setMode] = useThemeMode();
  return (
    <div className="citySwitch citySwitch-3" role="radiogroup" aria-label={t('theme.label')}>
      {MODES.map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={mode === m}
          className={`citySwitch-option${mode === m ? ' isActive' : ''}`}
          onClick={() => setMode(m)}
          data-analytics-label={`theme-${m}`}
        >
          {t(`theme.${m}`)}
        </button>
      ))}
    </div>
  );
}
