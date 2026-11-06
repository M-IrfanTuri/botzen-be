import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class WorkspacesService {
  private readonly logger = new Logger(WorkspacesService.name);

  constructor(private prisma: PrismaService) {}

  async findAll(userId?: string) {
    const where = userId
      ? { members: { some: { userId } } }
      : {};

    const workspaces = await this.prisma.workspace.findMany({
      where,
      include: {
        _count: { select: { bots: true, members: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return workspaces.map((w) => ({
      id: w.id,
      name: w.name,
      slug: w.slug,
      plan: w.plan,
      billingCycle: w.billingCycle,
      botsCount: w._count.bots,
      membersCount: w._count.members,
    }));
  }

  async create(name: string, userId?: string) {
    const slug =
      name.toLowerCase().replace(/[^a-z0-9]/g, '-') + '-' + Math.floor(Math.random() * 1000);

    return this.prisma.$transaction(async (tx) => {
      const workspace = await tx.workspace.create({
        data: {
          name,
          slug,
          plan: 'Pro Growth',
          usage: {
            create: {
              monthlyActiveUsers: 0,
              aiTokensUsed: 0,
              activeBotsCount: 0,
            },
          },
        },
      });

      if (userId) {
        await tx.workspaceMember.create({
          data: {
            workspaceId: workspace.id,
            userId,
            role: 'OWNER',
            status: 'Active',
          },
        });
      }

      return workspace;
    });
  }

  async getUsage(workspaceId: string) {
    const usage = await this.prisma.workspaceUsage.findUnique({
      where: { workspaceId },
    });

    if (!usage) {
      throw new NotFoundException(`Workspace usage metrics for ${workspaceId} not found`);
    }

    return {
      monthlyActiveUsers: { current: usage.monthlyActiveUsers, max: usage.maxMonthlyActiveUsers },
      aiTokens: { current: usage.aiTokensUsed, max: usage.maxAiTokens },
      activeBots: { current: usage.activeBotsCount, max: usage.maxBots },
      knowledgeStorageMb: {
        current: Number(usage.knowledgeStorageBytes / BigInt(1024 * 1024)),
        max: Number(usage.maxKnowledgeStorageBytes / BigInt(1024 * 1024)),
      },
      webhookCalls: { current: usage.webhookCallsCount, max: usage.maxWebhookCalls },
    };
  }

  async upgradePlan(workspaceId: string, plan: string, cycle?: string) {
    return this.prisma.workspace.update({
      where: { id: workspaceId },
      data: {
        plan,
        billingCycle: cycle || 'monthly',
      },
    });
  }
}
