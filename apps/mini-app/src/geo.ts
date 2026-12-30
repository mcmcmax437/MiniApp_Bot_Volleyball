/**
 * Place search and point → address via OpenStreetMap Nominatim, for the map
 * picker on Create / Edit game.
 *
 * Nominatim's usage policy (https://operations.osmfoundation.org/policies/nominatim/)
 * asks for a contact, max 1 req/s and no search-as-you-type. So: one request
 * per explicit tap, spaced by the cooldown below.
 */
const NOMINATIM = "https://nominatim.openstreetmap.org";
let lastCall = 0;

type NominatimPlace = {
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  address?: Record<string, string | undefined>;
};

async function call<T>(path: string, params: Record<string, string>): Promise<T | null> {
  const wait = 1000 - (Date.now() - lastCall);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();

  const url = new URL(`${NOMINATIM}/${path}`);
  url.searchParams.set("format", "jsonv2");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  // Required by Nominatim's usage policy so they can contact us about abuse.
  url.searchParams.set("email", "noreply@volleyball.tereshkovych.com.ua");

  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 6000);
  try {
    const res = await fetch(url.toString(), {
      headers: { Accept: "application/json" },
      signal: abort.signal,
    });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Best match for typed text, preferring results near the given point. */
export async function findPlace(
  text: string,
  near: { lat: number; lng: number },
): Promise<{ lat: number; lng: number } | null> {
  const box = [near.lng - 0.4, near.lat + 0.25, near.lng + 0.4, near.lat - 0.25].join(",");
  const base = { q: text.trim(), limit: "1", viewbox: box };
  const hits =
    (await call<NominatimPlace[]>("search", { ...base, bounded: "1" })) ?? [];
  const hit = hits[0] ?? (await call<NominatimPlace[]>("search", base))?.[0];
  const lat = Number(hit?.lat);
  const lng = Number(hit?.lon);
  return hit && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

/** Short address ("Rozbrat 26, 00-429 Warszawa") and place name at a point. */
export async function placeAt(
  lat: number,
  lng: number,
): Promise<{ address: string | null; name: string | null } | null> {
  const p = await call<NominatimPlace>("reverse", {
    lat: String(lat),
    lon: String(lng),
    zoom: "18",
    addressdetails: "1",
  });
  const a = p?.address;
  if (!p || !a) return null;
  const road = a.road ?? a.pedestrian ?? a.footway ?? a.square ?? a.path;
  const street = [road ?? a.suburb, road ? a.house_number : undefined].filter(Boolean).join(" ");
  const town = a.city ?? a.town ?? a.village ?? a.municipality;
  const address = [street, [a.postcode, town].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  // For plain houses and streets Nominatim repeats the address as the name.
  const name = p.name && p.name !== road && p.name !== a.house_number ? p.name : null;
  return { address: (address || p.display_name || "").slice(0, 180) || null, name };
}
