import {
  Injectable,
  Logger,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

interface StoredWebhookEndpoint {
  id: string;
  botId: string;
  secretToken: string;
  isEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

interface StoredWebhookLog {
  id: string;
  endpointId: string;
  botId: string;
  eventType: string;
  sourceIp: string;
  status: string;
  payload: any;
  createdAt: string;
}

@Injectable()
export class WebhooksService implements OnModuleInit {
  private readonly logger = new Logger(WebhooksService.name);
  private readonly vaultFilePath = path.join(
    process.cwd(),
    '.data',
    'webhooks-vault.json',
  );
  private endpoints: StoredWebhookEndpoint[] = [];
  private logs: StoredWebhookLog[] = [];

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    this.loadVault();
  }

  private get usePrisma(): boolean {
    return this.prisma.isDatabaseConnected;
  }

  private loadVault() {
    try {
      const dir = path.dirname(this.vaultFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      if (fs.existsSync(this.vaultFilePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.vaultFilePath, 'utf8'));
        this.endpoints = Array.isArray(parsed.endpoints)
          ? parsed.endpoints
          : [];
        this.logs = Array.isArray(parsed.logs) ? parsed.logs : [];
      }
    } catch (err: any) {
      this.logger.warn(`Failed to load webhooks vault: ${err.message}`);
    }
  }

  private persistVault() {
    try {
      const dir = path.dirname(this.vaultFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tempPath = `${this.vaultFilePath}.tmp`;
      fs.writeFileSync(
        tempPath,
        JSON.stringify({ endpoints: this.endpoints, logs: this.logs }, null, 2),
        'utf8',
      );
      fs.renameSync(tempPath, this.vaultFilePath);
    } catch (err: any) {
      this.logger.warn(`Failed to persist webhooks vault: ${err.message}`);
    }
  }

  async getEndpointConfig(botId: string) {
    if (this.usePrisma) {
      try {
        let endpoint = await this.prisma.webhookEndpoint.findUnique({
          where: { botId },
        });

        if (!endpoint) {
          endpoint = await this.prisma.webhookEndpoint.create({
            data: {
              botId,
              secretToken: `whsec_${crypto.randomBytes(16).toString('hex')}`,
            },
          });
        }

        return {
          webhookUrl: `/api/v1/webhooks/inbound/${botId}`,
          secretToken: endpoint.secretToken,
          isEnabled: endpoint.isEnabled,
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    let endpoint = this.endpoints.find((e) => e.botId === botId);
    if (!endpoint) {
      const nowIso = new Date().toISOString();
      endpoint = {
        id: crypto.randomUUID(),
        botId,
        secretToken: `whsec_${crypto.randomBytes(16).toString('hex')}`,
        isEnabled: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      this.endpoints.push(endpoint);
      this.persistVault();
    }

    return {
      webhookUrl: `/api/v1/webhooks/inbound/${botId}`,
      secretToken: endpoint.secretToken,
      isEnabled: endpoint.isEnabled,
    };
  }

  async regenerateSecret(botId: string) {
    const newSecret = `whsec_${crypto.randomBytes(16).toString('hex')}`;

    if (this.usePrisma) {
      try {
        const endpoint = await this.prisma.webhookEndpoint.upsert({
          where: { botId },
          update: { secretToken: newSecret },
          create: { botId, secretToken: newSecret },
        });

        return {
          webhookUrl: `/api/v1/webhooks/inbound/${botId}`,
          secretToken: endpoint.secretToken,
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    let endpoint = this.endpoints.find((e) => e.botId === botId);
    const nowIso = new Date().toISOString();
    if (endpoint) {
      endpoint.secretToken = newSecret;
      endpoint.updatedAt = nowIso;
    } else {
      endpoint = {
        id: crypto.randomUUID(),
        botId,
        secretToken: newSecret,
        isEnabled: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      this.endpoints.push(endpoint);
    }
    this.persistVault();

    return {
      webhookUrl: `/api/v1/webhooks/inbound/${botId}`,
      secretToken: endpoint.secretToken,
    };
  }

  async handleInbound(
    botId: string,
    payload: any,
    ip: string,
    signatureHeader?: string,
  ) {
    const config = await this.getEndpointConfig(botId);
    if (!config || !config.isEnabled) {
      return {
        success: false,
        message: 'Webhook endpoint is disabled or does not exist.',
      };
    }

    if (signatureHeader && config.secretToken) {
      const payloadString =
        typeof payload === 'string' ? payload : JSON.stringify(payload);
      const expectedSignature = crypto
        .createHmac('sha256', config.secretToken)
        .update(payloadString)
        .digest('hex');

      const cleanHeader = signatureHeader.replace(/^sha256=/, '');
      const isMatch =
        cleanHeader.length === expectedSignature.length &&
        crypto.timingSafeEqual(
          Buffer.from(cleanHeader),
          Buffer.from(expectedSignature),
        );

      if (!isMatch) {
        throw new UnauthorizedException('Invalid webhook signature verification');
      }
    }

    const eventType = payload?.event || payload?.type || 'webhook.received';
    const status = '200 OK';

    if (this.usePrisma) {
      try {
        const endpoint = await this.prisma.webhookEndpoint.findUnique({
          where: { botId },
        });
        if (endpoint) {
          await this.prisma.webhookEventLog.create({
            data: {
              endpointId: endpoint.id,
              eventType,
              sourceIp: ip || '127.0.0.1',
              status,
              payload,
            },
          });
        }
        return {
          success: true,
          receivedAt: new Date().toISOString(),
          eventType,
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const endpoint = this.endpoints.find((e) => e.botId === botId);
    this.logs.unshift({
      id: crypto.randomUUID(),
      endpointId: endpoint?.id || botId,
      botId,
      eventType,
      sourceIp: ip || '127.0.0.1',
      status,
      payload,
      createdAt: new Date().toISOString(),
    });
    if (this.logs.length > 200) {
      this.logs = this.logs.slice(0, 200);
    }
    this.persistVault();

    return {
      success: true,
      receivedAt: new Date().toISOString(),
      eventType,
    };
  }

  async getLogs(botId: string) {
    if (this.usePrisma) {
      try {
        const endpoint = await this.prisma.webhookEndpoint.findUnique({
          where: { botId },
          include: {
            logs: { orderBy: { createdAt: 'desc' }, take: 50 },
          },
        });

        if (!endpoint) return [];

        return endpoint.logs.map((log) => ({
          id: log.id,
          eventType: log.eventType,
          timestamp: log.createdAt.toISOString(),
          sourceIp: log.sourceIp,
          status: log.status,
          payload: log.payload,
        }));
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    return this.logs
      .filter((l) => l.botId === botId)
      .slice(0, 50)
      .map((log) => ({
        id: log.id,
        eventType: log.eventType,
        timestamp: log.createdAt,
        sourceIp: log.sourceIp,
        status: log.status,
        payload: log.payload,
      }));
  }
}
