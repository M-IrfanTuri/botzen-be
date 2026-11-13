import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  public isDatabaseConnected = false;

  async onModuleInit() {
    try {
      await this.$connect();
      this.isDatabaseConnected = true;
      this.logger.log('Successfully connected to PostgreSQL database');
    } catch (error) {
      this.isDatabaseConnected = false;
      this.logger.warn(
        'PostgreSQL connection unavailable during init; persistent local vault fallback is active for Auth.',
      );
    }
  }

  async onModuleDestroy() {
    if (this.isDatabaseConnected) {
      await this.$disconnect();
      this.logger.log('Disconnected from PostgreSQL database');
    }
  }
}

