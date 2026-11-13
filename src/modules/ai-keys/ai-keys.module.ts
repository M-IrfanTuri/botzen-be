import { Module } from '@nestjs/common';
import { AiKeysController } from './ai-keys.controller';
import { AiKeysService } from './ai-keys.service';
import { CryptoService } from '../../common/crypto/crypto.service';
import { AiModule } from '../ai/ai.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';

@Module({
  imports: [AiModule, WorkspacesModule],
  controllers: [AiKeysController],
  providers: [AiKeysService, CryptoService],
  exports: [AiKeysService],
})
export class AiKeysModule {}
