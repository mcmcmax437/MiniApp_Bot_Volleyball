import { Module } from '@nestjs/common';
import { TelegramSender } from './telegram-sender';
import { ChatBoardService } from './chat-board.service';

@Module({
  providers: [TelegramSender, ChatBoardService],
  exports: [TelegramSender, ChatBoardService],
})
export class BotModule {}
