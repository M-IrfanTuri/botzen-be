import { Module } from '@nestjs/common';
import { EmulatorGateway } from './emulator.gateway';
import { EngineModule } from '../engine/engine.module';

@Module({
  imports: [EngineModule],
  providers: [EmulatorGateway],
})
export class EmulatorModule {}

