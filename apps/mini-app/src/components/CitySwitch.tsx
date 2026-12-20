import { useMutation, useQuery, useQueryClient } from 'react-query';
import { useApi } from '../api';
import { useI18n } from '../i18n';
import { useTelegram } from '../tg';
import { SUPPORTED_CITIES, cityKeyOf, cityValue, type CityKey } from '../lib/cities';
import './CitySwitch.css';

/**
 * Two-option switch (Warsaw / Poznań). Saves to the profile right away and
 * refetches every list that is scoped by city.
 */
export function CitySwitch({ className }: { className?: string }) {
  const api = useApi();
  const qc = useQueryClient();
  const { t } = useI18n();
  const { webApp } = useTelegram();
  const meQ = useQuery(['me'], () => api.me(), { retry: false });
  const current = cityKeyOf(meQ.data?.city);

  const save = useMutation((key: CityKey) => api.updateMe({ city: cityValue(key) }), {
    onMutate: (key) => {
      if (meQ.data) qc.setQueryData(['me'], { ...meQ.data, city: cityValue(key) });
    },
    onSettled: () => {
      qc.invalidateQueries(['me']);
      qc.invalidateQueries(['games']);
      qc.invalidateQueries(['venues']);
    },
  });

  return (
    <div
      className={`citySwitch${className ? ` ${className}` : ''}`}
      role="radiogroup"
      aria-label={t('city.label')}
    >
      {SUPPORTED_CITIES.map((c) => {
        const active = current === c.key;
        return (
          <button
            key={c.key}
            type="button"
            role="radio"
            aria-checked={active}
            className={`citySwitch-option${active ? ' isActive' : ''}`}
            disabled={!meQ.data || save.isLoading}
            onClick={() => {
              if (active) return;
              webApp?.HapticFeedback?.selectionChanged?.();
              save.mutate(c.key);
            }}
            data-analytics-label={`city-${c.key}`}
          >
            {t(`city.${c.key}`)}
          </button>
        );
      })}
    </div>
  );
}
