import { lazy, Suspense, useState } from 'react';
import { Icon } from '../Icon';
import { useI18n } from '../i18n';
import type { CityKey } from '../lib/cities';
import type { PickedPlace, Pin } from './MapPicker';
import './MapPicker.css';

const MapPicker = lazy(() => import('./MapPicker'));

interface Props {
  city: CityKey | null;
  address: string;
  pin: Pin | null;
  onPick: (place: PickedPlace) => void;
}

/**
 * Address of a game. It is read from the point on the map and can't be typed,
 * so the text and the point never disagree.
 */
export function PlaceField({ city, address, pin, onPick }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div className="field">
      <span className="field-label">
        <Icon name="map-pin" size={12} className="icon-inline" />
        {t('create.field.venueAddress')}
      </span>
      {address && !pin && <div className="placeField-old">{address}</div>}
      <button
        type="button"
        className={`placeField-pick${pin ? ' isSet' : ''}`}
        onClick={() => setOpen(true)}
        data-analytics-label="place-open-map"
      >
        <Icon name={pin ? 'map-pin' : 'maps'} size={16} />
        <span className="placeField-text">{pin ? address : t('map.pick')}</span>
        {pin && <span className="placeField-change">{t('map.change')}</span>}
      </button>
      {open && (
        <Suspense fallback={null}>
          <MapPicker
            city={city}
            pin={pin}
            address={address}
            onClose={() => setOpen(false)}
            onPick={(p) => {
              setOpen(false);
              onPick(p);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
