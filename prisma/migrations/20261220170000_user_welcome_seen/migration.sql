-- First-launch level picker is shown once per account, not per device.
-- Existing accounts have already been through onboarding, so mark them seen.

ALTER TABLE `User`
  ADD COLUMN `welcomeSeenAt` DATETIME(3) NULL AFTER `canReserveSeats`;

UPDATE `User` SET `welcomeSeenAt` = CURRENT_TIMESTAMP(3);
