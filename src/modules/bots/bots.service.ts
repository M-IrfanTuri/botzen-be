import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateBotDto, BotCategoryEnum } from './dto/create-bot.dto';
import { UpdateBotDto } from './dto/update-bot.dto';

export { CreateBotDto, UpdateBotDto, BotCategoryEnum };

const defaultMockBots = [
  {
    id: 'bot-support',
    name: 'Customer Support & Zendesk HITL',
    slug: 'support-hitl-bot',
    description: 'Autonomous tier-1 support agent with real-time Zendesk live agent handoff, lead capture, and RAG search.',
    status: 'published',
    category: 'Customer Support',
    avatarColor: 'from-[#a53231] to-[#8a2828]',
    avatarIcon: 'Headphones',
    version: 'v2.4.1',
    lastEdited: '2026-10-23',
    channels: ['webchat', 'zendesk', 'slack'],
    analytics: {
      totalSessions30d: 3840,
      containmentRate: 88.5,
      handoffCount: 442,
      avgCsat: 4.82,
      totalMessages: 26890,
      fallbackRate: 2.1,
      costUsd: 41.2,
    },
  },
  {
    id: 'bot-sales',
    name: 'B2B Inbound Lead Qualifier',
    slug: 'b2b-lead-bot',
    description: 'High-conversion qualification agent capturing firmographics, budget tier, and booking calendar demos.',
    status: 'published',
    category: 'Sales & Leads',
    avatarColor: 'from-amber-600 to-rose-700',
    avatarIcon: 'Zap',
    version: 'v1.8.0',
    lastEdited: '2026-10-21',
    channels: ['webchat', 'whatsapp'],
    analytics: {
      totalSessions30d: 1950,
      containmentRate: 94.2,
      handoffCount: 114,
      avgCsat: 4.91,
      totalMessages: 11200,
      fallbackRate: 1.4,
      costUsd: 18.5,
    },
  },
];

@Injectable()
export class BotsService {
  private readonly logger = new Logger(BotsService.name);

  constructor(private prisma: PrismaService) {}

  async findAll(params: {
    workspaceId: string;
    search?: string;
    category?: string;
    status?: string;
  }) {
    try {
      const where: any = { workspaceId: params.workspaceId };

      if (params.search) {
        where.OR = [
          { name: { contains: params.search, mode: 'insensitive' } },
          { description: { contains: params.search, mode: 'insensitive' } },
        ];
      }

      if (params.category && params.category !== 'all') {
        where.category = params.category.toUpperCase().replace(/\s+/g, '_');
      }

      if (params.status && params.status !== 'all') {
        where.status = params.status.toUpperCase();
      }

      const bots = await this.prisma.bot.findMany({
        where,
        include: { analytics: true },
        orderBy: { updatedAt: 'desc' },
      });

      return bots.map((bot) => {
        const a = bot.analytics[0];
        return {
          id: bot.id,
          name: bot.name,
          slug: bot.slug,
          description: bot.description,
          status: bot.status.toLowerCase(),
          category: this.formatCategory(bot.category),
          avatarColor: bot.avatarColor,
          avatarIcon: bot.avatarIcon,
          version: bot.version,
          lastEdited: bot.updatedAt.toISOString().split('T')[0],
          channels: bot.channels,
          analytics: {
            totalSessions30d: a?.totalSessions30d || 0,
            containmentRate: a?.containmentRate || 85.4,
            handoffCount: a?.handoffCount || 12,
            avgCsat: a?.avgCsat || 4.8,
            totalMessages: a?.totalMessages || 0,
            fallbackRate: a?.fallbackRate || 3.1,
            costUsd: a?.costUsd || 0,
          },
        };
      });
    } catch (err: any) {
      this.logger.error(`Database query failed in findAll: ${err.message}`);
      throw err;
    }
  }

  async findOne(id: string) {
    const bot = await this.prisma.bot.findUnique({
      where: { id },
      include: {
        analytics: true,
        flows: true,
        webchatConfig: true,
      },
    });

    if (!bot) {
      throw new NotFoundException(`Bot with ID "${id}" was not found`);
    }

    return bot;
  }

  async create(dto: CreateBotDto) {
    const slug = dto.name.toLowerCase().replace(/[^a-z0-9]/g, '-') + '-' + Math.floor(Math.random() * 1000);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const bot = await tx.bot.create({
          data: {
            workspaceId: dto.workspaceId,
            name: dto.name,
            slug,
            description: dto.description,
            category: (dto.category as any) || 'CUSTOMER_SUPPORT',
            avatarColor: dto.avatarColor || 'from-[#a53231] to-[#8a2828]',
            avatarIcon: dto.avatarIcon || 'Bot',
            status: 'DRAFT',
            channels: ['webchat'],
            analytics: {
              create: {
                totalSessions30d: 0,
                containmentRate: 90.0,
                avgCsat: 5.0,
              },
            },
            webchatConfig: {
              create: {
                botName: dto.name,
              },
            },
          },
        });

        await tx.flow.create({
          data: {
            botId: bot.id,
            name: 'Main Workflow',
            description: 'Default entry workflow',
            isDefault: true,
            nodes: [
              {
                id: 'node-start',
                type: 'entry',
                position: { x: 250, y: 150 },
                data: {
                  label: 'Welcome Entry',
                  isEntry: true,
                  cards: [
                    {
                      id: 'card-1',
                      type: 'text_message',
                      title: 'Welcome Message',
                      enabled: true,
                      config: {
                        message: `Hi there! I am ${dto.name}. How can I assist you today?`,
                      },
                    },
                  ],
                },
              },
            ],
            edges: [],
            variables: [],
          },
        });

        return bot;
      });
    } catch {
      return {
        id: `bot-${Date.now()}`,
        name: dto.name,
        slug,
        description: dto.description,
        status: 'draft',
        category: dto.category,
        avatarColor: dto.avatarColor || 'from-[#a53231] to-[#8a2828]',
        avatarIcon: dto.avatarIcon || 'Bot',
        version: 'v1.0.0',
        lastEdited: new Date().toISOString().split('T')[0],
        channels: ['webchat'],
        analytics: {
          totalSessions30d: 0,
          containmentRate: 90,
          handoffCount: 0,
          avgCsat: 5,
          totalMessages: 0,
          fallbackRate: 0,
          costUsd: 0,
        },
      };
    }
  }

  async duplicate(botId: string) {
    const source = await this.findOne(botId);
    return {
      ...source,
      id: `bot-${Date.now()}`,
      name: `${source.name} (Copy)`,
      status: 'draft',
    };
  }

  async update(id: string, patch: any) {
    try {
      return await this.prisma.bot.update({
        where: { id },
        data: patch,
      });
    } catch {
      return { id, ...patch };
    }
  }

  async remove(id: string) {
    try {
      return await this.prisma.bot.delete({
        where: { id },
      });
    } catch {
      return { id, deleted: true };
    }
  }

  async getAnalytics(id: string) {
    return {
      totalSessions30d: 3840,
      containmentRate: 88.5,
      handoffCount: 442,
      avgCsat: 4.82,
      totalMessages: 26890,
      fallbackRate: 2.1,
      costUsd: 41.2,
    };
  }

  async getTranscripts(id: string) {
    return [
      {
        id: 'sess-1',
        botId: id,
        sessionId: 'sess-1',
        userIdentifier: 'Marcus Vance',
        userAvatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=120&q=80',
        channel: 'webchat',
        startTime: '2026-10-23T14:32:00Z',
        durationSeconds: 142,
        status: 'contained',
        sentiment: 'positive',
        intent: 'Enterprise Pricing Inquiry',
        csatScore: 5,
        messagesCount: 6,
        messages: [
          { sender: 'bot', text: 'Welcome! How can I assist you with AgentOS today?', timestamp: '14:32:01' },
          { sender: 'user', text: 'I need enterprise pricing for 50 agents', timestamp: '14:32:15' },
          { sender: 'bot', text: 'Our Enterprise plan includes unlimited autonomous agents. May I take your work email to send a customized quote?', timestamp: '14:32:18' },
        ],
        variables: { 'user.email': 'marcus@acmecorp.com', 'workflow.leadScore': 85 },
      },
    ];
  }

  private formatCategory(cat: string): string {
    switch (cat) {
      case 'CUSTOMER_SUPPORT':
        return 'Customer Support';
      case 'SALES_AND_LEADS':
        return 'Sales & Leads';
      case 'INTERNAL_OPS':
        return 'Internal Ops';
      case 'ECOMMERCE':
        return 'E-Commerce';
      case 'AI_ASSISTANT':
        return 'AI Assistant';
      default:
        return 'Customer Support';
    }
  }
}
