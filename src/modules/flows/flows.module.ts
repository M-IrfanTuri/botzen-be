import { Module } from '@nestjs/common';
import { FlowsController } from './flows.controller';
import { FlowsService } from './flows.service';
import { AiModule } from '../ai/ai.module';
import { AiKeysModule } from '../ai-keys/ai-keys.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';

@Module({
  imports: [AiModule, AiKeysModule, WorkspacesModule],
  controllers: [FlowsController],
  providers: [FlowsService],
  exports: [FlowsService],
})
export class FlowsModule {}
