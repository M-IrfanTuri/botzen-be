import { Module } from '@nestjs/common';
import { WebchatController } from './webchat.controller';
import { WebchatService } from './webchat.service';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { EngineModule } from '../engine/engine.module';

@Module({
  imports: [WorkspacesModule, EngineModule],
  controllers: [WebchatController],
  providers: [WebchatService],
  exports: [WebchatService],
})
export class WebchatModule {}

