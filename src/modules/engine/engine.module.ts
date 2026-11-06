import { Module } from '@nestjs/common';
import { EngineService } from './engine.service';
import { AiModule } from '../ai/ai.module';

@Module({
  imports: [AiModule],
  providers: [EngineService],
  exports: [EngineService],
})
export class EngineModule {}

