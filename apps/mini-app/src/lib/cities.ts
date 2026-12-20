/**
 * Cities the app serves. The player picks one explicitly (no geolocation):
 * Home, Games, Calendar and Create Game are scoped to it.
 *
 * `value` is what we PATCH to /me. The server canonicalizes aliases
 * (Warszawa → Warsaw, Познань → Poznań), so matching on read goes through
 * `cityKeyOf`, never string equality.
 */
export type CityKey = 'waw' | 'poz';

export interface SupportedCity {
  key: CityKey;
  value: string;
  aliases: string[];
}

export const SUPPORTED_CITIES: SupportedCity[] = [
  { key: 'waw', value: 'Warszawa', aliases: ['warszawa', 'warsaw', 'варшава'] },
  { key: 'poz', value: 'Poznań', aliases: ['poznan', 'познань'] },
];

function fold(s: string): string {
  return s.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

export function cityKeyOf(city: string | null | undefined): CityKey | null {
  if (!city) return null;
  const f = fold(city);
  return SUPPORTED_CITIES.find((c) => c.aliases.some((a) => fold(a) === f))?.key ?? null;
}

export function cityValue(key: CityKey): string {
  return SUPPORTED_CITIES.find((c) => c.key === key)!.value;
}

/**
 * City string to filter game lists by, or undefined when the player has not
 * picked a supported city yet (then every city's games are listed).
 */
export function cityFilterFor(meCity: string | null | undefined): string | undefined {
  const key = cityKeyOf(meCity);
  return key ? cityValue(key) : undefined;
}
