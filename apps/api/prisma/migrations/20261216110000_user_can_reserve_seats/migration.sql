-- Admin can let specific users hold anonymous (“Incognito”) seats in games.

ALTER TABLE `User`
  ADD COLUMN `canReserveSeats` BOOLEAN NOT NULL DEFAULT false AFTER `showWheelchairBadge`;
