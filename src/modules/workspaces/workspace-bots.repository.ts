import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

export interface PlanQuotaSpec {
  plan: 'Starter' | 'Pro Growth' | 'Enterprise Scale';
  maxMonthlyActiveUsers: number;
  maxAiTokens: number;
  maxBots: number;
  maxKnowledgeStorageMb: number;
  maxKnowledgeStorageBytes: number;
  maxWebhookCalls: number;
}

export const PLAN_QUOTA_SPECS: Record<string, PlanQuotaSpec> = {
  Starter: {
    plan: 'Starter',
    maxMonthlyActiveUsers: 1000,
    maxAiTokens: 500000,
    maxBots: 2,
    maxKnowledgeStorageMb: 50,
    maxKnowledgeStorageBytes: 50 * 1024 * 1024,
    maxWebhookCalls: 5000,
  },
  'Pro Growth': {
    plan: 'Pro Growth',
    maxMonthlyActiveUsers: 25000,
    maxAiTokens: 10000000,
    maxBots: 10,
    maxKnowledgeStorageMb: 500,
    maxKnowledgeStorageBytes: 500 * 1024 * 1024,
    maxWebhookCalls: 100000,
  },
  'Enterprise Scale': {
    plan: 'Enterprise Scale',
    maxMonthlyActiveUsers: 500000,
    maxAiTokens: 100000000,
    maxBots: 999,
    maxKnowledgeStorageMb: 10000,
    maxKnowledgeStorageBytes: 10000 * 1024 * 1024,
    maxWebhookCalls: 2500000,
  },
};

export function getPlanQuotaSpec(planName?: string): PlanQuotaSpec {
  if (planName && PLAN_QUOTA_SPECS[planName]) {
    return PLAN_QUOTA_SPECS[planName];
  }
  return PLAN_QUOTA_SPECS['Pro Growth'];
}

export interface StoredWorkspaceUsage {
  id: string;
  workspaceId: string;
  monthlyActiveUsers: number;
  maxMonthlyActiveUsers: number;
  aiTokensUsed: number;
  maxAiTokens: number;
  activeBotsCount: number;
  maxBots: number;
  knowledgeStorageBytes: number;
  maxKnowledgeStorageBytes: number;
  webhookCallsCount: number;
  maxWebhookCalls: number;
  updatedAt: string;
}

export interface StoredBotAnalytics {
  id: string;
  botId: string;
  totalSessions30d: number;
  containmentRate: number;
  handoffCount: number;
  avgCsat: number;
  totalMessages: number;
  fallbackRate: number;
  costUsd: number;
  updatedAt: string;
}

export interface StoredBotSettings {
  defaultProvider?: string;
  personaTone?: string;
  safetyGuardrails?: string;
  sessionTimeoutMinutes?: number;
}

export interface StoredKnowledgeDoc {
  id: string;
  name: string;
  sourceType: 'file' | 'url' | 'text';
  contentSnippet: string;
  size?: string;
  status: 'indexed' | 'indexing' | 'error';
  updatedAt: string;
}

export interface StoredBotIntegrationConfig {
  isInstalled: boolean;
  isConnected: boolean;
  configValues: Record<string, any>;
  webhookUrl?: string;
  updatedAt: string;
}

export interface StoredBot {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  description: string;
  status: 'PUBLISHED' | 'DRAFT' | 'PAUSED';
  category:
    | 'CUSTOMER_SUPPORT'
    | 'SALES_AND_LEADS'
    | 'INTERNAL_OPS'
    | 'ECOMMERCE'
    | 'AI_ASSISTANT';
  avatarColor: string;
  avatarIcon: string;
  version: string;
  channels: string[];
  isAutonomous: boolean;
  instructions: string | null;
  settings?: StoredBotSettings;
  knowledgeDocs?: StoredKnowledgeDoc[];
  integrationsConfig?: Record<string, StoredBotIntegrationConfig>;
  createdAt: string;
  updatedAt: string;
}

export interface StoredFlowVersion {
  id: string;
  flowId: string;
  versionNumber: number;
  label: string;
  author: string;
  notes?: string;
  nodes: any[];
  edges: any[];
  variables: any[];
  publishedAt: string;
}

export interface StoredFlow {
  id: string;
  botId: string;
  name: string;
  description: string | null;
  isDefault: boolean;
  currentVersion: number;
  nodes: any[];
  duplicateNodes?: any[];
  edges: any[];
  variables: any[];
  viewport: { x: number; y: number; zoom: number } | null;
  createdAt: string;
  updatedAt: string;
  versions: StoredFlowVersion[];
}

interface WorkspaceVaultData {
  usages: StoredWorkspaceUsage[];
  bots: StoredBot[];
  analytics: StoredBotAnalytics[];
  flows: StoredFlow[];
  botExtras?: Record<
    string,
    {
      settings?: StoredBotSettings;
      knowledgeDocs?: StoredKnowledgeDoc[];
      integrationsConfig?: Record<string, StoredBotIntegrationConfig>;
    }
  >;
}

export interface BotTemplateDefinition {
  id: string;
  name: string;
  description: string;
  category: string;
  nodesCount: number;
  channels: string[];
  featured?: boolean;
  avatarColor: string;
  avatarIcon: string;
}

export const BOT_TEMPLATES_CATALOG: BotTemplateDefinition[] = [
  {
    id: 'tpl-support',
    name: '24/7 Customer Support & Zendesk Handoff',
    description:
      'Deflects 80%+ of Tier-1 tickets using RAG Knowledge Bases, collects order IDs, and escalates complex cases to live Zendesk agents with full context.',
    category: 'Customer Support',
    nodesCount: 5,
    channels: ['webchat', 'zendesk', 'whatsapp'],
    featured: true,
    avatarColor: 'from-[#a53231] to-[#8a2828]',
    avatarIcon: 'Headphones',
  },
  {
    id: 'tpl-leadgen',
    name: 'B2B Lead Qualification & Calendar Closer',
    description:
      'Qualifies inbound visitors on budget, authority, and timeline, enriches company firmographics via webhook, and books discovery calls automatically.',
    category: 'Sales & Leads',
    nodesCount: 4,
    channels: ['webchat', 'slack'],
    featured: true,
    avatarColor: 'from-[#2563eb] to-[#1d4ed8]',
    avatarIcon: 'Sparkles',
  },
  {
    id: 'tpl-rag',
    name: 'Enterprise RAG Documentation Assistant',
    description:
      'Pure autonomous knowledge agent grounded strictly on your uploaded PDFs, URLs, and Notion docs with zero-hallucination citation guardrails.',
    category: 'AI Assistant',
    nodesCount: 3,
    channels: ['webchat', 'slack'],
    avatarColor: 'from-[#0d9488] to-[#0f766e]',
    avatarIcon: 'BookOpen',
  },
  {
    id: 'tpl-whatsapp',
    name: 'WhatsApp Order Tracker & Returns Automation',
    description:
      'Authenticates customers via OTP, queries Shopify/ERP order status in real time, and processes instant return labels on WhatsApp.',
    category: 'E-Commerce',
    nodesCount: 3,
    channels: ['whatsapp', 'webchat'],
    avatarColor: 'from-[#16a34a] to-[#15803d]',
    avatarIcon: 'ShoppingBag',
  },
  {
    id: 'tpl-blank',
    name: 'Blank Canvas Agent',
    description:
      'Start from a clean slate with a pre-configured Start Trigger, User Input Capture, and Autonomous LLM Router.',
    category: 'AI Assistant',
    nodesCount: 3,
    channels: ['webchat'],
    avatarColor: 'from-[#4f46e5] to-[#4338ca]',
    avatarIcon: 'Bot',
  },
];

@Injectable()
export class WorkspaceBotsRepository implements OnModuleInit {
  private readonly logger = new Logger(WorkspaceBotsRepository.name);
  private readonly vaultFilePath = path.join(
    process.cwd(),
    '.data',
    'workspace-vault.json',
  );

  private vault: WorkspaceVaultData = {
    usages: [],
    bots: [],
    analytics: [],
    flows: [],
  };

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    this.loadVaultFromDisk();
  }

  private get usePrisma(): boolean {
    return this.prisma.isDatabaseConnected;
  }

  private loadVaultFromDisk() {
    try {
      const dir = path.dirname(this.vaultFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      if (fs.existsSync(this.vaultFilePath)) {
        const raw = fs.readFileSync(this.vaultFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        this.vault = {
          usages: Array.isArray(parsed.usages) ? parsed.usages : [],
          bots: Array.isArray(parsed.bots) ? parsed.bots : [],
          analytics: Array.isArray(parsed.analytics) ? parsed.analytics : [],
          flows: Array.isArray(parsed.flows) ? parsed.flows : [],
        };
      }
    } catch (err: any) {
      this.logger.warn(`Failed to load workspace vault: ${err.message}`);
    }
  }

  private persistVaultToDisk() {
    try {
      const dir = path.dirname(this.vaultFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tempPath = `${this.vaultFilePath}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(this.vault, null, 2), 'utf8');
      fs.renameSync(tempPath, this.vaultFilePath);
    } catch (err: any) {
      this.logger.warn(`Failed to persist workspace vault: ${err.message}`);
    }
  }

  // ============================================================================
  // WORKSPACE USAGE & QUOTAS
  // ============================================================================

  async getOrCreateWorkspaceUsage(
    workspaceId: string,
    planName: string = 'Pro Growth',
  ): Promise<StoredWorkspaceUsage> {
    const spec = getPlanQuotaSpec(planName);
    const botsCount = await this.countWorkspaceBots(workspaceId);

    if (this.usePrisma) {
      try {
        let usage = await this.prisma.workspaceUsage.findUnique({
          where: { workspaceId },
        });
        if (!usage) {
          usage = await this.prisma.workspaceUsage.create({
            data: {
              workspaceId,
              monthlyActiveUsers: 1,
              maxMonthlyActiveUsers: spec.maxMonthlyActiveUsers,
              aiTokensUsed: 0,
              maxAiTokens: spec.maxAiTokens,
              activeBotsCount: botsCount,
              maxBots: spec.maxBots,
              knowledgeStorageBytes: BigInt(0),
              maxKnowledgeStorageBytes: BigInt(spec.maxKnowledgeStorageBytes),
              webhookCallsCount: 0,
              maxWebhookCalls: spec.maxWebhookCalls,
            },
          });
        } else if (usage.activeBotsCount !== botsCount) {
          usage = await this.prisma.workspaceUsage.update({
            where: { workspaceId },
            data: { activeBotsCount: botsCount },
          });
        }

        return {
          id: usage.id,
          workspaceId: usage.workspaceId,
          monthlyActiveUsers: usage.monthlyActiveUsers,
          maxMonthlyActiveUsers: usage.maxMonthlyActiveUsers,
          aiTokensUsed: usage.aiTokensUsed,
          maxAiTokens: usage.maxAiTokens,
          activeBotsCount: botsCount,
          maxBots: usage.maxBots,
          knowledgeStorageBytes: Number(usage.knowledgeStorageBytes),
          maxKnowledgeStorageBytes: Number(usage.maxKnowledgeStorageBytes),
          webhookCallsCount: usage.webhookCallsCount,
          maxWebhookCalls: usage.maxWebhookCalls,
          updatedAt: usage.updatedAt.toISOString(),
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    let usage = this.vault.usages.find((u) => u.workspaceId === workspaceId);
    const nowIso = new Date().toISOString();

    if (!usage) {
      usage = {
        id: crypto.randomUUID(),
        workspaceId,
        monthlyActiveUsers: 1,
        maxMonthlyActiveUsers: spec.maxMonthlyActiveUsers,
        aiTokensUsed: 0,
        maxAiTokens: spec.maxAiTokens,
        activeBotsCount: botsCount,
        maxBots: spec.maxBots,
        knowledgeStorageBytes: 0,
        maxKnowledgeStorageBytes: spec.maxKnowledgeStorageBytes,
        webhookCallsCount: 0,
        maxWebhookCalls: spec.maxWebhookCalls,
        updatedAt: nowIso,
      };
      this.vault.usages.push(usage);
      this.persistVaultToDisk();
    } else if (usage.activeBotsCount !== botsCount) {
      usage.activeBotsCount = botsCount;
      usage.updatedAt = nowIso;
      this.persistVaultToDisk();
    }

    return usage;
  }

  async updateWorkspacePlanQuotas(
    workspaceId: string,
    planName: string,
  ): Promise<StoredWorkspaceUsage> {
    const spec = getPlanQuotaSpec(planName);
    const botsCount = await this.countWorkspaceBots(workspaceId);

    if (this.usePrisma) {
      try {
        const updated = await this.prisma.workspaceUsage.upsert({
          where: { workspaceId },
          update: {
            maxMonthlyActiveUsers: spec.maxMonthlyActiveUsers,
            maxAiTokens: spec.maxAiTokens,
            activeBotsCount: botsCount,
            maxBots: spec.maxBots,
            maxKnowledgeStorageBytes: BigInt(spec.maxKnowledgeStorageBytes),
            maxWebhookCalls: spec.maxWebhookCalls,
          },
          create: {
            workspaceId,
            monthlyActiveUsers: 1,
            maxMonthlyActiveUsers: spec.maxMonthlyActiveUsers,
            aiTokensUsed: 0,
            maxAiTokens: spec.maxAiTokens,
            activeBotsCount: botsCount,
            maxBots: spec.maxBots,
            knowledgeStorageBytes: BigInt(0),
            maxKnowledgeStorageBytes: BigInt(spec.maxKnowledgeStorageBytes),
            webhookCallsCount: 0,
            maxWebhookCalls: spec.maxWebhookCalls,
          },
        });

        return {
          id: updated.id,
          workspaceId: updated.workspaceId,
          monthlyActiveUsers: updated.monthlyActiveUsers,
          maxMonthlyActiveUsers: updated.maxMonthlyActiveUsers,
          aiTokensUsed: updated.aiTokensUsed,
          maxAiTokens: updated.maxAiTokens,
          activeBotsCount: botsCount,
          maxBots: updated.maxBots,
          knowledgeStorageBytes: Number(updated.knowledgeStorageBytes),
          maxKnowledgeStorageBytes: Number(updated.maxKnowledgeStorageBytes),
          webhookCallsCount: updated.webhookCallsCount,
          maxWebhookCalls: updated.maxWebhookCalls,
          updatedAt: updated.updatedAt.toISOString(),
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const usage = await this.getOrCreateWorkspaceUsage(workspaceId, planName);
    usage.maxMonthlyActiveUsers = spec.maxMonthlyActiveUsers;
    usage.maxAiTokens = spec.maxAiTokens;
    usage.activeBotsCount = botsCount;
    usage.maxBots = spec.maxBots;
    usage.maxKnowledgeStorageBytes = spec.maxKnowledgeStorageBytes;
    usage.maxWebhookCalls = spec.maxWebhookCalls;
    usage.updatedAt = new Date().toISOString();
    this.persistVaultToDisk();
    return usage;
  }

  async deleteWorkspaceResources(workspaceId: string): Promise<void> {
    if (this.usePrisma) {
      try {
        await this.prisma.bot.deleteMany({ where: { workspaceId } });
        await this.prisma.workspaceUsage.deleteMany({ where: { workspaceId } });
        return;
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const botIds = this.vault.bots
      .filter((b) => b.workspaceId === workspaceId)
      .map((b) => b.id);

    this.vault.bots = this.vault.bots.filter((b) => b.workspaceId !== workspaceId);
    this.vault.analytics = this.vault.analytics.filter(
      (a) => !botIds.includes(a.botId),
    );
    this.vault.flows = this.vault.flows.filter((f) => !botIds.includes(f.botId));
    this.vault.usages = this.vault.usages.filter(
      (u) => u.workspaceId !== workspaceId,
    );
    this.persistVaultToDisk();
  }

  // ============================================================================
  // BOTS CRUD
  // ============================================================================

  async countWorkspaceBots(workspaceId: string): Promise<number> {
    if (this.usePrisma) {
      try {
        return await this.prisma.bot.count({ where: { workspaceId } });
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    return this.vault.bots.filter((b) => b.workspaceId === workspaceId).length;
  }

  async listWorkspaceBots(workspaceId: string): Promise<
    Array<{
      bot: StoredBot;
      analytics: StoredBotAnalytics | null;
      flowsCount: number;
      nodesCount: number;
    }>
  > {
    if (this.usePrisma) {
      try {
        const records = await this.prisma.bot.findMany({
          where: { workspaceId },
          include: {
            analytics: true,
            flows: {
              select: { id: true, nodes: true },
            },
          },
          orderBy: { updatedAt: 'desc' },
        });

        return records.map((r) => {
          const analyticsRec = r.analytics[0] || null;
          const nodesCount = r.flows.reduce(
            (acc, f) => acc + (Array.isArray(f.nodes) ? f.nodes.length : 0),
            0,
          );
          return {
            bot: this.mapPrismaBot(r),
            analytics: analyticsRec ? this.mapPrismaAnalytics(analyticsRec) : null,
            flowsCount: r.flows.length || 1,
            nodesCount,
          };
        });
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const bots = this.vault.bots
      .filter((b) => b.workspaceId === workspaceId)
      .sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );

    return bots.map((bot) => {
      const analytics =
        this.vault.analytics.find((a) => a.botId === bot.id) || null;
      const botFlows = this.vault.flows.filter((f) => f.botId === bot.id);
      const nodesCount = botFlows.reduce(
        (acc, f) => acc + (Array.isArray(f.nodes) ? f.nodes.length : 0),
        0,
      );
      return {
        bot,
        analytics,
        flowsCount: Math.max(1, botFlows.length),
        nodesCount,
      };
    });
  }

  async findBotById(botId: string): Promise<{
    bot: StoredBot;
    analytics: StoredBotAnalytics | null;
    flows: StoredFlow[];
    flowsCount: number;
    nodesCount: number;
  } | null> {
    if (this.usePrisma) {
      try {
        const r = await this.prisma.bot.findUnique({
          where: { id: botId },
          include: {
            analytics: true,
            flows: {
              include: {
                versions: {
                  orderBy: { version: 'desc' },
                },
              },
            },
          },
        });
        if (!r) return null;
        const analyticsRec = r.analytics[0] || null;
        const flows = r.flows.map((f) => this.mapPrismaFlow(f));
        const nodesCount = flows.reduce(
          (acc, f) => acc + (Array.isArray(f.nodes) ? f.nodes.length : 0),
          0,
        );
        return {
          bot: this.mapPrismaBot(r),
          analytics: analyticsRec ? this.mapPrismaAnalytics(analyticsRec) : null,
          flows,
          flowsCount: Math.max(1, flows.length),
          nodesCount,
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const bot = this.vault.bots.find((b) => b.id === botId);
    if (!bot) return null;
    const analytics =
      this.vault.analytics.find((a) => a.botId === bot.id) || null;
    const flows = this.vault.flows.filter((f) => f.botId === bot.id);
    const nodesCount = flows.reduce(
      (acc, f) => acc + (Array.isArray(f.nodes) ? f.nodes.length : 0),
      0,
    );

    return {
      bot,
      analytics,
      flows,
      flowsCount: Math.max(1, flows.length),
      nodesCount,
    };
  }

  async createBotWithInitialFlow(params: {
    workspaceId: string;
    name: string;
    slug: string;
    description: string;
    category: StoredBot['category'];
    status: StoredBot['status'];
    avatarColor: string;
    avatarIcon: string;
    channels: string[];
    isAutonomous: boolean;
    instructions: string | null;
    templateId?: string;
    authorName?: string;
  }): Promise<{
    bot: StoredBot;
    analytics: StoredBotAnalytics;
    flows: StoredFlow[];
    flowsCount: number;
    nodesCount: number;
  }> {
    const shouldSeedInitialFlow = Boolean(params.templateId);
    const initialFlowBlueprint = shouldSeedInitialFlow
      ? this.buildInitialFlowBlueprint(params.name, params.templateId)
      : {
          description: '',
          variables: [],
          nodes: [],
          edges: [],
        };
    const nowIso = new Date().toISOString();

    if (this.usePrisma) {
      try {
        const created = await this.prisma.bot.create({
          data: {
            workspaceId: params.workspaceId,
            name: params.name,
            slug: params.slug,
            description: params.description,
            category: params.category,
            status: params.status,
            avatarColor: params.avatarColor,
            avatarIcon: params.avatarIcon,
            channels: params.channels,
            isAutonomous: params.isAutonomous,
            instructions: params.instructions,
            analytics: {
              create: {
                totalSessions30d: 0,
                containmentRate: 0,
                handoffCount: 0,
                avgCsat: 0,
                totalMessages: 0,
                fallbackRate: 0,
                costUsd: 0,
              },
            },
            webchatConfig: {
              create: {
                botName: params.name,
                greetingMessage: `Hi! I'm ${params.name}. How can I help you today?`,
              },
            },
            ...(shouldSeedInitialFlow
              ? {
                  flows: {
                    create: {
                      name: 'Main Conversation Flow',
                      description: initialFlowBlueprint.description,
                      isDefault: true,
                      currentVersion: 1,
                      nodes: initialFlowBlueprint.nodes,
                      edges: initialFlowBlueprint.edges,
                      variables: initialFlowBlueprint.variables,
                      viewport: { x: 0, y: 0, zoom: 0.9 },
                      versions: {
                        create: {
                          version: 1,
                          changelog: 'v1.0.0 - Initial Architecture',
                          nodes: initialFlowBlueprint.nodes,
                          edges: initialFlowBlueprint.edges,
                          variables: initialFlowBlueprint.variables,
                        },
                      },
                    },
                  },
                }
              : {}),
          },
          include: {
            analytics: true,
            flows: { include: { versions: true } },
          },
        });

        await this.prisma.workspaceUsage
          .updateMany({
            where: { workspaceId: params.workspaceId },
            data: { activeBotsCount: { increment: 1 } },
          })
          .catch(() => {});

        const flows = created.flows.map((f) => this.mapPrismaFlow(f));
        return {
          bot: this.mapPrismaBot(created),
          analytics: this.mapPrismaAnalytics(created.analytics[0]),
          flows,
          flowsCount: flows.length,
          nodesCount: initialFlowBlueprint.nodes.length,
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const botId = crypto.randomUUID();
    const flowId = crypto.randomUUID();

    const bot: StoredBot = {
      id: botId,
      workspaceId: params.workspaceId,
      name: params.name,
      slug: params.slug,
      description: params.description,
      status: params.status,
      category: params.category,
      avatarColor: params.avatarColor,
      avatarIcon: params.avatarIcon,
      version: 'v1.0.0',
      channels: params.channels,
      isAutonomous: params.isAutonomous,
      instructions: params.instructions,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const analytics: StoredBotAnalytics = {
      id: crypto.randomUUID(),
      botId,
      totalSessions30d: 0,
      containmentRate: 0,
      handoffCount: 0,
      avgCsat: 0,
      totalMessages: 0,
      fallbackRate: 0,
      costUsd: 0,
      updatedAt: nowIso,
    };

    this.vault.bots.push(bot);
    this.vault.analytics.push(analytics);

    const createdFlows: StoredFlow[] = [];
    if (shouldSeedInitialFlow) {
      const flow: StoredFlow = {
        id: flowId,
        botId,
        name: 'Main Conversation Flow',
        description: initialFlowBlueprint.description,
        isDefault: true,
        currentVersion: 1,
        nodes: initialFlowBlueprint.nodes,
        edges: initialFlowBlueprint.edges,
        variables: initialFlowBlueprint.variables,
        viewport: { x: 0, y: 0, zoom: 0.9 },
        createdAt: nowIso,
        updatedAt: nowIso,
        versions: [
          {
            id: crypto.randomUUID(),
            flowId,
            versionNumber: 1,
            label: 'v1.0.0 - Initial Architecture',
            author: params.authorName || 'Workspace Owner',
            notes: 'Provisioned initial conversation flow.',
            nodes: initialFlowBlueprint.nodes,
            edges: initialFlowBlueprint.edges,
            variables: initialFlowBlueprint.variables,
            publishedAt: nowIso,
          },
        ],
      };
      this.vault.flows.push(flow);
      createdFlows.push(flow);
    }

    const usage = this.vault.usages.find(
      (u) => u.workspaceId === params.workspaceId,
    );
    if (usage) {
      usage.activeBotsCount = this.vault.bots.filter(
        (b) => b.workspaceId === params.workspaceId,
      ).length;
      usage.updatedAt = nowIso;
    }

    this.persistVaultToDisk();

    return {
      bot,
      analytics,
      flows: createdFlows,
      flowsCount: createdFlows.length,
      nodesCount: createdFlows.reduce((acc, f) => acc + f.nodes.length, 0),
    };
  }

  async updateBotRecord(
    botId: string,
    patch: Partial<{
      name: string;
      description: string;
      status: StoredBot['status'];
      category: StoredBot['category'];
      avatarColor: string;
      avatarIcon: string;
      channels: string[];
      isAutonomous: boolean;
      instructions: string | null;
      version: string;
      settings: StoredBotSettings;
      knowledgeDocs: StoredKnowledgeDoc[];
      integrationsConfig: Record<string, StoredBotIntegrationConfig>;
    }>,
  ): Promise<{
    bot: StoredBot;
    analytics: StoredBotAnalytics | null;
    flowsCount: number;
    nodesCount: number;
  } | null> {
    if (this.usePrisma) {
      try {
        const {
          knowledgeDocs,
          ...prismaPatch
        } = patch;
        if (
          prismaPatch.settings !== undefined ||
          knowledgeDocs !== undefined ||
          prismaPatch.integrationsConfig !== undefined
        ) {
          if (!this.vault.botExtras) {
            this.vault.botExtras = {};
          }
          const prevExtras = this.vault.botExtras[botId] || {};
          this.vault.botExtras[botId] = {
            ...prevExtras,
            ...(prismaPatch.settings !== undefined ? { settings: prismaPatch.settings } : {}),
            ...(knowledgeDocs !== undefined ? { knowledgeDocs } : {}),
            ...(prismaPatch.integrationsConfig !== undefined ? { integrationsConfig: prismaPatch.integrationsConfig } : {}),
          };
          this.persistVaultToDisk();
        }
        const updated = Object.keys(prismaPatch).length > 0
          ? await this.prisma.bot.update({
              where: { id: botId },
              data: prismaPatch as any,
              include: {
                analytics: true,
                flows: { select: { id: true, nodes: true } },
              },
            })
          : await this.prisma.bot.findUnique({
              where: { id: botId },
              include: {
                analytics: true,
                flows: { select: { id: true, nodes: true } },
              },
            });
        if (!updated) return null;
        const nodesCount = updated.flows.reduce(
          (acc, f) => acc + (Array.isArray(f.nodes) ? f.nodes.length : 0),
          0,
        );
        return {
          bot: this.mapPrismaBot(updated),
          analytics: updated.analytics[0]
            ? this.mapPrismaAnalytics(updated.analytics[0])
            : null,
          flowsCount: Math.max(1, updated.flows.length),
          nodesCount,
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const idx = this.vault.bots.findIndex((b) => b.id === botId);
    if (idx === -1) return null;

    const current = this.vault.bots[idx];
    const updated: StoredBot = {
      ...current,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.description !== undefined
        ? { description: patch.description }
        : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.category !== undefined ? { category: patch.category } : {}),
      ...(patch.avatarColor !== undefined
        ? { avatarColor: patch.avatarColor }
        : {}),
      ...(patch.avatarIcon !== undefined ? { avatarIcon: patch.avatarIcon } : {}),
      ...(patch.channels !== undefined ? { channels: patch.channels } : {}),
      ...(patch.isAutonomous !== undefined
        ? { isAutonomous: patch.isAutonomous }
        : {}),
      ...(patch.instructions !== undefined
        ? { instructions: patch.instructions }
        : {}),
      ...(patch.version !== undefined ? { version: patch.version } : {}),
      ...(patch.settings !== undefined ? { settings: patch.settings } : {}),
      ...(patch.knowledgeDocs !== undefined
        ? { knowledgeDocs: patch.knowledgeDocs }
        : {}),
      ...(patch.integrationsConfig !== undefined
        ? { integrationsConfig: patch.integrationsConfig }
        : {}),
      updatedAt: new Date().toISOString(),
    };

    this.vault.bots[idx] = updated;
    this.persistVaultToDisk();

    const analytics =
      this.vault.analytics.find((a) => a.botId === botId) || null;
    const flows = this.vault.flows.filter((f) => f.botId === botId);
    const nodesCount = flows.reduce(
      (acc, f) => acc + (Array.isArray(f.nodes) ? f.nodes.length : 0),
      0,
    );

    return {
      bot: updated,
      analytics,
      flowsCount: Math.max(1, flows.length),
      nodesCount,
    };
  }

  async duplicateBotRecord(
    sourceBotId: string,
    authorName?: string,
  ): Promise<{
    bot: StoredBot;
    analytics: StoredBotAnalytics;
    flowsCount: number;
    nodesCount: number;
  } | null> {
    const existing = await this.findBotById(sourceBotId);
    if (!existing) return null;

    const copyName = `${existing.bot.name} (Copy)`;
    const copySlug = `${existing.bot.slug
      .replace(/-[a-z0-9]{5,}$/i, '')
      .slice(0, 40)}-copy-${Date.now().toString(36)}`;
    const nowIso = new Date().toISOString();

    if (this.usePrisma) {
      try {
        const created = await this.prisma.bot.create({
          data: {
            workspaceId: existing.bot.workspaceId,
            name: copyName,
            slug: copySlug,
            description: existing.bot.description,
            category: existing.bot.category,
            status: 'DRAFT',
            avatarColor: existing.bot.avatarColor,
            avatarIcon: existing.bot.avatarIcon,
            version: 'v1.0.0',
            channels: existing.bot.channels,
            isAutonomous: existing.bot.isAutonomous,
            instructions: existing.bot.instructions,
            analytics: {
              create: {
                totalSessions30d: 0,
                containmentRate: 0,
                handoffCount: 0,
                avgCsat: 0,
                totalMessages: 0,
                fallbackRate: 0,
                costUsd: 0,
              },
            },
            webchatConfig: {
              create: {
                botName: copyName,
                greetingMessage: `Hi! I'm ${copyName}. How can I help you today?`,
              },
            },
            flows: {
              create: existing.flows.map((f) => ({
                name: f.name,
                description: f.description,
                isDefault: f.isDefault,
                currentVersion: 1,
                nodes: f.nodes,
                edges: f.edges,
                variables: f.variables,
                viewport: f.viewport || { x: 0, y: 0, zoom: 0.9 },
                versions: {
                  create: {
                    version: 1,
                    changelog: `Cloned from ${existing.bot.name}`,
                    nodes: f.nodes,
                    edges: f.edges,
                    variables: f.variables,
                  },
                },
              })),
            },
          },
          include: {
            analytics: true,
            flows: true,
          },
        });

        await this.prisma.workspaceUsage
          .updateMany({
            where: { workspaceId: existing.bot.workspaceId },
            data: { activeBotsCount: { increment: 1 } },
          })
          .catch(() => {});

        const nodesCount = created.flows.reduce(
          (acc, f) => acc + (Array.isArray(f.nodes) ? f.nodes.length : 0),
          0,
        );

        return {
          bot: this.mapPrismaBot(created),
          analytics: this.mapPrismaAnalytics(created.analytics[0]),
          flowsCount: Math.max(1, created.flows.length),
          nodesCount,
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const newBotId = crypto.randomUUID();
    const newBot: StoredBot = {
      ...existing.bot,
      id: newBotId,
      name: copyName,
      slug: copySlug,
      status: 'DRAFT',
      version: 'v1.0.0',
      channels: [...existing.bot.channels],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const newAnalytics: StoredBotAnalytics = {
      id: crypto.randomUUID(),
      botId: newBotId,
      totalSessions30d: 0,
      containmentRate: 0,
      handoffCount: 0,
      avgCsat: 0,
      totalMessages: 0,
      fallbackRate: 0,
      costUsd: 0,
      updatedAt: nowIso,
    };

    const clonedFlows: StoredFlow[] = existing.flows.map((f) => {
      const newFlowId = crypto.randomUUID();
      const nodesCopy = JSON.parse(JSON.stringify(f.nodes || []));
      const edgesCopy = JSON.parse(JSON.stringify(f.edges || []));
      const varsCopy = JSON.parse(JSON.stringify(f.variables || []));
      return {
        id: newFlowId,
        botId: newBotId,
        name: f.name,
        description: f.description,
        isDefault: f.isDefault,
        currentVersion: 1,
        nodes: nodesCopy,
        edges: edgesCopy,
        variables: varsCopy,
        viewport: f.viewport ? { ...f.viewport } : { x: 0, y: 0, zoom: 0.9 },
        createdAt: nowIso,
        updatedAt: nowIso,
        versions: [
          {
            id: crypto.randomUUID(),
            flowId: newFlowId,
            versionNumber: 1,
            label: 'v1.0.0 - Cloned Architecture',
            author: authorName || 'Workspace Owner',
            notes: `Cloned from ${existing.bot.name}`,
            nodes: nodesCopy,
            edges: edgesCopy,
            variables: varsCopy,
            publishedAt: nowIso,
          },
        ],
      };
    });

    this.vault.bots.push(newBot);
    this.vault.analytics.push(newAnalytics);
    this.vault.flows.push(...clonedFlows);

    const usage = this.vault.usages.find(
      (u) => u.workspaceId === existing.bot.workspaceId,
    );
    if (usage) {
      usage.activeBotsCount = this.vault.bots.filter(
        (b) => b.workspaceId === existing.bot.workspaceId,
      ).length;
      usage.updatedAt = nowIso;
    }

    this.persistVaultToDisk();

    const nodesCount = clonedFlows.reduce(
      (acc, f) => acc + (Array.isArray(f.nodes) ? f.nodes.length : 0),
      0,
    );

    return {
      bot: newBot,
      analytics: newAnalytics,
      flowsCount: Math.max(1, clonedFlows.length),
      nodesCount,
    };
  }

  async deleteBotRecord(botId: string): Promise<boolean> {
    const existing = await this.findBotById(botId);
    if (!existing) return false;

    if (this.usePrisma) {
      try {
        await this.prisma.bot.delete({ where: { id: botId } });
        const remaining = await this.prisma.bot.count({
          where: { workspaceId: existing.bot.workspaceId },
        });
        await this.prisma.workspaceUsage
          .updateMany({
            where: { workspaceId: existing.bot.workspaceId },
            data: { activeBotsCount: remaining },
          })
          .catch(() => {});
        return true;
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    this.vault.bots = this.vault.bots.filter((b) => b.id !== botId);
    this.vault.analytics = this.vault.analytics.filter((a) => a.botId !== botId);
    this.vault.flows = this.vault.flows.filter((f) => f.botId !== botId);

    const usage = this.vault.usages.find(
      (u) => u.workspaceId === existing.bot.workspaceId,
    );
    if (usage) {
      usage.activeBotsCount = this.vault.bots.filter(
        (b) => b.workspaceId === existing.bot.workspaceId,
      ).length;
      usage.updatedAt = new Date().toISOString();
    }

    this.persistVaultToDisk();
    return true;
  }

  // ============================================================================
  // FLOWS PERSISTENCE (Shared with Studio)
  // ============================================================================

  async listBotFlows(botId: string): Promise<StoredFlow[]> {
    if (this.usePrisma) {
      try {
        const flows = await this.prisma.flow.findMany({
          where: { botId },
          include: {
            versions: {
              orderBy: { version: 'desc' },
            },
          },
          orderBy: { createdAt: 'asc' },
        });
        return flows.map((f) => this.mapPrismaFlow(f));
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    return this.vault.flows.filter((f) => f.botId === botId);
  }

  async findFlowById(flowId: string): Promise<StoredFlow | null> {
    if (this.usePrisma) {
      try {
        const flow = await this.prisma.flow.findUnique({
          where: { id: flowId },
          include: {
            versions: {
              orderBy: { version: 'desc' },
            },
          },
        });
        return flow ? this.mapPrismaFlow(flow) : null;
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    return this.vault.flows.find((f) => f.id === flowId) || null;
  }

  async saveBotFlow(
    botId: string,
    flowId: string,
    data: {
      name?: string;
      description?: string;
      instructions?: string;
      nodes: any[];
      edges: any[];
      variables?: any[];
      duplicateNodes?: any[];
      viewport?: { x: number; y: number; zoom: number };
    },
  ): Promise<StoredFlow | null> {
    // Extract instructions from explicit data or from autonomous node in nodes
    const autonomousNode = (data.nodes || []).find(
      (n: any) => n.type === 'autonomousNode' || n.data?.isAutonomous,
    );
    const resolvedInstructions =
      typeof data.instructions === 'string'
        ? data.instructions
        : typeof autonomousNode?.data?.instructions === 'string'
        ? autonomousNode.data.instructions
        : typeof autonomousNode?.data?.systemPrompt === 'string'
        ? autonomousNode.data.systemPrompt
        : undefined;

    if (this.usePrisma) {
      try {
        const existing = flowId
          ? await this.prisma.flow.findUnique({ where: { id: flowId } })
          : null;

        const saved = existing
          ? await this.prisma.flow.update({
              where: { id: flowId },
              data: {
                ...(data.name ? { name: data.name } : {}),
                ...(data.description !== undefined
                  ? { description: data.description }
                  : {}),
                nodes: data.nodes,
                edges: data.edges,
                ...(data.variables ? { variables: data.variables } : {}),
                ...(data.duplicateNodes !== undefined ? { duplicateNodes: data.duplicateNodes } : {}),
                ...(data.viewport ? { viewport: data.viewport } : {}),
              },
              include: {
                versions: { orderBy: { version: 'desc' } },
              },
            })
          : await this.prisma.flow.create({
              data: {
                botId,
                name: data.name || 'Main Conversation Flow',
                description: data.description || 'Primary conversation flow',
                isDefault: false,
                nodes: data.nodes ?? [],
                edges: data.edges ?? [],
                variables: data.variables ?? [],
                duplicateNodes: data.duplicateNodes ?? [],
                viewport: data.viewport ?? { x: 0, y: 0, zoom: 0.9 },
              },
              include: {
                versions: { orderBy: { version: 'desc' } },
              },
            });

        // Save instructions directly into your existing Bot.instructions column in Prisma
        await this.prisma.bot
          .update({
            where: { id: botId },
            data: {
              updatedAt: new Date(),
              ...(resolvedInstructions !== undefined
                ? { instructions: resolvedInstructions }
                : {}),
            },
          })
          .catch(() => {});
        return this.mapPrismaFlow(saved);
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const idx = this.vault.flows.findIndex(
      (f) => f.id === flowId || (botId && f.botId === botId && f.id === flowId),
    );
    const nowIso = new Date().toISOString();

    if (idx === -1) {
      const createdFlow: StoredFlow = {
        id: flowId || crypto.randomUUID(),
        botId,
        name: data.name || 'Main Conversation Flow',
        description: data.description || 'Primary conversation flow',
        isDefault: false,
        currentVersion: 1,
        nodes: data.nodes || [],
        edges: data.edges || [],
        variables: data.variables || [],
        viewport: data.viewport || { x: 0, y: 0, zoom: 0.9 },
        createdAt: nowIso,
        updatedAt: nowIso,
        versions: [],
      };
      this.vault.flows.push(createdFlow);
      const bot = this.vault.bots.find((b) => b.id === botId);
      if (bot) bot.updatedAt = nowIso;
      this.persistVaultToDisk();
      return createdFlow;
    }

    const current = this.vault.flows[idx];
    const updated: StoredFlow = {
      ...current,
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.description !== undefined
        ? { description: data.description }
        : {}),
      nodes: data.nodes,
      edges: data.edges,
      ...(data.variables !== undefined ? { variables: data.variables } : {}),
      ...(data.viewport !== undefined ? { viewport: data.viewport } : {}),
      updatedAt: nowIso,
    };

    this.vault.flows[idx] = updated;
    const bot = this.vault.bots.find((b) => b.id === current.botId);
    if (bot) bot.updatedAt = nowIso;
    this.persistVaultToDisk();
    return updated;
  }

  async duplicateNodeInFlow(
    flowId: string,
    dto: {
      nodeId?: string;
      node?: Record<string, any>;
      position?: { x: number; y: number };
      label?: string;
    },
  ): Promise<{
    success: boolean;
    duplicatedNode: any;
    flow: StoredFlow;
  } | null> {
    const flow = await this.findFlowById(flowId);
    if (!flow) return null;

    const currentNodes: any[] = Array.isArray(flow.nodes) ? flow.nodes : [];
    let target = dto.nodeId
      ? currentNodes.find((n: any) => n.id === dto.nodeId)
      : null;

    if (!target && dto.node) {
      target = dto.node;
    }

    if (!target) return null;

    const rawLabel =
      (target.data?.label || '').trim() ||
      (target.type === 'autonomousNode' ? 'Autonomous' : 'Node');

    // Extract base name, removing existing (Duplicate ...) suffix if present
    const dupMatch = rawLabel.match(
      /^(.*?)(?:\s+\(Duplicate(?:\s+(\d+))?\))?$/i,
    );
    let baseName = dupMatch && dupMatch[1] ? dupMatch[1].trim() : rawLabel;
    if (
      target.type === 'autonomousNode' &&
      (baseName.toLowerCase() === 'autonomous node' ||
        baseName.toLowerCase() === 'autonomous')
    ) {
      baseName = 'Autonomous';
    }

    // Determine next duplicate number
    const escapedBase = baseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const dupPattern = new RegExp(
      `^${escapedBase}(?:\\s+\\(Duplicate(?:\\s+(\\d+))?\\))?$`,
      'i',
    );

    const usedDupNumbers = new Set<number>();
    for (const n of currentNodes) {
      const lbl = (n.data?.label || '').trim();
      const m = lbl.match(dupPattern);
      if (m) {
        if (m[1]) {
          const num = parseInt(m[1], 10);
          if (!isNaN(num) && num > 0) usedDupNumbers.add(num);
        } else if (lbl.toLowerCase().includes('(duplicate)')) {
          usedDupNumbers.add(1);
        }
      }
    }

    let nextDupNum = 1;
    while (usedDupNumbers.has(nextDupNum)) {
      nextDupNum++;
    }

    const duplicateLabel =
      dto.label ||
      (nextDupNum === 1
        ? `${baseName} (Duplicate)`
        : `${baseName} (Duplicate ${nextDupNum})`);

    const uniqueNodeId = `node-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const clonedData = JSON.parse(JSON.stringify(target.data || {}));

    if (Array.isArray(clonedData.cards)) {
      clonedData.cards = clonedData.cards.map((card: any, idx: number) => ({
        ...card,
        id: `card-${Date.now()}-${idx}-${Math.floor(Math.random() * 10000)}`,
        config: card.config ? JSON.parse(JSON.stringify(card.config)) : {},
      }));
    }

    if (Array.isArray(clonedData.learningExperiences)) {
      clonedData.learningExperiences = clonedData.learningExperiences.map(
        (lx: any, idx: number) => ({
          ...lx,
          id: `lx-${Date.now()}-${idx}-${Math.floor(Math.random() * 10000)}`,
        }),
      );
    }

    if (Array.isArray(clonedData.autonomousTransitions)) {
      clonedData.autonomousTransitions = clonedData.autonomousTransitions.map(
        (tr: any, idx: number) => ({
          ...tr,
          id: `trans-${Date.now()}-${idx}-${Math.floor(Math.random() * 10000)}`,
        }),
      );
    }

    let candidateX = dto.position ? dto.position.x : (target.position?.x || 100) + 50;
    let candidateY = dto.position ? dto.position.y : (target.position?.y || 100) + 50;

    let hasOverlap = currentNodes.some(
      (n: any) =>
        Math.abs((n.position?.x || 0) - candidateX) < 40 &&
        Math.abs((n.position?.y || 0) - candidateY) < 40,
    );
    while (hasOverlap) {
      candidateX += 50;
      candidateY += 50;
      hasOverlap = currentNodes.some(
        (n: any) =>
          Math.abs((n.position?.x || 0) - candidateX) < 40 &&
          Math.abs((n.position?.y || 0) - candidateY) < 40,
      );
    }

    const duplicatedNode = {
      id: uniqueNodeId,
      type: target.type || 'standardNode',
      position: { x: candidateX, y: candidateY },
      data: {
        ...clonedData,
        label: duplicateLabel,
        isDuplicate: true,
        duplicatedFromNodeId: target.id,
      },
    };

    const updatedNodes = [...currentNodes, duplicatedNode];
    const currentEdges = Array.isArray(flow.edges) ? flow.edges : [];

    const existingDuplicateNodes = Array.isArray(flow.duplicateNodes)
      ? flow.duplicateNodes
      : [];
    const duplicateRecord = {
      id: uniqueNodeId,
      originalNodeId: target.id,
      label: duplicateLabel,
      createdAt: new Date().toISOString(),
    };
    const updatedDuplicateNodes = [...existingDuplicateNodes, duplicateRecord];

    const savedFlow = await this.saveBotFlow(flow.botId, flow.id, {
      name: flow.name,
      description: flow.description || undefined,
      nodes: updatedNodes,
      edges: currentEdges,
      variables: flow.variables,
      duplicateNodes: updatedDuplicateNodes,
    });

    if (!savedFlow) return null;

    return {
      success: true,
      duplicatedNode,
      flow: savedFlow,
    };
  }

  async deleteBotFlow(flowId: string): Promise<boolean> {
    if (this.usePrisma) {
      try {
        const existing = await this.prisma.flow.findUnique({
          where: { id: flowId },
        });
        if (!existing) return false;
        await this.prisma.flow.delete({ where: { id: flowId } });
        return true;
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const before = this.vault.flows.length;
    this.vault.flows = this.vault.flows.filter((f) => f.id !== flowId);
    if (this.vault.flows.length !== before) {
      this.persistVaultToDisk();
      return true;
    }
    return false;
  }

  async publishBotFlowVersion(
    flowId: string,
    dto: { label?: string; author?: string; notes?: string },
  ): Promise<StoredFlowVersion | null> {
    if (this.usePrisma) {
      try {
        const flow = await this.prisma.flow.findUnique({ where: { id: flowId } });
        if (!flow) return null;
        const nextVer = flow.currentVersion + 1;
        const version = await this.prisma.flowVersion.create({
          data: {
            flowId,
            version: nextVer,
            changelog: dto.notes || dto.label || 'Published from Studio',
            nodes: flow.nodes ?? [],
            edges: flow.edges ?? [],
            variables: flow.variables ?? [],
          },
        });
        await this.prisma.flow.update({
          where: { id: flowId },
          data: { currentVersion: nextVer },
        });
        await this.prisma.bot.update({
          where: { id: flow.botId },
          data: {
            status: 'PUBLISHED',
            version: dto.label || `v1.${nextVer}.0`,
          },
        });
        return {
          id: version.id,
          flowId: version.flowId,
          versionNumber: version.version,
          label: `v1.${version.version}.0`,
          author: dto.author || 'Workspace Owner',
          notes: version.changelog || undefined,
          nodes: Array.isArray(version.nodes) ? version.nodes : [],
          edges: Array.isArray(version.edges) ? version.edges : [],
          variables: Array.isArray(version.variables) ? version.variables : [],
          publishedAt: version.publishedAt.toISOString(),
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const flow = this.vault.flows.find((f) => f.id === flowId);
    if (!flow) return null;

    const nextVer = flow.currentVersion + 1;
    const nowIso = new Date().toISOString();
    const version: StoredFlowVersion = {
      id: crypto.randomUUID(),
      flowId,
      versionNumber: nextVer,
      label: dto.label || `v1.${nextVer}.0`,
      author: dto.author || 'Workspace Owner',
      notes: dto.notes || 'Published from Studio',
      nodes: JSON.parse(JSON.stringify(flow.nodes || [])),
      edges: JSON.parse(JSON.stringify(flow.edges || [])),
      variables: JSON.parse(JSON.stringify(flow.variables || [])),
      publishedAt: nowIso,
    };

    flow.currentVersion = nextVer;
    flow.updatedAt = nowIso;
    flow.versions.unshift(version);

    const bot = this.vault.bots.find((b) => b.id === flow.botId);
    if (bot) {
      bot.status = 'PUBLISHED';
      bot.version = version.label.split(' ')[0] || `v1.${nextVer}.0`;
      bot.updatedAt = nowIso;
    }

    this.persistVaultToDisk();
    return version;
  }

  // ============================================================================
  // TEMPLATE BLUEPRINT GENERATOR
  // ============================================================================

  private buildInitialFlowBlueprint(botName: string, templateId?: string) {
    const defaultVariables = [
      {
        id: 'var-user-query',
        name: 'user_query',
        scope: 'conversation',
        type: 'string',
        value: '',
        description: 'Latest message received from the user',
      },
      {
        id: 'var-user-email',
        name: 'user_email',
        scope: 'user',
        type: 'string',
        value: '',
        description: 'Verified customer email address',
      },
      {
        id: 'var-ai-summary',
        name: 'ai_resolution_summary',
        scope: 'conversation',
        type: 'string',
        value: '',
        description: 'Generated resolution or handoff summary',
      },
    ];

    if (templateId === 'tpl-support') {
      return {
        description:
          '24/7 Customer Support RAG pipeline with order lookup and Zendesk escalation.',
        variables: defaultVariables,
        nodes: [
          {
            id: 'node-start',
            type: 'entryNode',
            position: { x: 80, y: 180 },
            data: {
              label: 'Start Trigger',
              isEntry: true,
              category: 'flow',
              description: 'Conversation entry point',
              cards: [],
            },
          },
          {
            id: 'node-welcome',
            type: 'standardNode',
            position: { x: 460, y: 180 },
            data: {
              label: 'Welcome & Triage',
              category: 'flow',
              cards: [
                {
                  id: 'card-welcome',
                  type: 'text_message',
                  title: 'Send Welcome',
                  enabled: true,
                  config: {
                    message: `Welcome to ${botName}! How can I help you with your account or order today?`,
                    typingDelayMs: 400,
                  },
                },
              ],
            },
          },
          {
            id: 'node-ai-support',
            type: 'autonomousNode',
            position: { x: 860, y: 180 },
            data: {
              label: 'Support AI Agent',
              category: 'ai',
              instructions: `You are ${botName}, an enterprise support specialist. Resolve the customer's question grounded strictly in the Knowledge Base. If the customer asks for a human agent or needs billing approval, trigger the Zendesk escalation exit condition.`,
              knowledgeBases: ['__all__'],
              autonomousTransitions: [
                {
                  id: 'tr-escalate',
                  condition: 'User asks to speak to a human agent or needs billing escalation',
                  targetNodeId: 'node-zendesk',
                },
              ],
              cards: [],
            },
          },
          {
            id: 'node-zendesk',
            type: 'standardNode',
            position: { x: 1280, y: 180 },
            data: {
              label: 'Zendesk Escalation',
              category: 'integration',
              cards: [
                {
                  id: 'card-capture-email',
                  type: 'capture_input',
                  title: 'Capture Email',
                  enabled: true,
                  config: {
                    promptMessage: 'I can connect you with our support team. What is your email address?',
                    inputType: 'email',
                    variableName: 'user.userEmail',
                  },
                },
                {
                  id: 'card-zd-ticket',
                  type: 'integration_action',
                  title: 'Zendesk: Create Ticket',
                  enabled: true,
                  config: {
                    integrationId: 'zendesk',
                    integrationAction: 'create_ticket',
                    actionParams: {
                      subject: 'Support Escalation from {{user.userEmail}}',
                      priority: 'high',
                      comment: 'Customer inquiry: {{user.lastMessage}}',
                      requesterEmail: '{{user.userEmail}}',
                    },
                    outputVariable: 'ticketId',
                  },
                },
                {
                  id: 'card-zd-confirm',
                  type: 'text_message',
                  title: 'Confirm Escalation',
                  enabled: true,
                  config: {
                    message: 'I have created support ticket #{{workflow.ticketId}} and notified our team.',
                    typingDelayMs: 300,
                  },
                },
              ],
            },
          },
        ],
        edges: [
          {
            id: 'e-start-welcome',
            source: 'node-start',
            target: 'node-welcome',
            type: 'customEdge',
            animated: true,
          },
          {
            id: 'e-welcome-ai',
            source: 'node-welcome',
            target: 'node-ai-support',
            type: 'customEdge',
            animated: true,
          },
          {
            id: 'e-ai-zendesk',
            source: 'node-ai-support',
            sourceHandle: 'transition-tr-escalate',
            target: 'node-zendesk',
            type: 'customEdge',
            animated: true,
          },
        ],
      };
    }

    if (templateId === 'tpl-leadgen') {
      return {
        description:
          'B2B Lead Qualification & Calendar Booking workflow with CRM enrichment.',
        variables: defaultVariables,
        nodes: [
          {
            id: 'node-start',
            type: 'entryNode',
            position: { x: 80, y: 180 },
            data: {
              label: 'Inbound Visitor',
              isEntry: true,
              category: 'flow',
              description: 'Conversation entry point',
              cards: [],
            },
          },
          {
            id: 'node-greeting',
            type: 'standardNode',
            position: { x: 460, y: 180 },
            data: {
              label: 'Executive Greeting',
              category: 'flow',
              cards: [
                {
                  id: 'card-greet',
                  type: 'text_message',
                  title: 'Send Greeting',
                  enabled: true,
                  config: {
                    message: `Hi there! I'm ${botName}. Are you exploring solutions for your team or looking to book a tailored product walkthrough?`,
                    typingDelayMs: 400,
                  },
                },
                {
                  id: 'card-capture-email',
                  type: 'capture_input',
                  title: 'Capture Work Email',
                  enabled: true,
                  config: {
                    promptMessage: 'What is the best work email to send your custom demo link to?',
                    inputType: 'email',
                    variableName: 'user.userEmail',
                  },
                },
              ],
            },
          },
          {
            id: 'node-qualify',
            type: 'autonomousNode',
            position: { x: 880, y: 180 },
            data: {
              label: 'BANT Lead Qualifier',
              category: 'ai',
              instructions: `You are ${botName}, a B2B sales concierge. Qualify the prospect's team size, use case, and timeline politely.`,
              knowledgeBases: ['__all__'],
              cards: [],
            },
          },
        ],
        edges: [
          {
            id: 'e-start-greeting',
            source: 'node-start',
            target: 'node-greeting',
            type: 'customEdge',
            animated: true,
          },
          {
            id: 'e-greeting-qualify',
            source: 'node-greeting',
            target: 'node-qualify',
            type: 'customEdge',
            animated: true,
          },
        ],
      };
    }

    return {
      description: `Primary autonomous conversation workflow for ${botName}.`,
      variables: defaultVariables,
      nodes: [
        {
          id: 'node-start',
          type: 'entryNode',
          position: { x: 80, y: 180 },
          data: {
            label: 'Start Trigger',
            isEntry: true,
            category: 'flow',
            description: 'Conversation entry point',
            cards: [],
          },
        },
        {
          id: 'node-welcome',
          type: 'standardNode',
          position: { x: 500, y: 180 },
          data: {
            label: 'Welcome Greeting',
            category: 'flow',
            cards: [
              {
                id: 'card-welcome-msg',
                type: 'text_message',
                title: 'Send Welcome',
                enabled: true,
                config: {
                  message: `Hello! I'm ${botName}. How can I assist you today?`,
                  typingDelayMs: 400,
                },
              },
            ],
          },
        },
        {
          id: 'node-ai',
          type: 'autonomousNode',
          position: { x: 920, y: 180 },
          data: {
            label: 'Autonomous AI Agent',
            category: 'ai',
            knowledgeBases: ['__all__'],
            instructions: `You are ${botName}, a helpful and accurate AI assistant. Answer questions clearly and concisely.`,
            cards: [],
          },
        },
      ],
      edges: [
        {
          id: 'e-1',
          source: 'node-start',
          target: 'node-welcome',
          type: 'customEdge',
          animated: true,
        },
        {
          id: 'e-2',
          source: 'node-welcome',
          target: 'node-ai',
          type: 'customEdge',
          animated: true,
        },
      ],
    };
  }

  // ============================================================================
  // MAPPERS
  // ============================================================================

  private mapPrismaBot(record: any): StoredBot {
    const extras = this.vault.botExtras?.[record.id];
    return {
      id: record.id,
      workspaceId: record.workspaceId,
      name: record.name,
      slug: record.slug,
      description: record.description,
      status: record.status,
      category: record.category,
      avatarColor: record.avatarColor,
      avatarIcon: record.avatarIcon || 'Bot',
      version: record.version,
      channels: Array.isArray(record.channels) ? record.channels : ['webchat'],
      isAutonomous: Boolean(record.isAutonomous),
      instructions: record.instructions || null,
      ...((record.settings || extras?.settings)
        ? { settings: record.settings || extras?.settings }
        : {}),
      ...(extras?.knowledgeDocs ? { knowledgeDocs: extras.knowledgeDocs } : {}),
      ...((record.integrationsConfig || extras?.integrationsConfig)
        ? { integrationsConfig: record.integrationsConfig || extras?.integrationsConfig }
        : {}),
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private mapPrismaAnalytics(record: any): StoredBotAnalytics {
    return {
      id: record.id,
      botId: record.botId,
      totalSessions30d: record.totalSessions30d ?? 0,
      containmentRate: record.containmentRate ?? 0,
      handoffCount: record.handoffCount ?? 0,
      avgCsat: record.avgCsat ?? 0,
      totalMessages: record.totalMessages ?? 0,
      fallbackRate: record.fallbackRate ?? 0,
      costUsd: record.costUsd ?? 0,
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  async recordConversationTurn(params: {
    botId: string;
    sessionId: string;
    channel?: string;
    userMessage?: string;
    botMessages?: string[];
    variables?: Record<string, any>;
  }): Promise<void> {
    const nowIso = new Date().toISOString();
    const channel = params.channel || 'webchat';
    const newMsgs: Array<{ sender: 'user' | 'bot'; text: string; timestamp: string }> = [];
    if (params.userMessage && params.userMessage.trim()) {
      newMsgs.push({ sender: 'user', text: params.userMessage.trim(), timestamp: nowIso });
    }
    for (const m of params.botMessages || []) {
      if (m && m.trim()) {
        newMsgs.push({ sender: 'bot', text: m.trim(), timestamp: nowIso });
      }
    }

    if (this.usePrisma) {
      try {
        let session = await this.prisma.conversationSession.findUnique({
          where: { sessionId: params.sessionId },
        });
        const isNew = !session;
        if (!session) {
          session = await this.prisma.conversationSession.create({
            data: {
              sessionId: params.sessionId,
              botId: params.botId,
              channel,
              status: 'RESOLVED',
              variables: params.variables || {},
            },
          });
        } else {
          await this.prisma.conversationSession.update({
            where: { id: session.id },
            data: {
              variables: params.variables || {},
              endTime: new Date(),
            },
          });
        }

        if (newMsgs.length > 0) {
          await this.prisma.messageLog.createMany({
            data: newMsgs.map((m) => ({
              sessionId: session!.id,
              sender: m.sender === 'user' ? 'USER' : 'BOT',
              text: m.text,
            })),
          });
        }

        await this.prisma.botAnalyticsRollup.upsert({
          where: { botId: params.botId },
          update: {
            totalSessions30d: { increment: isNew ? 1 : 0 },
            totalMessages: { increment: newMsgs.length },
          },
          create: {
            botId: params.botId,
            totalSessions30d: 1,
            totalMessages: newMsgs.length,
            containmentRate: 100,
          },
        });
        return;
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    // Vault fallback for transcripts
    const anyVault = this.vault as any;
    if (!Array.isArray(anyVault.transcripts)) {
      anyVault.transcripts = [];
    }
    let existing = anyVault.transcripts.find(
      (t: any) => t.id === params.sessionId && t.botId === params.botId,
    );
    const isNew = !existing;
    if (!existing) {
      existing = {
        id: params.sessionId,
        botId: params.botId,
        channel,
        user: 'Visitor',
        status: 'Resolved',
        sentiment: 'Positive',
        startedAt: nowIso,
        updatedAt: nowIso,
        variables: params.variables || {},
        messages: [],
      };
      anyVault.transcripts.unshift(existing);
    }
    existing.updatedAt = nowIso;
    if (params.variables) {
      existing.variables = { ...existing.variables, ...params.variables };
    }
    existing.messages.push(...newMsgs);
    if (anyVault.transcripts.length > 200) {
      anyVault.transcripts = anyVault.transcripts.slice(0, 200);
    }

    const analyticsIdx = this.vault.analytics.findIndex((a) => a.botId === params.botId);
    if (analyticsIdx !== -1) {
      const a = this.vault.analytics[analyticsIdx];
      this.vault.analytics[analyticsIdx] = {
        ...a,
        totalSessions30d: a.totalSessions30d + (isNew ? 1 : 0),
        totalMessages: a.totalMessages + newMsgs.length,
        updatedAt: nowIso,
      };
    }

    this.persistVaultToDisk();
  }

  async listBotTranscripts(botId: string): Promise<any[]> {
    if (this.usePrisma) {
      try {
        const sessions = await this.prisma.conversationSession.findMany({
          where: { botId },
          include: {
            messages: { orderBy: { createdAt: 'asc' } },
          },
          orderBy: { startTime: 'desc' },
          take: 50,
        });
        return sessions.map((s) => ({
          id: s.sessionId || s.id,
          botId: s.botId,
          channel: s.channel,
          user: s.userIdentifier || 'Visitor',
          status: String(s.status) === 'HANDOFF' || String(s.status) === 'ESCALATED' ? 'Escalated' : 'Resolved',
          sentiment: s.sentiment || 'Positive',
          startedAt: s.startTime.toISOString(),
          duration: s.durationSeconds ? `${s.durationSeconds}s` : '1m',
          variables: (s.variables as Record<string, any>) || {},
          messages: s.messages.map((m) => ({
            sender: m.sender === 'USER' ? 'user' : 'bot',
            text: m.text,
            timestamp: m.createdAt.toISOString(),
          })),
        }));
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const anyVault = this.vault as any;
    const list = Array.isArray(anyVault.transcripts) ? anyVault.transcripts : [];
    return list.filter((t: any) => t.botId === botId);
  }

  private mapPrismaFlow(record: any): StoredFlow {
    return {
      id: record.id,
      botId: record.botId,
      name: record.name,
      description: record.description || null,
      isDefault: Boolean(record.isDefault),
      currentVersion: record.currentVersion ?? 1,
      nodes: Array.isArray(record.nodes) ? record.nodes : [],
      duplicateNodes: Array.isArray(record.duplicateNodes) ? record.duplicateNodes : [],
      edges: Array.isArray(record.edges) ? record.edges : [],
      variables: Array.isArray(record.variables) ? record.variables : [],
      viewport: (record.viewport as any) || { x: 0, y: 0, zoom: 0.9 },
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
      versions: Array.isArray(record.versions)
        ? record.versions.map((v: any) => ({
            id: v.id,
            flowId: v.flowId,
            versionNumber: v.version ?? v.versionNumber ?? 1,
            label: v.label || `v1.${v.version ?? 1}.0`,
            author: v.author || 'Workspace Owner',
            notes: v.changelog || v.notes || undefined,
            nodes: Array.isArray(v.nodes) ? v.nodes : [],
            edges: Array.isArray(v.edges) ? v.edges : [],
            variables: Array.isArray(v.variables) ? v.variables : [],
            publishedAt: v.publishedAt.toISOString(),
          }))
        : [],
    };
  }
}
