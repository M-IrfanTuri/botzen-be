import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { HealthModule } from './modules/health/health.module';
import { AuthModule } from './modules/auth/auth.module';
import { WorkspacesModule } from './modules/workspaces/workspaces.module';
import { BotsModule } from './modules/bots/bots.module';
import { FlowsModule } from './modules/flows/flows.module';
import { EngineModule } from './modules/engine/engine.module';
import { EmulatorModule } from './modules/emulator/emulator.module';
import { AiModule } from './modules/ai/ai.module';
import { AiKeysModule } from './modules/ai-keys/ai-keys.module';
import { TablesModule } from './modules/tables/tables.module';
import { WebhooksModule } from './modules/webhooks/webhooks.module';
import { WebchatModule } from './modules/webchat/webchat.module';
import { CryptoService } from './common/crypto/crypto.service';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    PrismaModule,
    HealthModule,
    AuthModule,
    WorkspacesModule,
    BotsModule,
    FlowsModule,
    AiModule,
    AiKeysModule,
    EngineModule,
    EmulatorModule,
    TablesModule,
    WebhooksModule,
    WebchatModule,
  ],
  providers: [
    CryptoService,
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],
  exports: [CryptoService],
})
export class AppModule {}
