import { lazy, Suspense, useState } from 'react';
import { Icon } from '../Icon';
import { useI18n } from '../i18n';
import type { CityKey } from '../lib/cities';
import type { PickedPlace, Pin } from './MapPicker';
import './MapPicker.css';

const MapPicker = lazy(() => import('./MapPicker'));

interface Props {
  id: string;
  city: CityKey | null;
  address: string;
  pin: Pin | null;
  onAddress: (address: string) => void;
  onPick: (place: PickedPlace) => void;
}

/** Address of a game: a point on the map plus its text, which stays editable. */
export function PlaceField({ id, city, address, pin, onAddress, onPick }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        <Icon name="map-pin" size={12} className="icon-inline" />
        {t('create.field.venueAddress')}
      </label>
      <button
        type="button"
        className={`placeField-pick${pin ? ' isSet' : ''}`}
        onClick={() => setOpen(true)}
        data-analytics-label="place-open-map"
      >
        <Icon name={pin ? 'checkmark-circle-01' : 'maps'} size={16} />
        {t(pin ? 'map.change' : 'map.pick')}
      </button>
      <input
        id={id}
        value={address}
        maxLength={180}
        onChange={(e) => onAddress(e.target.value)}
        placeholder={t('create.field.venueAddressPlaceholder')}
      />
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
