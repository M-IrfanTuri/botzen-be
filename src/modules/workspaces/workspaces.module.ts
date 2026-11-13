import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { WorkspacesController } from './workspaces.controller';
import { WorkspacesService } from './workspaces.service';
import { WorkspaceBotsRepository } from './workspace-bots.repository';

@Module({
  imports: [AuthModule],
  controllers: [WorkspacesController],
  providers: [WorkspacesService, WorkspaceBotsRepository],
  exports: [WorkspacesService, WorkspaceBotsRepository],
})
export class WorkspacesModule {}
