import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { AuthRepository } from '../auth/auth.repository';
import { WorkspacesService } from '../workspaces/workspaces.service';
import {
  WorkspaceBotsRepository,
  BOT_TEMPLATES_CATALOG,
  StoredBot,
  StoredBotAnalytics,
} from '../workspaces/workspace-bots.repository';
import { CreateBotDto } from './dto/create-bot.dto';
import { UpdateBotDto, CreateKnowledgeDocDto, UpsertBotIntegrationDto } from './dto/update-bot.dto';
import { BotQueryDto } from './dto/bot-query.dto';
import * as crypto from 'crypto';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

@Injectable()
export class BotsService {
  constructor(
    private readonly authRepo: AuthRepository,
    private readonly workspacesService: WorkspacesService,
    private readonly workspaceBotsRepo: WorkspaceBotsRepository,
  ) {}

  getTemplates() {
    return BOT_TEMPLATES_CATALOG;
  }

  async findAll(user: AuthenticatedUser, query: BotQueryDto) {
    const { workspace } =
      await this.workspacesService.resolveAuthorizedWorkspace(
        user,
        query.workspaceId,
      );

    const records = await this.workspaceBotsRepo.listWorkspaceBots(
      workspace.id,
    );
    let serialized = records.map((r) =>
      this.serializeBot(r.bot, r.analytics, r.flowsCount, r.nodesCount),
    );

    if (query.search && query.search.trim().length > 0) {
      const q = query.search.trim().toLowerCase();
      serialized = serialized.filter(
        (b) =>
          b.name.toLowerCase().includes(q) ||
          b.description.toLowerCase().includes(q),
      );
    }

    if (query.category && query.category !== 'All') {
      serialized = serialized.filter((b) => b.category === query.category);
    }

    if (query.status && query.status !== 'All') {
      serialized = serialized.filter(
        (b) => b.status.toLowerCase() === query.status!.toLowerCase(),
      );
    }

    if (query.channel && query.channel !== 'All') {
      serialized = serialized.filter(
        (b) =>
          Array.isArray(b.channels) &&
          b.channels.includes(query.channel as string),
      );
    }

    if (query.sortBy === 'traffic') {
      serialized.sort(
        (a, b) => b.stats.totalSessions30d - a.stats.totalSessions30d,
      );
    } else if (query.sortBy === 'csat') {
      serialized.sort((a, b) => b.stats.csatScore - a.stats.csatScore);
    } else if (query.sortBy === 'name') {
      serialized.sort((a, b) => a.name.localeCompare(b.name));
    } else {
      serialized.sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );
    }

    return serialized;
  }

  async findOne(user: AuthenticatedUser, id: string) {
    const found = await this.workspaceBotsRepo.findBotById(id);
    if (!found) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      found.bot.workspaceId,
    );

    return {
      ...this.serializeBot(
        found.bot,
        found.analytics,
        found.flowsCount,
        found.nodesCount,
      ),
      flows: found.flows,
    };
  }

  async create(user: AuthenticatedUser, dto: CreateBotDto) {
    const { workspace } =
      await this.workspacesService.resolveAuthorizedWorkspace(
        user,
        dto.workspaceId,
        { requireWrite: true },
      );

    const usage = await this.workspaceBotsRepo.getOrCreateWorkspaceUsage(
      workspace.id,
      workspace.plan,
    );

    if (usage.activeBotsCount >= usage.maxBots) {
      throw new ForbiddenException(
        `Bot quota reached (${usage.activeBotsCount}/${usage.maxBots}) for the "${workspace.plan}" plan. Upgrade your workspace plan to create more agents.`,
      );
    }

    const template = dto.templateId
      ? BOT_TEMPLATES_CATALOG.find((t) => t.id === dto.templateId)
      : undefined;

    const categoryEnum = this.mapCategoryToEnum(
      dto.category || template?.category,
    );
    const channels =
      Array.isArray(dto.channels) && dto.channels.length > 0
        ? dto.channels
        : template?.channels || ['webchat'];
    const avatarColor =
      dto.avatarColor ||
      template?.avatarColor ||
      'from-[#a53231] to-[#8a2828]';
    const avatarIcon = dto.avatarIcon || template?.avatarIcon || 'Bot';
    const description =
      dto.description && dto.description.trim().length > 0
        ? dto.description.trim()
        : template?.description ||
          'Autonomous AI agent powered by AgentOS Studio.';

    const slug = `${dto.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 40)}-${Date.now().toString(36)}`;

    const userRecord = await this.authRepo.findUserById(user.id);

    const created = await this.workspaceBotsRepo.createBotWithInitialFlow({
      workspaceId: workspace.id,
      name: dto.name.trim(),
      slug,
      description,
      category: categoryEnum,
      status: 'DRAFT',
      avatarColor,
      avatarIcon,
      channels,
      isAutonomous: dto.isAutonomous ?? true,
      instructions: dto.instructions || null,
      templateId: dto.templateId,
      authorName: userRecord?.user.name || 'Workspace Owner',
    });

    await this.authRepo.recordAuditLog({
      userId: user.id,
      email: user.email,
      event: 'BOT_CREATED',
      metadata: {
        workspaceId: workspace.id,
        botId: created.bot.id,
        name: created.bot.name,
        templateId: dto.templateId || null,
      },
    });

    return this.serializeBot(
      created.bot,
      created.analytics,
      created.flowsCount,
      created.nodesCount,
    );
  }

  async update(user: AuthenticatedUser, id: string, dto: UpdateBotDto) {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      existing.bot.workspaceId,
      { requireWrite: true },
    );

    const updated = await this.workspaceBotsRepo.updateBotRecord(id, {
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.description !== undefined
        ? { description: dto.description }
        : {}),
      ...(dto.status !== undefined
        ? { status: this.mapStatusToEnum(dto.status) }
        : {}),
      ...(dto.category !== undefined
        ? { category: this.mapCategoryToEnum(dto.category) }
        : {}),
      ...(dto.avatarColor !== undefined
        ? { avatarColor: dto.avatarColor }
        : {}),
      ...(dto.avatarIcon !== undefined ? { avatarIcon: dto.avatarIcon } : {}),
      ...(dto.version !== undefined ? { version: dto.version } : {}),
      ...(dto.channels !== undefined ? { channels: dto.channels } : {}),
      ...(dto.isAutonomous !== undefined
        ? { isAutonomous: dto.isAutonomous }
        : {}),
      ...(dto.instructions !== undefined
        ? { instructions: dto.instructions }
        : {}),
      ...(dto.settings !== undefined
        ? {
            settings: {
              ...(existing.bot.settings || {}),
              ...dto.settings,
            },
          }
        : {}),
    });

    if (!updated) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    return this.serializeBot(
      updated.bot,
      updated.analytics,
      updated.flowsCount,
      updated.nodesCount,
    );
  }

  async addKnowledgeDoc(
    user: AuthenticatedUser,
    id: string,
    dto: CreateKnowledgeDocDto,
  ) {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      existing.bot.workspaceId,
      { requireWrite: true },
    );

    const snippet = dto.contentSnippet || '';
    const newDoc = {
      id: `doc-${crypto.randomUUID()}`,
      name: dto.name,
      sourceType: dto.sourceType,
      size: dto.size || (snippet ? `${Math.max(1, Math.ceil(snippet.length / 1024))} KB` : '1 KB'),
      contentSnippet: snippet,
      status: 'indexed' as const,
      updatedAt: new Date().toISOString(),
    };

    const currentDocs = Array.isArray(existing.bot.knowledgeDocs)
      ? existing.bot.knowledgeDocs
      : [];

    await this.workspaceBotsRepo.updateBotRecord(id, {
      knowledgeDocs: [newDoc, ...currentDocs],
    });

    return newDoc;
  }

  async removeKnowledgeDoc(
    user: AuthenticatedUser,
    id: string,
    docId: string,
  ) {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      existing.bot.workspaceId,
      { requireWrite: true },
    );

    const currentDocs = Array.isArray(existing.bot.knowledgeDocs)
      ? existing.bot.knowledgeDocs
      : [];

    await this.workspaceBotsRepo.updateBotRecord(id, {
      knowledgeDocs: currentDocs.filter((d) => d.id !== docId),
    });

    return { deleted: true, id: docId };
  }

  async upsertIntegration(
    user: AuthenticatedUser,
    id: string,
    integrationId: string,
    dto: UpsertBotIntegrationDto,
  ) {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      existing.bot.workspaceId,
      { requireWrite: true },
    );

    const current = existing.bot.integrationsConfig || {};
    const prev = current[integrationId];
    const nextConfig = {
      isInstalled: dto.isInstalled ?? prev?.isInstalled ?? true,
      isConnected: dto.isConnected ?? prev?.isConnected ?? false,
      configValues: {
        ...(prev?.configValues || {}),
        ...(dto.configValues || {}),
      },
      ...(dto.webhookUrl !== undefined
        ? { webhookUrl: dto.webhookUrl }
        : prev?.webhookUrl
          ? { webhookUrl: prev.webhookUrl }
          : {}),
      updatedAt: new Date().toISOString(),
    };

    await this.workspaceBotsRepo.updateBotRecord(id, {
      integrationsConfig: {
        ...current,
        [integrationId]: nextConfig,
      },
    });

    return { integrationId, ...nextConfig };
  }

  async removeIntegration(
    user: AuthenticatedUser,
    id: string,
    integrationId: string,
  ) {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      existing.bot.workspaceId,
      { requireWrite: true },
    );

    const current = { ...(existing.bot.integrationsConfig || {}) };
    delete current[integrationId];

    await this.workspaceBotsRepo.updateBotRecord(id, {
      integrationsConfig: current,
    });

    return { deleted: true, integrationId };
  }

  async duplicate(user: AuthenticatedUser, id: string) {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    const { workspace } =
      await this.workspacesService.resolveAuthorizedWorkspace(
        user,
        existing.bot.workspaceId,
        { requireWrite: true },
      );

    const usage = await this.workspaceBotsRepo.getOrCreateWorkspaceUsage(
      workspace.id,
      workspace.plan,
    );

    if (usage.activeBotsCount >= usage.maxBots) {
      throw new ForbiddenException(
        `Bot quota reached (${usage.activeBotsCount}/${usage.maxBots}) for the "${workspace.plan}" plan. Upgrade your workspace plan to duplicate this agent.`,
      );
    }

    const userRecord = await this.authRepo.findUserById(user.id);
    const duplicated = await this.workspaceBotsRepo.duplicateBotRecord(
      id,
      userRecord?.user.name || 'Workspace Owner',
    );

    if (!duplicated) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.authRepo.recordAuditLog({
      userId: user.id,
      email: user.email,
      event: 'BOT_DUPLICATED',
      metadata: {
        workspaceId: workspace.id,
        sourceBotId: id,
        newBotId: duplicated.bot.id,
        name: duplicated.bot.name,
      },
    });

    return this.serializeBot(
      duplicated.bot,
      duplicated.analytics,
      duplicated.flowsCount,
      duplicated.nodesCount,
    );
  }

  async remove(user: AuthenticatedUser, id: string) {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      existing.bot.workspaceId,
      { requireWrite: true },
    );

    await this.workspaceBotsRepo.deleteBotRecord(id);

    await this.authRepo.recordAuditLog({
      userId: user.id,
      email: user.email,
      event: 'BOT_DELETED',
      metadata: {
        workspaceId: existing.bot.workspaceId,
        botId: id,
        name: existing.bot.name,
      },
    });

    return {
      success: true,
      id,
      workspaceId: existing.bot.workspaceId,
    };
  }

  async getAnalytics(user: AuthenticatedUser, id: string) {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      existing.bot.workspaceId,
    );

    const a = existing.analytics;
    return {
      botId: existing.bot.id,
      botName: existing.bot.name,
      totalSessions30d: a?.totalSessions30d ?? 0,
      containmentRate: a?.containmentRate ?? 0,
      handoffCount: a?.handoffCount ?? 0,
      avgCsat: a?.avgCsat ?? 0,
      totalMessages: a?.totalMessages ?? 0,
      fallbackRate: a?.fallbackRate ?? 0,
      costUsd: a?.costUsd ?? 0,
      updatedAt: a?.updatedAt || existing.bot.updatedAt,
    };
  }

  async getTranscripts(user: AuthenticatedUser, id: string) {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      existing.bot.workspaceId,
    );

    return [];
  }

  // ============================================================================
  // SERIALIZATION & ENUM HELPERS
  // ============================================================================

  private serializeBot(
    bot: StoredBot,
    analytics: StoredBotAnalytics | null,
    flowsCount: number,
    nodesCount: number,
  ) {
    return {
      id: bot.id,
      workspaceId: bot.workspaceId,
      name: bot.name,
      slug: bot.slug,
      description: bot.description,
      status: this.formatStatus(bot.status),
      category: this.formatCategory(bot.category),
      lastEdited: this.formatRelativeTime(bot.updatedAt),
      createdAt: bot.createdAt.split('T')[0],
      updatedAt: bot.updatedAt,
      avatarColor: bot.avatarColor,
      avatarIcon: bot.avatarIcon || 'Bot',
      version: bot.version,
      channels: Array.isArray(bot.channels) ? bot.channels : ['webchat'],
      flowsCount: Math.max(1, flowsCount),
      nodesCount: Math.max(0, nodesCount),
      isAutonomous: bot.isAutonomous,
      instructions: bot.instructions,
      settings: {
        defaultProvider: bot.settings?.defaultProvider || 'openai',
        personaTone:
          bot.settings?.personaTone ||
          'Friendly & Helpful (Customer Support)',
        safetyGuardrails:
          bot.settings?.safetyGuardrails ??
          'Do not disclose confidential pricing formulas. Never provide financial or legal advice. If unsure, offer to escalate to a human agent.',
        sessionTimeoutMinutes: bot.settings?.sessionTimeoutMinutes ?? 30,
      },
      knowledgeDocs: Array.isArray(bot.knowledgeDocs) ? bot.knowledgeDocs : [],
      integrationsConfig: bot.integrationsConfig || {},
      stats: {
        totalSessions30d: analytics?.totalSessions30d ?? 0,
        containmentRate: analytics?.containmentRate ?? 0,
        handoffCount: analytics?.handoffCount ?? 0,
        csatScore: analytics?.avgCsat ?? 0,
      },
      analytics: {
        totalSessions30d: analytics?.totalSessions30d ?? 0,
        containmentRate: analytics?.containmentRate ?? 0,
        handoffCount: analytics?.handoffCount ?? 0,
        avgCsat: analytics?.avgCsat ?? 0,
        totalMessages: analytics?.totalMessages ?? 0,
        fallbackRate: analytics?.fallbackRate ?? 0,
        costUsd: analytics?.costUsd ?? 0,
      },
    };
  }

  private formatRelativeTime(isoDate: string): string {
    const diffMs = Date.now() - new Date(isoDate).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days}d ago`;
    return isoDate.split('T')[0];
  }

  private mapStatusToEnum(
    status?: string,
  ): 'PUBLISHED' | 'DRAFT' | 'PAUSED' {
    switch (status?.toUpperCase()) {
      case 'PUBLISHED':
        return 'PUBLISHED';
      case 'PAUSED':
        return 'PAUSED';
      default:
        return 'DRAFT';
    }
  }

  private formatStatus(
    status: string,
  ): 'Published' | 'Draft' | 'Paused' {
    switch (status) {
      case 'PUBLISHED':
        return 'Published';
      case 'PAUSED':
        return 'Paused';
      default:
        return 'Draft';
    }
  }

  private mapCategoryToEnum(
    category?: string,
  ):
    | 'CUSTOMER_SUPPORT'
    | 'SALES_AND_LEADS'
    | 'INTERNAL_OPS'
    | 'ECOMMERCE'
    | 'AI_ASSISTANT' {
    switch (category) {
      case 'Sales & Leads':
      case 'SALES_AND_LEADS':
        return 'SALES_AND_LEADS';
      case 'Internal Ops':
      case 'INTERNAL_OPS':
        return 'INTERNAL_OPS';
      case 'E-Commerce':
      case 'ECOMMERCE':
        return 'ECOMMERCE';
      case 'AI Assistant':
      case 'AI_ASSISTANT':
        return 'AI_ASSISTANT';
      default:
        return 'CUSTOMER_SUPPORT';
    }
  }

  private formatCategory(category: string): string {
    switch (category) {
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
