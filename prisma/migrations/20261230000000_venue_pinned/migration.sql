-- True when the host chose the exact point on the map. Older venues carry a
-- placeholder lat/lng (city center), which must not be shown as the place.
ALTER TABLE `Venue` ADD COLUMN `pinned` BOOLEAN NOT NULL DEFAULT false;
