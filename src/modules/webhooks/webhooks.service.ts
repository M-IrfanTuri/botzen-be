import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import * as crypto from 'crypto';

@Injectable()
export class WebhooksService {
  constructor(private prisma: PrismaService) {}

  async getEndpointConfig(botId: string) {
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
  }

  async regenerateSecret(botId: string) {
    const newSecret = `whsec_${crypto.randomBytes(16).toString('hex')}`;
    const endpoint = await this.prisma.webhookEndpoint.upsert({
      where: { botId },
      update: { secretToken: newSecret },
      create: { botId, secretToken: newSecret },
    });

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
    const endpoint = await this.prisma.webhookEndpoint.findUnique({
      where: { botId },
    });

    if (!endpoint || !endpoint.isEnabled) {
      return { success: false, message: 'Webhook endpoint is disabled or does not exist.' };
    }

    // Optional HMAC signature verification if signature header is passed
    if (signatureHeader && endpoint.secretToken) {
      const payloadString = typeof payload === 'string' ? payload : JSON.stringify(payload);
      const expectedSignature = crypto
        .createHmac('sha256', endpoint.secretToken)
        .update(payloadString)
        .digest('hex');

      const cleanHeader = signatureHeader.replace(/^sha256=/, '');
      const isMatch =
        cleanHeader.length === expectedSignature.length &&
        crypto.timingSafeEqual(Buffer.from(cleanHeader), Buffer.from(expectedSignature));

      if (!isMatch) {
        throw new UnauthorizedException('Invalid webhook signature verification');
      }
    }

    const eventType = payload?.event || payload?.type || 'webhook.received';
    const status = '200 OK';

    await this.prisma.webhookEventLog.create({
      data: {
        endpointId: endpoint.id,
        eventType,
        sourceIp: ip || '127.0.0.1',
        status,
        payload,
      },
    });

    return {
      success: true,
      receivedAt: new Date().toISOString(),
      eventType,
    };
  }

  async getLogs(botId: string) {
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
  }
}
