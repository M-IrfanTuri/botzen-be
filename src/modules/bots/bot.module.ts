import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { AiKeysModule } from '../ai-keys/ai-keys.module';
import { AuthModule } from '../auth/auth.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { BotsController } from './bot.controller';
import { BotsService } from './bots.service';

@Module({
  imports: [AuthModule, WorkspacesModule, AiModule, AiKeysModule],
  controllers: [BotsController],
  providers: [BotsService],
  exports: [BotsService],
})
export class BotsModule {}
