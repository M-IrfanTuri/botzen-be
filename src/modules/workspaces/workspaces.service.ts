import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { AuthRepository, StoredWorkspace } from '../auth/auth.repository';
import { AuthConfigService } from '../auth/auth.config';
import {
  WorkspaceBotsRepository,
  getPlanQuotaSpec,
} from './workspace-bots.repository';
import {
  CreateWorkspaceDto,
  UpdateWorkspaceDto,
} from './dto/create-workspace.dto';
import { UpgradePlanDto } from './dto/upgrade-plan.dto';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

@Injectable()
export class WorkspacesService {
  constructor(
    private readonly authRepo: AuthRepository,
    private readonly authConfig: AuthConfigService,
    private readonly workspaceBotsRepo: WorkspaceBotsRepository,
  ) {}

  /**
   * Lists all workspaces the authenticated user is a member of.
   * Auto-provisions a default workspace if the user has 0 workspaces.
   */
  async findAllForUser(user: AuthenticatedUser) {
    let memberships = await this.authRepo.listUserWorkspaces(user.id);

    if (memberships.length === 0) {
      const userRecord = await this.authRepo.findUserById(user.id);
      const defaultName =
        userRecord?.user.organization ||
        `${userRecord?.user.name || 'My'} Workspace`;
      const defaultPlan = this.authConfig.defaultWorkspacePlan;
      const spec = getPlanQuotaSpec(defaultPlan);
      const slug = this.generateSlug(defaultName);

      await this.authRepo.createWorkspaceForUser({
        userId: user.id,
        name: defaultName,
        slug,
        plan: spec.plan,
        billingCycle: 'monthly',
        maxMonthlyActiveUsers: spec.maxMonthlyActiveUsers,
        maxAiTokens: spec.maxAiTokens,
        maxBots: spec.maxBots,
        maxKnowledgeStorageBytes: BigInt(spec.maxKnowledgeStorageBytes),
        maxWebhookCalls: spec.maxWebhookCalls,
      });

      memberships = await this.authRepo.listUserWorkspaces(user.id);
    }

    const enriched = await Promise.all(
      memberships.map(async (item) => {
        const bots = await this.workspaceBotsRepo.listWorkspaceBots(
          item.workspace.id,
        );
        const publishedCount = bots.filter(
          (b) => b.bot.status === 'PUBLISHED',
        ).length;

        return {
          id: item.workspace.id,
          name: item.workspace.name,
          slug: item.workspace.slug,
          plan: item.workspace.plan,
          billingCycle: item.workspace.billingCycle,
          role: item.role,
          botsCount: bots.length,
          publishedBotsCount: publishedCount,
          membersCount: item.membersCount,
          createdAt: item.workspace.createdAt,
          updatedAt: item.workspace.updatedAt,
        };
      }),
    );

    return enriched;
  }

  /**
   * Resolves and authorizes a target workspace for a user.
   * If workspaceId is omitted or not a UUID, resolves by name/slug or falls back to user's primary workspace.
   */
  async resolveAuthorizedWorkspace(
    user: AuthenticatedUser,
    workspaceIdentifier?: string,
    options?: { requireWrite?: boolean; requireAdmin?: boolean; requireOwner?: boolean },
  ): Promise<{
    workspace: StoredWorkspace;
    role: 'OWNER' | 'ADMIN' | 'AI_ENGINEER' | 'VIEWER';
    formattedRole: string;
  }> {
    const userWorkspaces = await this.authRepo.listUserWorkspaces(user.id);

    if (userWorkspaces.length === 0) {
      await this.findAllForUser(user);
    }

    const freshWorkspaces = await this.authRepo.listUserWorkspaces(user.id);
    if (freshWorkspaces.length === 0) {
      throw new NotFoundException('No workspace found for authenticated user.');
    }

    let matched = freshWorkspaces[0];

    if (workspaceIdentifier && workspaceIdentifier.trim().length > 0) {
      const normalized = workspaceIdentifier.trim();
      const found = freshWorkspaces.find(
        (w) =>
          w.workspace.id === normalized ||
          w.workspace.slug === normalized.toLowerCase() ||
          w.workspace.name.toLowerCase() === normalized.toLowerCase(),
      );

      if (!found) {
        const directCheck = await this.authRepo.getWorkspaceById(normalized);
        if (directCheck) {
          throw new ForbiddenException(
            'You do not have access to this workspace.',
          );
        }
        throw new NotFoundException(
          `Workspace "${workspaceIdentifier}" was not found.`,
        );
      }
      matched = found;
    } else if (user.activeWorkspaceId) {
      const byJwt = freshWorkspaces.find(
        (w) => w.workspace.id === user.activeWorkspaceId,
      );
      if (byJwt) {
        matched = byJwt;
      }
    }

    if (options?.requireOwner && matched.rawRole !== 'OWNER') {
      throw new ForbiddenException(
        'Only the Workspace Owner can perform this action.',
      );
    }

    if (
      options?.requireAdmin &&
      matched.rawRole !== 'OWNER' &&
      matched.rawRole !== 'ADMIN'
    ) {
      throw new ForbiddenException(
        'Workspace Owner or Admin privileges are required for this action.',
      );
    }

    if (options?.requireWrite && matched.rawRole === 'VIEWER') {
      throw new ForbiddenException(
        'Viewer role has read-only access and cannot modify workspace resources.',
      );
    }

    return {
      workspace: matched.workspace,
      role: matched.rawRole,
      formattedRole: matched.role,
    };
  }

  /**
   * Resolves a bot by ID and verifies the authenticated user has access to its workspace.
   */
  async authorizeBotAccess(
    user: AuthenticatedUser,
    botId: string,
    options?: { requireWrite?: boolean; requireAdmin?: boolean; requireOwner?: boolean },
  ) {
    const found = await this.workspaceBotsRepo.findBotById(botId);
    if (!found) {
      throw new NotFoundException(`Bot with ID "${botId}" not found.`);
    }

    const auth = await this.resolveAuthorizedWorkspace(
      user,
      found.bot.workspaceId,
      options,
    );

    return {
      bot: found.bot,
      ...auth,
    };
  }

  /**
   * Creates a new multi-tenant workspace owned by the authenticated user.
   */
  async create(user: AuthenticatedUser, dto: CreateWorkspaceDto) {
    const existingList = await this.authRepo.listUserWorkspaces(user.id);
    const duplicateName = existingList.some(
      (w) => w.workspace.name.toLowerCase() === dto.name.trim().toLowerCase(),
    );
    if (duplicateName) {
      throw new BadRequestException(
        `You already have a workspace named "${dto.name}".`,
      );
    }

    const planName = dto.plan || this.authConfig.defaultWorkspacePlan;
    const spec = getPlanQuotaSpec(planName);
    const billingCycle = dto.billingCycle || 'monthly';
    const slug = this.generateSlug(dto.name);

    const { workspace, role } = await this.authRepo.createWorkspaceForUser({
      userId: user.id,
      name: dto.name.trim(),
      slug,
      plan: spec.plan,
      billingCycle,
      maxMonthlyActiveUsers: spec.maxMonthlyActiveUsers,
      maxAiTokens: spec.maxAiTokens,
      maxBots: spec.maxBots,
      maxKnowledgeStorageBytes: BigInt(spec.maxKnowledgeStorageBytes),
      maxWebhookCalls: spec.maxWebhookCalls,
    });

    await this.workspaceBotsRepo.getOrCreateWorkspaceUsage(
      workspace.id,
      spec.plan,
    );

    await this.authRepo.recordAuditLog({
      userId: user.id,
      email: user.email,
      event: 'WORKSPACE_CREATED',
      metadata: {
        workspaceId: workspace.id,
        name: workspace.name,
        plan: workspace.plan,
      },
    });

    return {
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
      plan: workspace.plan,
      billingCycle: workspace.billingCycle,
      role,
      botsCount: 0,
      publishedBotsCount: 0,
      membersCount: 1,
      createdAt: workspace.createdAt,
      updatedAt: workspace.updatedAt,
    };
  }

  /**
   * Returns a single workspace and its usage after verifying membership.
   */
  async findOne(user: AuthenticatedUser, workspaceId: string) {
    const { workspace, formattedRole } = await this.resolveAuthorizedWorkspace(
      user,
      workspaceId,
    );
    const usage = await this.getUsage(user, workspace.id);
    return {
      ...workspace,
      role: formattedRole,
      usage,
    };
  }

  /**
   * Updates workspace name or billingCycle (Owner/Admin only).
   */
  async update(
    user: AuthenticatedUser,
    workspaceId: string,
    dto: UpdateWorkspaceDto,
  ) {
    const { workspace, formattedRole } = await this.resolveAuthorizedWorkspace(
      user,
      workspaceId,
      { requireAdmin: true },
    );

    const patch: Partial<{
      name: string;
      slug: string;
      billingCycle: string;
    }> = {};

    if (dto.name && dto.name.trim() !== workspace.name) {
      patch.name = dto.name.trim();
      patch.slug = this.generateSlug(dto.name);
    }

    if (dto.billingCycle) {
      patch.billingCycle = dto.billingCycle;
    }

    const updated = await this.authRepo.updateWorkspaceRecord(
      workspace.id,
      patch,
    );
    if (!updated) {
      throw new NotFoundException('Workspace not found.');
    }

    const bots = await this.workspaceBotsRepo.listWorkspaceBots(workspace.id);
    const members = await this.authRepo.listWorkspaceMembers(workspace.id);

    return {
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      plan: updated.plan,
      billingCycle: updated.billingCycle,
      role: formattedRole,
      botsCount: bots.length,
      publishedBotsCount: bots.filter((b) => b.bot.status === 'PUBLISHED')
        .length,
      membersCount: Math.max(1, members.length),
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    };
  }

  /**
   * Deletes a workspace and all its bots/flows (Owner only; must have >= 2 workspaces).
   */
  async remove(user: AuthenticatedUser, workspaceId: string) {
    const { workspace } = await this.resolveAuthorizedWorkspace(
      user,
      workspaceId,
      { requireOwner: true },
    );

    const allUserWorkspaces = await this.authRepo.listUserWorkspaces(user.id);
    const ownedWorkspaces = allUserWorkspaces.filter(
      (w) => w.rawRole === 'OWNER',
    );

    if (ownedWorkspaces.length <= 1) {
      throw new BadRequestException(
        'Cannot delete your only owned workspace. Create another workspace first.',
      );
    }

    await this.workspaceBotsRepo.deleteWorkspaceResources(workspace.id);
    await this.authRepo.deleteWorkspaceRecord(workspace.id);

    await this.authRepo.recordAuditLog({
      userId: user.id,
      email: user.email,
      event: 'WORKSPACE_DELETED',
      metadata: {
        workspaceId: workspace.id,
        name: workspace.name,
      },
    });

    return {
      success: true,
      deletedWorkspaceId: workspace.id,
      message: `Workspace "${workspace.name}" has been deleted.`,
    };
  }

  /**
   * Returns real-time workspace usage, quota limits, and aggregated bot KPIs.
   */
  async getUsage(user: AuthenticatedUser, workspaceIdentifier: string) {
    const { workspace } = await this.resolveAuthorizedWorkspace(
      user,
      workspaceIdentifier,
    );

    const usage = await this.workspaceBotsRepo.getOrCreateWorkspaceUsage(
      workspace.id,
      workspace.plan,
    );
    const botsWithMetrics = await this.workspaceBotsRepo.listWorkspaceBots(
      workspace.id,
    );

    const totalBots = botsWithMetrics.length;
    const publishedBots = botsWithMetrics.filter(
      (b) => b.bot.status === 'PUBLISHED',
    ).length;
    const draftBots = botsWithMetrics.filter(
      (b) => b.bot.status === 'DRAFT',
    ).length;
    const pausedBots = botsWithMetrics.filter(
      (b) => b.bot.status === 'PAUSED',
    ).length;

    const totalSessions30d = botsWithMetrics.reduce(
      (acc, item) => acc + (item.analytics?.totalSessions30d ?? 0),
      0,
    );
    const totalHandoffs = botsWithMetrics.reduce(
      (acc, item) => acc + (item.analytics?.handoffCount ?? 0),
      0,
    );

    const botsWithSessions = botsWithMetrics.filter(
      (item) => (item.analytics?.totalSessions30d ?? 0) > 0,
    );
    const avgContainmentRate =
      botsWithSessions.length > 0
        ? Math.round(
            botsWithSessions.reduce(
              (acc, item) => acc + (item.analytics?.containmentRate ?? 0),
              0,
            ) / botsWithSessions.length,
          )
        : 0;

    const botsWithCsat = botsWithMetrics.filter(
      (item) => (item.analytics?.avgCsat ?? 0) > 0,
    );
    const avgCsat =
      botsWithCsat.length > 0
        ? Number(
            (
              botsWithCsat.reduce(
                (acc, item) => acc + (item.analytics?.avgCsat ?? 0),
                0,
              ) / botsWithCsat.length
            ).toFixed(2),
          )
        : 0;

    return {
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      plan: workspace.plan,
      billingCycle: workspace.billingCycle,
      monthlyActiveUsers: {
        used: usage.monthlyActiveUsers,
        current: usage.monthlyActiveUsers,
        max: usage.maxMonthlyActiveUsers,
      },
      aiTokens: {
        used: usage.aiTokensUsed,
        current: usage.aiTokensUsed,
        max: usage.maxAiTokens,
      },
      activeBots: {
        used: totalBots,
        current: totalBots,
        max: usage.maxBots,
      },
      knowledgeStorageMb: {
        used: Math.round(usage.knowledgeStorageBytes / 1048576),
        current: Math.round(usage.knowledgeStorageBytes / 1048576),
        max: Math.round(usage.maxKnowledgeStorageBytes / 1048576),
      },
      webhookCalls: {
        used: usage.webhookCallsCount,
        current: usage.webhookCallsCount,
        max: usage.maxWebhookCalls,
      },
      kpis: {
        totalBots,
        publishedBots,
        draftBots,
        pausedBots,
        totalSessions30d,
        totalHandoffs,
        avgContainmentRate,
        avgCsat,
      },
    };
  }

  /**
   * Upgrades or changes the workspace subscription plan and updates quota limits.
   */
  async upgradePlan(
    user: AuthenticatedUser,
    workspaceIdentifier: string,
    dto: UpgradePlanDto,
  ) {
    const { workspace } = await this.resolveAuthorizedWorkspace(
      user,
      workspaceIdentifier,
      { requireAdmin: true },
    );

    const spec = getPlanQuotaSpec(dto.plan);
    const currentBotsCount = await this.workspaceBotsRepo.countWorkspaceBots(
      workspace.id,
    );

    if (currentBotsCount > spec.maxBots) {
      throw new BadRequestException(
        `Cannot switch to the ${spec.plan} plan (limit: ${spec.maxBots} bots) while this workspace has ${currentBotsCount} active bots. Archive or delete ${
          currentBotsCount - spec.maxBots
        } bot(s) first.`,
      );
    }

    const billingCycle = dto.billingCycle || workspace.billingCycle || 'monthly';
    await this.authRepo.updateWorkspaceRecord(workspace.id, {
      plan: spec.plan,
      billingCycle,
    });

    await this.workspaceBotsRepo.updateWorkspacePlanQuotas(
      workspace.id,
      spec.plan,
    );

    await this.authRepo.recordAuditLog({
      userId: user.id,
      email: user.email,
      event: 'WORKSPACE_PLAN_UPDATED',
      metadata: {
        workspaceId: workspace.id,
        previousPlan: workspace.plan,
        newPlan: spec.plan,
        billingCycle,
      },
    });

    const updatedUsage = await this.getUsage(user, workspace.id);
    return {
      success: true,
      workspaceId: workspace.id,
      plan: spec.plan,
      billingCycle,
      usage: updatedUsage,
    };
  }

  private generateSlug(name: string): string {
    const base =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
        .slice(0, 40) || 'workspace';
    return `${base}-${Date.now().toString(36)}`;
  }
}
