import { Module } from '@nestjs/common';
import { WebhooksController } from './webhooks.controller';
import { WebhooksService } from './webhooks.service';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { EngineModule } from '../engine/engine.module';

@Module({
  imports: [WorkspacesModule, EngineModule],
  controllers: [WebhooksController],
  providers: [WebhooksService],
  exports: [WebhooksService],
})
export class WebhooksModule {}

