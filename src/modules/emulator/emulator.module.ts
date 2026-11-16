import { Module } from '@nestjs/common';
import { EmulatorGateway } from './emulator.gateway';
import { EngineModule } from '../engine/engine.module';
import { AuthModule } from '../auth/auth.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';

@Module({
  imports: [EngineModule, AuthModule, WorkspacesModule],
  providers: [EmulatorGateway],
})
export class EmulatorModule {}

