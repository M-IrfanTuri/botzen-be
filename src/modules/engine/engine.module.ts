import { Module } from '@nestjs/common';
import { EngineService } from './engine.service';
import { AiModule } from '../ai/ai.module';
import { AiKeysModule } from '../ai-keys/ai-keys.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';

@Module({
  imports: [AiModule, AiKeysModule, WorkspacesModule],
  providers: [EngineService],
  exports: [EngineService],
})
export class EngineModule {}

