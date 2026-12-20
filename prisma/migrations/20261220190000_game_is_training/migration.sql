-- Training sessions with a coach (the host).
ALTER TABLE `Game` ADD COLUMN `isTraining` BOOLEAN NOT NULL DEFAULT false;
