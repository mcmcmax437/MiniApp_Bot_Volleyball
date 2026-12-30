import type { ReactNode } from 'react';
import { useTelegram } from '../tg';
import { googleMapsUrl } from '../lib/maps';

interface Props {
  venue: Parameters<typeof googleMapsUrl>[0];
  className?: string;
  children: ReactNode;
}

/** Opens the venue in Google Maps, outside the Mini App. */
export function MapsLink({ venue, className, children }: Props) {
  const { webApp } = useTelegram();
  const url = googleMapsUrl(venue);
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className={className}
      onClick={(e) => {
        e.stopPropagation();
        if (!webApp?.openLink) return;
        e.preventDefault();
        webApp.openLink(url);
      }}
      data-analytics-label="open-google-maps"
    >
      {children}
    </a>
  );
}
