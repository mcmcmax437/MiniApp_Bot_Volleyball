-- CreateTable
CREATE TABLE `ChatBoard` (
    `chatId` BIGINT NOT NULL,
    `chatType` VARCHAR(16) NOT NULL,
    `city` VARCHAR(191) NOT NULL,
    `lang` VARCHAR(8) NOT NULL DEFAULT 'uk',
    `messageId` INTEGER NULL,
    `widgetMessageId` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ChatBoard_city_idx`(`city`),
    PRIMARY KEY (`chatId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

