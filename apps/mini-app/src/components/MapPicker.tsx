import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Icon } from '../Icon';
import { useI18n } from '../i18n';
import { useTelegram } from '../tg';
import { findPlace, placeAt } from '../geo';
import type { CityKey } from '../lib/cities';
import './MapPicker.css';

export type Pin = { lat: number; lng: number };
export type PickedPlace = Pin & { address: string; name: string | null };

const CENTERS: Record<CityKey, [number, number]> = {
  waw: [52.2297, 21.0122],
  poz: [52.4064, 16.9252],
};

interface Props {
  city: CityKey | null;
  pin: Pin | null;
  /** Known address: the map starts there when there is no pin yet. */
  address: string;
  onPick: (place: PickedPlace) => void;
  onClose: () => void;
}

/**
 * Full-screen map with a fixed pin in the middle: move the map under it,
 * tap a spot, or search. Loaded lazily, Leaflet is only needed here.
 */
export default function MapPicker({ city, pin, address, onPick, onClose }: Props) {
  const { t } = useI18n();
  const { webApp } = useTelegram();
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const [query, setQuery] = useState(pin ? '' : address);
  // The default city center is not a choice: ask to move the map first.
  const [chosen, setChosen] = useState(!!pin);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<'notFound' | 'noAddress' | null>(null);
  const center = CENTERS[city ?? 'waw'];

  const search = async (text: string) => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setNote(null);
    const hit = await findPlace(text, { lat: center[0], lng: center[1] });
    setBusy(false);
    if (!mapRef.current) return;
    if (!hit) {
      setNote('notFound');
      return;
    }
    mapRef.current.setView([hit.lat, hit.lng], 17, { animate: false });
    setChosen(true);
  };

  useEffect(() => {
    if (!boxRef.current) return;
    const map = L.map(boxRef.current, { zoomControl: false }).setView(
      pin ? [pin.lat, pin.lng] : center,
      pin ? 17 : 12,
    );
    mapRef.current = map;
    map.attributionControl.setPrefix(false);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(map);
    map.on('dragstart', () => setChosen(true));
    map.on('click', (e) => {
      map.panTo(e.latlng);
      setChosen(true);
    });
    // Otherwise dragging the map down closes the Mini App.
    webApp?.disableVerticalSwipes?.();
    if (!pin && address.trim()) void search(address);
    return () => {
      webApp?.enableVerticalSwipes?.();
      mapRef.current = null;
      map.remove();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const confirm = async () => {
    const map = mapRef.current;
    if (!map || busy) return;
    const c = map.getCenter();
    const at = { lat: Number(c.lat.toFixed(6)), lng: Number(c.lng.toFixed(6)) };
    setBusy(true);
    setNote(null);
    const found = await placeAt(at.lat, at.lng);
    if (!mapRef.current) return;
    setBusy(false);
    // The address always comes from the point, so without one there is no pick.
    if (!found?.address) {
      setNote('noAddress');
      return;
    }
    onPick({ ...at, address: found.address, name: found.name });
  };

  return createPortal(
    <div className="mapPicker" role="dialog" aria-modal="true" aria-label={t('map.title')}>
      <div className="mapPicker-top">
        <button type="button" className="mapPicker-close" onClick={onClose} aria-label={t('common.cancel')}>
          <Icon name="cancel-01" size={18} />
        </button>
        <input
          className="mapPicker-input"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setNote(null);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            void search(query);
          }}
          enterKeyHint="search"
          placeholder={t('map.search')}
          aria-label={t('map.search')}
        />
        <button
          type="button"
          className="mapPicker-find"
          onClick={() => void search(query)}
          disabled={busy || !query.trim()}
        >
          {t('map.find')}
        </button>
      </div>
      <div className="mapPicker-body">
        <div ref={boxRef} className="mapPicker-map" />
        <svg className="mapPicker-pin" width="36" height="46" viewBox="0 0 36 46" aria-hidden="true">
          <path d="M18 45C18 45 34 28.5 34 17A16 16 0 0 0 2 17C2 28.5 18 45 18 45Z" fill="#c8502a" stroke="#fff" strokeWidth="2" />
          <circle cx="18" cy="17" r="6" fill="#fff" />
        </svg>
        {note && <div className="mapPicker-note" role="status">{t(`map.${note}`)}</div>}
      </div>
      <div className="mapPicker-bottom">
        <button type="button" className="btn" onClick={() => void confirm()} disabled={!chosen || busy}>
          {t(chosen ? 'map.confirm' : 'map.move')}
        </button>
      </div>
    </div>,
    document.body,
  );
}
