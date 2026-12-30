/** Google Maps links for a venue. No API key: https://developers.google.com/maps/documentation/urls */
type Place = { address: string; city?: string | null; lat: number; lng: number; pinned?: boolean };

/** The exact point when the host set one on the map, otherwise a search by address. */
export function googleMapsUrl(v: Place): string {
  const query = v.pinned
    ? `${v.lat},${v.lng}`
    : [v.address, v.city && !v.address.includes(v.city) ? v.city : ''].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
