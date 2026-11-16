import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthConfigService } from './auth.config';

export interface StoredUser {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  avatarUrl: string | null;
  role: string;
  organization: string;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  lastLoginIp: string | null;
  passwordChangedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredWorkspace {
  id: string;
  name: string;
  slug: string;
  plan: string;
  billingCycle: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredWorkspaceMember {
  id: string;
  workspaceId: string;
  userId: string;
  name?: string;
  email?: string;
  avatarUrl?: string;
  role: 'OWNER' | 'ADMIN' | 'AI_ENGINEER' | 'VIEWER';
  status: string;
  joinedDate: string;
}

export interface StoredAuthSession {
  id: string;
  userId: string;
  refreshTokenHash: string;
  tokenFamily: string;
  userAgent: string | null;
  deviceName: string;
  deviceType: string;
  ipAddress: string | null;
  rememberMe: boolean;
  lastActiveAt: string;
  expiresAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
  createdAt: string;
}

export interface StoredPasswordResetToken {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
  requestedIp: string | null;
  createdAt: string;
}

export interface StoredAuditLog {
  id: string;
  userId: string | null;
  email: string | null;
  event: string;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: Record<string, any> | null;
  createdAt: string;
}

interface AuthVaultState {
  users: StoredUser[];
  workspaces: StoredWorkspace[];
  members: StoredWorkspaceMember[];
  sessions: StoredAuthSession[];
  resetTokens: StoredPasswordResetToken[];
  auditLogs: StoredAuditLog[];
}

@Injectable()
export class AuthRepository implements OnModuleInit {
  private readonly logger = new Logger(AuthRepository.name);
  private readonly vaultFilePath = path.join(process.cwd(), '.data', 'auth-vault.json');
  private vault: AuthVaultState = {
    users: [],
    workspaces: [],
    members: [],
    sessions: [],
    resetTokens: [],
    auditLogs: [],
  };

  constructor(
    private readonly prisma: PrismaService,
    private readonly authConfig: AuthConfigService,
  ) {}

  async onModuleInit() {
    this.loadVaultFromDisk();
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
          users: Array.isArray(parsed.users) ? parsed.users : [],
          workspaces: Array.isArray(parsed.workspaces) ? parsed.workspaces : [],
          members: Array.isArray(parsed.members) ? parsed.members : [],
          sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
          resetTokens: Array.isArray(parsed.resetTokens) ? parsed.resetTokens : [],
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
        };
      }
    } catch (err: any) {
      this.logger.warn(`Could not read auth vault from disk: ${err.message}`);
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
      this.logger.warn(`Failed to persist auth vault: ${err.message}`);
    }
  }

  private get usePrisma(): boolean {
    return this.prisma.isDatabaseConnected;
  }

  async findUserByEmail(email: string): Promise<{
    user: StoredUser;
    workspace: StoredWorkspace | null;
    workspaceRole?: string;
  } | null> {
    const normalized = email.trim().toLowerCase();

    if (this.usePrisma) {
      try {
        const record = await this.prisma.user.findUnique({
          where: { email: normalized },
          include: {
            memberships: {
              include: { workspace: true },
              orderBy: { joinedDate: 'asc' },
              take: 1,
            },
          },
        });
        if (!record) return null;
        const m = record.memberships[0];
        return {
          user: this.mapPrismaUser(record),
          workspace: m?.workspace ? this.mapPrismaWorkspace(m.workspace) : null,
          workspaceRole: m?.role,
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const user = this.vault.users.find((u) => u.email === normalized);
    if (!user) return null;
    const membership = this.vault.members.find((m) => m.userId === user.id);
    const workspace = membership
      ? this.vault.workspaces.find((w) => w.id === membership.workspaceId) || null
      : null;

    return {
      user,
      workspace,
      workspaceRole: membership?.role,
    };
  }

  async findUserById(userId: string): Promise<{
    user: StoredUser;
    workspace: StoredWorkspace | null;
    workspaceRole?: string;
  } | null> {
    if (this.usePrisma) {
      try {
        const record = await this.prisma.user.findUnique({
          where: { id: userId },
          include: {
            memberships: {
              include: { workspace: true },
              orderBy: { joinedDate: 'asc' },
              take: 1,
            },
          },
        });
        if (!record) return null;
        const m = record.memberships[0];
        return {
          user: this.mapPrismaUser(record),
          workspace: m?.workspace ? this.mapPrismaWorkspace(m.workspace) : null,
          workspaceRole: m?.role,
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const user = this.vault.users.find((u) => u.id === userId);
    if (!user) return null;
    const membership = this.vault.members.find((m) => m.userId === user.id);
    const workspace = membership
      ? this.vault.workspaces.find((w) => w.id === membership.workspaceId) || null
      : null;

    return {
      user,
      workspace,
      workspaceRole: membership?.role,
    };
  }

  async createUserWithWorkspace(params: {
    name: string;
    email: string;
    passwordHash: string;
    organization: string;
    slug: string;
    role: string;
    plan: string;
  }): Promise<{ user: StoredUser; workspace: StoredWorkspace }> {
    const nowIso = new Date().toISOString();

    if (this.usePrisma) {
      try {
        const result = await this.prisma.$transaction(async (tx) => {
          const user = await tx.user.create({
            data: {
              name: params.name,
              email: params.email.toLowerCase(),
              passwordHash: params.passwordHash,
              organization: params.organization,
              role: params.role,
              emailVerified: true,
            },
          });

          const workspace = await tx.workspace.create({
            data: {
              name: params.organization,
              slug: params.slug,
              plan: params.plan,
              members: {
                create: {
                  userId: user.id,
                  role: 'OWNER',
                  status: 'Active',
                },
              },
              usage: {
                create: {
                  monthlyActiveUsers: 1,
                  aiTokensUsed: 0,
                  activeBotsCount: 0,
                },
              },
            },
          });

          return {
            user: this.mapPrismaUser(user),
            workspace: this.mapPrismaWorkspace(workspace),
          };
        });
        return result;
      } catch (err: any) {
        if (err?.code === 'P2002') throw err;
        this.prisma.isDatabaseConnected = false;
      }
    }

    const user: StoredUser = {
      id: crypto.randomUUID(),
      email: params.email.toLowerCase(),
      passwordHash: params.passwordHash,
      name: params.name,
      avatarUrl: null,
      role: params.role,
      organization: params.organization,
      emailVerified: true,
      twoFactorEnabled: false,
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: nowIso,
      lastLoginIp: null,
      passwordChangedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const workspace: StoredWorkspace = {
      id: crypto.randomUUID(),
      name: params.organization,
      slug: params.slug,
      plan: params.plan,
      billingCycle: 'monthly',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const member: StoredWorkspaceMember = {
      id: crypto.randomUUID(),
      workspaceId: workspace.id,
      userId: user.id,
      name: user.name,
      email: user.email,
      role: 'OWNER',
      status: 'Active',
      joinedDate: nowIso,
    };

    this.vault.users.push(user);
    this.vault.workspaces.push(workspace);
    this.vault.members.push(member);
    this.persistVaultToDisk();

    return { user, workspace };
  }

  async updateUser(
    userId: string,
    patch: Partial<{
      name: string;
      email: string;
      avatarUrl: string | null;
      organization: string;
      passwordHash: string;
      passwordChangedAt: Date;
      twoFactorEnabled: boolean;
      failedLoginAttempts: number;
      lockedUntil: Date | null;
      lastLoginAt: Date | null;
      lastLoginIp: string | null;
    }>,
  ): Promise<StoredUser | null> {
    if (this.usePrisma) {
      try {
        const updated = await this.prisma.user.update({
          where: { id: userId },
          data: patch,
        });
        return this.mapPrismaUser(updated);
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const idx = this.vault.users.findIndex((u) => u.id === userId);
    if (idx === -1) return null;

    const existing = this.vault.users[idx];
    const updated: StoredUser = {
      ...existing,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.email !== undefined ? { email: patch.email } : {}),
      ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl } : {}),
      ...(patch.organization !== undefined ? { organization: patch.organization } : {}),
      ...(patch.passwordHash !== undefined ? { passwordHash: patch.passwordHash } : {}),
      ...(patch.passwordChangedAt !== undefined
        ? { passwordChangedAt: patch.passwordChangedAt.toISOString() }
        : {}),
      ...(patch.twoFactorEnabled !== undefined
        ? { twoFactorEnabled: patch.twoFactorEnabled }
        : {}),
      ...(patch.failedLoginAttempts !== undefined
        ? { failedLoginAttempts: patch.failedLoginAttempts }
        : {}),
      ...(patch.lockedUntil !== undefined
        ? { lockedUntil: patch.lockedUntil ? patch.lockedUntil.toISOString() : null }
        : {}),
      ...(patch.lastLoginAt !== undefined
        ? { lastLoginAt: patch.lastLoginAt ? patch.lastLoginAt.toISOString() : null }
        : {}),
      ...(patch.lastLoginIp !== undefined ? { lastLoginIp: patch.lastLoginIp } : {}),
      updatedAt: new Date().toISOString(),
    };

    this.vault.users[idx] = updated;
    this.persistVaultToDisk();
    return updated;
  }

  async createSession(data: {
    userId: string;
    refreshTokenHash: string;
    tokenFamily: string;
    userAgent: string | null;
    deviceName: string;
    deviceType: string;
    ipAddress: string | null;
    rememberMe: boolean;
    expiresAt: Date;
  }): Promise<StoredAuthSession> {
    const nowIso = new Date().toISOString();

    if (this.usePrisma) {
      try {
        const created = await this.prisma.authSession.create({
          data: {
            userId: data.userId,
            refreshTokenHash: data.refreshTokenHash,
            tokenFamily: data.tokenFamily,
            userAgent: data.userAgent,
            deviceName: data.deviceName,
            deviceType: data.deviceType,
            ipAddress: data.ipAddress,
            rememberMe: data.rememberMe,
            expiresAt: data.expiresAt,
          },
        });
        return this.mapPrismaSession(created);
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const session: StoredAuthSession = {
      id: crypto.randomUUID(),
      userId: data.userId,
      refreshTokenHash: data.refreshTokenHash,
      tokenFamily: data.tokenFamily,
      userAgent: data.userAgent,
      deviceName: data.deviceName,
      deviceType: data.deviceType,
      ipAddress: data.ipAddress,
      rememberMe: data.rememberMe,
      lastActiveAt: nowIso,
      expiresAt: data.expiresAt.toISOString(),
      revokedAt: null,
      revokedReason: null,
      createdAt: nowIso,
    };

    this.vault.sessions.push(session);
    this.persistVaultToDisk();
    return session;
  }

  async findSessionById(sessionId: string): Promise<StoredAuthSession | null> {
    if (this.usePrisma) {
      try {
        const s = await this.prisma.authSession.findUnique({ where: { id: sessionId } });
        return s ? this.mapPrismaSession(s) : null;
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    return this.vault.sessions.find((s) => s.id === sessionId) || null;
  }

  async findSessionByRefreshTokenHash(hash: string): Promise<StoredAuthSession | null> {
    if (this.usePrisma) {
      try {
        const s = await this.prisma.authSession.findUnique({
          where: { refreshTokenHash: hash },
        });
        return s ? this.mapPrismaSession(s) : null;
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    return this.vault.sessions.find((s) => s.refreshTokenHash === hash) || null;
  }

  async updateSession(
    sessionId: string,
    patch: Partial<{
      refreshTokenHash: string;
      lastActiveAt: Date;
      expiresAt: Date;
      revokedAt: Date | null;
      revokedReason: string | null;
    }>,
  ): Promise<StoredAuthSession | null> {
    if (this.usePrisma) {
      try {
        const updated = await this.prisma.authSession.update({
          where: { id: sessionId },
          data: patch,
        });
        return this.mapPrismaSession(updated);
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const idx = this.vault.sessions.findIndex((s) => s.id === sessionId);
    if (idx === -1) return null;

    const current = this.vault.sessions[idx];
    const updated: StoredAuthSession = {
      ...current,
      ...(patch.refreshTokenHash !== undefined
        ? { refreshTokenHash: patch.refreshTokenHash }
        : {}),
      ...(patch.lastActiveAt !== undefined
        ? { lastActiveAt: patch.lastActiveAt.toISOString() }
        : {}),
      ...(patch.expiresAt !== undefined
        ? { expiresAt: patch.expiresAt.toISOString() }
        : {}),
      ...(patch.revokedAt !== undefined
        ? { revokedAt: patch.revokedAt ? patch.revokedAt.toISOString() : null }
        : {}),
      ...(patch.revokedReason !== undefined ? { revokedReason: patch.revokedReason } : {}),
    };

    this.vault.sessions[idx] = updated;
    this.persistVaultToDisk();
    return updated;
  }

  async revokeTokenFamily(tokenFamily: string, reason: string): Promise<void> {
    const now = new Date();
    if (this.usePrisma) {
      try {
        await this.prisma.authSession.updateMany({
          where: { tokenFamily, revokedAt: null },
          data: { revokedAt: now, revokedReason: reason },
        });
        return;
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const nowIso = now.toISOString();
    for (const s of this.vault.sessions) {
      if (s.tokenFamily === tokenFamily && !s.revokedAt) {
        s.revokedAt = nowIso;
        s.revokedReason = reason;
      }
    }
    this.persistVaultToDisk();
  }

  async revokeUserSessions(
    userId: string,
    reason: string,
    excludeSessionId?: string,
  ): Promise<number> {
    const now = new Date();
    if (this.usePrisma) {
      try {
        const res = await this.prisma.authSession.updateMany({
          where: {
            userId,
            revokedAt: null,
            ...(excludeSessionId ? { id: { not: excludeSessionId } } : {}),
          },
          data: { revokedAt: now, revokedReason: reason },
        });
        return res.count;
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const nowIso = now.toISOString();
    let count = 0;
    for (const s of this.vault.sessions) {
      if (s.userId === userId && !s.revokedAt && s.id !== excludeSessionId) {
        s.revokedAt = nowIso;
        s.revokedReason = reason;
        count++;
      }
    }
    if (count > 0) {
      this.persistVaultToDisk();
    }
    return count;
  }

  async listActiveSessions(userId: string): Promise<StoredAuthSession[]> {
    const now = new Date();
    if (this.usePrisma) {
      try {
        const list = await this.prisma.authSession.findMany({
          where: {
            userId,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          orderBy: { lastActiveAt: 'desc' },
        });
        return list.map((s) => this.mapPrismaSession(s));
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const nowMs = now.getTime();
    return this.vault.sessions
      .filter(
        (s) =>
          s.userId === userId &&
          !s.revokedAt &&
          new Date(s.expiresAt).getTime() > nowMs,
      )
      .sort(
        (a, b) =>
          new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime(),
      );
  }

  async createPasswordResetToken(data: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    requestedIp: string | null;
  }): Promise<StoredPasswordResetToken> {
    const nowIso = new Date().toISOString();
    if (this.usePrisma) {
      try {
        const created = await this.prisma.passwordResetToken.create({
          data: {
            userId: data.userId,
            tokenHash: data.tokenHash,
            expiresAt: data.expiresAt,
            requestedIp: data.requestedIp,
          },
        });
        return {
          id: created.id,
          userId: created.userId,
          tokenHash: created.tokenHash,
          expiresAt: created.expiresAt.toISOString(),
          usedAt: created.usedAt ? created.usedAt.toISOString() : null,
          requestedIp: created.requestedIp,
          createdAt: created.createdAt.toISOString(),
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const token: StoredPasswordResetToken = {
      id: crypto.randomUUID(),
      userId: data.userId,
      tokenHash: data.tokenHash,
      expiresAt: data.expiresAt.toISOString(),
      usedAt: null,
      requestedIp: data.requestedIp,
      createdAt: nowIso,
    };

    this.vault.resetTokens.push(token);
    this.persistVaultToDisk();
    return token;
  }

  async findPasswordResetToken(tokenHash: string): Promise<StoredPasswordResetToken | null> {
    if (this.usePrisma) {
      try {
        const t = await this.prisma.passwordResetToken.findUnique({
          where: { tokenHash },
        });
        if (!t) return null;
        return {
          id: t.id,
          userId: t.userId,
          tokenHash: t.tokenHash,
          expiresAt: t.expiresAt.toISOString(),
          usedAt: t.usedAt ? t.usedAt.toISOString() : null,
          requestedIp: t.requestedIp,
          createdAt: t.createdAt.toISOString(),
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    return this.vault.resetTokens.find((t) => t.tokenHash === tokenHash) || null;
  }

  async markPasswordResetTokenUsed(id: string): Promise<void> {
    const now = new Date();
    if (this.usePrisma) {
      try {
        await this.prisma.passwordResetToken.update({
          where: { id },
          data: { usedAt: now },
        });
        return;
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const target = this.vault.resetTokens.find((t) => t.id === id);
    if (target) {
      target.usedAt = now.toISOString();
      this.persistVaultToDisk();
    }
  }

  async listWorkspaceMembers(workspaceId: string): Promise<
    Array<{
      id: string;
      userId: string;
      name: string;
      email: string;
      avatar: string;
      role: string;
      status: string;
      joinedDate: string;
    }>
  > {
    if (this.usePrisma) {
      try {
        const members = await this.prisma.workspaceMember.findMany({
          where: { workspaceId },
          include: { user: true },
          orderBy: { joinedDate: 'asc' },
        });
        return members.map((m) => ({
          id: m.id,
          userId: m.userId,
          name: m.user.name,
          email: m.user.email,
          avatar: m.user.avatarUrl || '',
          role: this.formatWorkspaceRole(m.role),
          status: m.status,
          joinedDate: m.joinedDate.toISOString().split('T')[0],
        }));
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const members = this.vault.members.filter((m) => m.workspaceId === workspaceId);
    return members.map((m) => {
      const u = this.vault.users.find((usr) => usr.id === m.userId);
      return {
        id: m.id,
        userId: m.userId,
        name: u?.name || m.name || '',
        email: u?.email || m.email || '',
        avatar: u?.avatarUrl || m.avatarUrl || '',
        role: this.formatWorkspaceRole(m.role),
        status: m.status,
        joinedDate: m.joinedDate.split('T')[0],
      };
    });
  }

  async inviteWorkspaceMember(params: {
    workspaceId: string;
    email: string;
    name?: string;
    role: 'Admin' | 'AI Engineer' | 'Viewer';
  }) {
    const dbRole = this.toPrismaWorkspaceRole(params.role);
    const displayName =
      params.name ||
      params.email
        .split('@')[0]
        .replace(/[._-]/g, ' ')
        .replace(/(^\w|\s\w)/g, (m) => m.toUpperCase());

    if (this.usePrisma) {
      try {
        let user = await this.prisma.user.findUnique({
          where: { email: params.email.toLowerCase() },
        });
        if (!user) {
          const tempHash = await bcrypt.hash(
            crypto.randomBytes(32).toString('hex'),
            this.authConfig.bcryptSaltRounds,
          );
          user = await this.prisma.user.create({
            data: {
              email: params.email.toLowerCase(),
              name: displayName,
              passwordHash: tempHash,
              role: params.role,
              emailVerified: false,
            },
          });
        }

        const member = await this.prisma.workspaceMember.upsert({
          where: {
            workspaceId_userId: {
              workspaceId: params.workspaceId,
              userId: user.id,
            },
          },
          update: {
            role: dbRole,
          },
          create: {
            workspaceId: params.workspaceId,
            userId: user.id,
            role: dbRole,
            status: 'Pending Invite',
          },
          include: { user: true },
        });

        return {
          id: member.id,
          userId: member.userId,
          name: member.user.name,
          email: member.user.email,
          avatar: member.user.avatarUrl || '',
          role: this.formatWorkspaceRole(member.role),
          status: member.status,
          joinedDate: member.joinedDate.toISOString().split('T')[0],
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const nowIso = new Date().toISOString();
    let user = this.vault.users.find((u) => u.email === params.email.toLowerCase());
    if (!user) {
      const tempHash = await bcrypt.hash(
        crypto.randomBytes(32).toString('hex'),
        this.authConfig.bcryptSaltRounds,
      );
      user = {
        id: crypto.randomUUID(),
        email: params.email.toLowerCase(),
        passwordHash: tempHash,
        name: displayName,
        avatarUrl: null,
        role: params.role,
        organization: '',
        emailVerified: false,
        twoFactorEnabled: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        lastLoginIp: null,
        passwordChangedAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      this.vault.users.push(user);
    }

    let member = this.vault.members.find(
      (m) => m.workspaceId === params.workspaceId && m.userId === user!.id,
    );
    if (member) {
      member.role = dbRole;
    } else {
      member = {
        id: crypto.randomUUID(),
        workspaceId: params.workspaceId,
        userId: user.id,
        name: user.name,
        email: user.email,
        avatarUrl: user.avatarUrl || undefined,
        role: dbRole,
        status: 'Pending Invite',
        joinedDate: nowIso,
      };
      this.vault.members.push(member);
    }

    this.persistVaultToDisk();
    return {
      id: member.id,
      userId: member.userId,
      name: user.name,
      email: user.email,
      avatar: user.avatarUrl || '',
      role: this.formatWorkspaceRole(member.role),
      status: member.status,
      joinedDate: member.joinedDate.split('T')[0],
    };
  }

  async updateWorkspaceMemberRole(
    memberId: string,
    role: 'Admin' | 'AI Engineer' | 'Viewer',
    workspaceId?: string,
  ): Promise<{ id: string; role: string; isOwner?: boolean } | null> {
    const dbRole = this.toPrismaWorkspaceRole(role);

    if (this.usePrisma) {
      try {
        const existing = await this.prisma.workspaceMember.findUnique({
          where: { id: memberId },
        });
        if (!existing || (workspaceId && existing.workspaceId !== workspaceId)) {
          return null;
        }
        if (existing.role === 'OWNER') {
          return { id: existing.id, role: 'Owner', isOwner: true };
        }
        const updated = await this.prisma.workspaceMember.update({
          where: { id: memberId },
          data: { role: dbRole },
        });
        return {
          id: updated.id,
          role: this.formatWorkspaceRole(updated.role),
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const member = this.vault.members.find(
      (m) => m.id === memberId && (!workspaceId || m.workspaceId === workspaceId),
    );
    if (!member) return null;
    if (member.role === 'OWNER') {
      return { id: member.id, role: 'Owner', isOwner: true };
    }
    member.role = dbRole;
    this.persistVaultToDisk();
    return {
      id: member.id,
      role: this.formatWorkspaceRole(member.role),
    };
  }

  async removeWorkspaceMember(
    memberId: string,
    workspaceId?: string,
  ): Promise<{ removed: boolean; isOwner?: boolean }> {
    if (this.usePrisma) {
      try {
        const existing = await this.prisma.workspaceMember.findUnique({
          where: { id: memberId },
        });
        if (!existing || (workspaceId && existing.workspaceId !== workspaceId)) {
          return { removed: false };
        }
        if (existing.role === 'OWNER') return { removed: false, isOwner: true };
        await this.prisma.workspaceMember.delete({ where: { id: memberId } });
        return { removed: true };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const idx = this.vault.members.findIndex(
      (m) => m.id === memberId && (!workspaceId || m.workspaceId === workspaceId),
    );
    if (idx === -1) return { removed: false };
    if (this.vault.members[idx].role === 'OWNER') {
      return { removed: false, isOwner: true };
    }
    this.vault.members.splice(idx, 1);
    this.persistVaultToDisk();
    return { removed: true };
  }

  async listUserWorkspaces(userId: string): Promise<
    Array<{
      workspace: StoredWorkspace;
      role: string;
      rawRole: 'OWNER' | 'ADMIN' | 'AI_ENGINEER' | 'VIEWER';
      membersCount: number;
    }>
  > {
    if (this.usePrisma) {
      try {
        const memberships = await this.prisma.workspaceMember.findMany({
          where: { userId },
          include: {
            workspace: {
              include: {
                _count: { select: { members: true } },
              },
            },
          },
          orderBy: { joinedDate: 'asc' },
        });
        return memberships.map((m) => ({
          workspace: this.mapPrismaWorkspace(m.workspace),
          role: this.formatWorkspaceRole(m.role),
          rawRole: m.role as 'OWNER' | 'ADMIN' | 'AI_ENGINEER' | 'VIEWER',
          membersCount: m.workspace._count?.members ?? 1,
        }));
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const userMemberships = this.vault.members.filter((m) => m.userId === userId);
    const results: Array<{
      workspace: StoredWorkspace;
      role: string;
      rawRole: 'OWNER' | 'ADMIN' | 'AI_ENGINEER' | 'VIEWER';
      membersCount: number;
    }> = [];

    for (const m of userMemberships) {
      const ws = this.vault.workspaces.find((w) => w.id === m.workspaceId);
      if (ws) {
        const membersCount = this.vault.members.filter(
          (mem) => mem.workspaceId === ws.id,
        ).length;
        results.push({
          workspace: ws,
          role: this.formatWorkspaceRole(m.role),
          rawRole: m.role,
          membersCount: Math.max(1, membersCount),
        });
      }
    }

    return results;
  }

  async getWorkspaceById(workspaceId: string): Promise<StoredWorkspace | null> {
    if (this.usePrisma) {
      try {
        const ws = await this.prisma.workspace.findUnique({
          where: { id: workspaceId },
        });
        return ws ? this.mapPrismaWorkspace(ws) : null;
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    return this.vault.workspaces.find((w) => w.id === workspaceId) || null;
  }

  async getWorkspaceMembership(
    workspaceId: string,
    userId: string,
  ): Promise<{
    workspace: StoredWorkspace;
    member: StoredWorkspaceMember;
    formattedRole: string;
  } | null> {
    if (this.usePrisma) {
      try {
        const m = await this.prisma.workspaceMember.findUnique({
          where: {
            workspaceId_userId: { workspaceId, userId },
          },
          include: { workspace: true, user: true },
        });
        if (!m || !m.workspace) return null;
        return {
          workspace: this.mapPrismaWorkspace(m.workspace),
          member: {
            id: m.id,
            workspaceId: m.workspaceId,
            userId: m.userId,
            name: m.user?.name,
            email: m.user?.email,
            role: m.role as 'OWNER' | 'ADMIN' | 'AI_ENGINEER' | 'VIEWER',
            status: m.status,
            joinedDate: m.joinedDate.toISOString(),
          },
          formattedRole: this.formatWorkspaceRole(m.role),
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const ws = this.vault.workspaces.find((w) => w.id === workspaceId);
    if (!ws) return null;
    const member = this.vault.members.find(
      (m) => m.workspaceId === workspaceId && m.userId === userId,
    );
    if (!member) return null;

    return {
      workspace: ws,
      member,
      formattedRole: this.formatWorkspaceRole(member.role),
    };
  }

  async createWorkspaceForUser(params: {
    userId: string;
    name: string;
    slug: string;
    plan: string;
    billingCycle: string;
    maxMonthlyActiveUsers: number;
    maxAiTokens: number;
    maxBots: number;
    maxKnowledgeStorageBytes: bigint;
    maxWebhookCalls: number;
  }): Promise<{ workspace: StoredWorkspace; role: string }> {
    const nowIso = new Date().toISOString();

    if (this.usePrisma) {
      try {
        const created = await this.prisma.workspace.create({
          data: {
            name: params.name,
            slug: params.slug,
            plan: params.plan,
            billingCycle: params.billingCycle,
            members: {
              create: {
                userId: params.userId,
                role: 'OWNER',
                status: 'Active',
              },
            },
            usage: {
              create: {
                monthlyActiveUsers: 1,
                maxMonthlyActiveUsers: params.maxMonthlyActiveUsers,
                aiTokensUsed: 0,
                maxAiTokens: params.maxAiTokens,
                activeBotsCount: 0,
                maxBots: params.maxBots,
                knowledgeStorageBytes: BigInt(0),
                maxKnowledgeStorageBytes: params.maxKnowledgeStorageBytes,
                webhookCallsCount: 0,
                maxWebhookCalls: params.maxWebhookCalls,
              },
            },
          },
        });
        return {
          workspace: this.mapPrismaWorkspace(created),
          role: 'Owner',
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const user = this.vault.users.find((u) => u.id === params.userId);
    const workspace: StoredWorkspace = {
      id: crypto.randomUUID(),
      name: params.name,
      slug: params.slug,
      plan: params.plan,
      billingCycle: params.billingCycle,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const member: StoredWorkspaceMember = {
      id: crypto.randomUUID(),
      workspaceId: workspace.id,
      userId: params.userId,
      name: user?.name,
      email: user?.email,
      avatarUrl: user?.avatarUrl || undefined,
      role: 'OWNER',
      status: 'Active',
      joinedDate: nowIso,
    };

    this.vault.workspaces.push(workspace);
    this.vault.members.push(member);
    this.persistVaultToDisk();

    return { workspace, role: 'Owner' };
  }

  async updateWorkspaceRecord(
    workspaceId: string,
    patch: Partial<{
      name: string;
      slug: string;
      plan: string;
      billingCycle: string;
    }>,
  ): Promise<StoredWorkspace | null> {
    if (this.usePrisma) {
      try {
        const updated = await this.prisma.workspace.update({
          where: { id: workspaceId },
          data: patch,
        });
        return this.mapPrismaWorkspace(updated);
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const idx = this.vault.workspaces.findIndex((w) => w.id === workspaceId);
    if (idx === -1) return null;

    const current = this.vault.workspaces[idx];
    const updated: StoredWorkspace = {
      ...current,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.slug !== undefined ? { slug: patch.slug } : {}),
      ...(patch.plan !== undefined ? { plan: patch.plan } : {}),
      ...(patch.billingCycle !== undefined ? { billingCycle: patch.billingCycle } : {}),
      updatedAt: new Date().toISOString(),
    };

    this.vault.workspaces[idx] = updated;
    this.persistVaultToDisk();
    return updated;
  }

  async deleteWorkspaceRecord(workspaceId: string): Promise<boolean> {
    if (this.usePrisma) {
      try {
        await this.prisma.workspace.delete({
          where: { id: workspaceId },
        });
        return true;
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const beforeLen = this.vault.workspaces.length;
    this.vault.workspaces = this.vault.workspaces.filter((w) => w.id !== workspaceId);
    this.vault.members = this.vault.members.filter((m) => m.workspaceId !== workspaceId);
    if (this.vault.workspaces.length !== beforeLen) {
      this.persistVaultToDisk();
      return true;
    }
    return false;
  }

  async deleteUserAndOwnedWorkspaces(userId: string): Promise<void> {
    if (this.usePrisma) {
      try {
        await this.prisma.$transaction(async (tx) => {
          const ownedMemberships = await tx.workspaceMember.findMany({
            where: { userId, role: 'OWNER' },
          });
          const workspaceIds = ownedMemberships.map((m) => m.workspaceId);
          if (workspaceIds.length > 0) {
            await tx.workspace.deleteMany({
              where: { id: { in: workspaceIds } },
            });
          }
          await tx.user.delete({ where: { id: userId } });
        });
        return;
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const ownedWsIds = this.vault.members
      .filter((m) => m.userId === userId && m.role === 'OWNER')
      .map((m) => m.workspaceId);

    this.vault.workspaces = this.vault.workspaces.filter((w) => !ownedWsIds.includes(w.id));
    this.vault.members = this.vault.members.filter(
      (m) => m.userId !== userId && !ownedWsIds.includes(m.workspaceId),
    );
    this.vault.sessions = this.vault.sessions.filter((s) => s.userId !== userId);
    this.vault.resetTokens = this.vault.resetTokens.filter((t) => t.userId !== userId);
    this.vault.users = this.vault.users.filter((u) => u.id !== userId);
    this.persistVaultToDisk();
  }

  async recordAuditLog(entry: {
    userId?: string | null;
    email?: string | null;
    event: string;
    ipAddress?: string | null;
    userAgent?: string | null;
    metadata?: Record<string, any> | null;
  }): Promise<void> {
    if (this.usePrisma) {
      try {
        await this.prisma.authAuditLog.create({
          data: {
            userId: entry.userId || null,
            email: entry.email || null,
            event: entry.event,
            ipAddress: entry.ipAddress || null,
            userAgent: entry.userAgent || null,
            metadata: entry.metadata || undefined,
          },
        });
        return;
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    this.vault.auditLogs.push({
      id: crypto.randomUUID(),
      userId: entry.userId || null,
      email: entry.email || null,
      event: entry.event,
      ipAddress: entry.ipAddress || null,
      userAgent: entry.userAgent || null,
      metadata: entry.metadata || null,
      createdAt: new Date().toISOString(),
    });

    if (this.vault.auditLogs.length > 500) {
      this.vault.auditLogs = this.vault.auditLogs.slice(-500);
    }
    this.persistVaultToDisk();
  }

  async listAuditLogs(userId: string, limit = 15): Promise<StoredAuditLog[]> {
    const take = Math.max(1, Math.min(limit, 50));

    if (this.usePrisma) {
      try {
        const logs = await this.prisma.authAuditLog.findMany({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take,
        });
        return logs.map((l) => ({
          id: l.id,
          userId: l.userId,
          email: l.email,
          event: l.event,
          ipAddress: l.ipAddress,
          userAgent: l.userAgent,
          metadata: (l.metadata as Record<string, any> | null) || null,
          createdAt: l.createdAt.toISOString(),
        }));
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    return this.vault.auditLogs
      .filter((l) => l.userId === userId)
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )
      .slice(0, take);
  }

  private formatWorkspaceRole(role: string): string {
    switch (role) {
      case 'OWNER':
        return 'Owner';
      case 'ADMIN':
        return 'Admin';
      case 'AI_ENGINEER':
        return 'AI Engineer';
      case 'VIEWER':
        return 'Viewer';
      default:
        return role;
    }
  }

  private toPrismaWorkspaceRole(
    role: 'Admin' | 'AI Engineer' | 'Viewer',
  ): 'ADMIN' | 'AI_ENGINEER' | 'VIEWER' {
    switch (role) {
      case 'Admin':
        return 'ADMIN';
      case 'Viewer':
        return 'VIEWER';
      default:
        return 'AI_ENGINEER';
    }
  }

  private mapPrismaUser(record: any): StoredUser {
    return {
      id: record.id,
      email: record.email,
      passwordHash: record.passwordHash,
      name: record.name,
      avatarUrl: record.avatarUrl,
      role: record.role,
      organization: record.organization || '',
      emailVerified: Boolean(record.emailVerified),
      twoFactorEnabled: Boolean(record.twoFactorEnabled),
      failedLoginAttempts: record.failedLoginAttempts ?? 0,
      lockedUntil: record.lockedUntil ? record.lockedUntil.toISOString() : null,
      lastLoginAt: record.lastLoginAt ? record.lastLoginAt.toISOString() : null,
      lastLoginIp: record.lastLoginIp || null,
      passwordChangedAt: record.passwordChangedAt
        ? record.passwordChangedAt.toISOString()
        : record.createdAt.toISOString(),
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private mapPrismaWorkspace(record: any): StoredWorkspace {
    return {
      id: record.id,
      name: record.name,
      slug: record.slug,
      plan: record.plan,
      billingCycle: record.billingCycle,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private mapPrismaSession(record: any): StoredAuthSession {
    return {
      id: record.id,
      userId: record.userId,
      refreshTokenHash: record.refreshTokenHash,
      tokenFamily: record.tokenFamily,
      userAgent: record.userAgent,
      deviceName: record.deviceName,
      deviceType: record.deviceType,
      ipAddress: record.ipAddress,
      rememberMe: record.rememberMe,
      lastActiveAt: record.lastActiveAt.toISOString(),
      expiresAt: record.expiresAt.toISOString(),
      revokedAt: record.revokedAt ? record.revokedAt.toISOString() : null,
      revokedReason: record.revokedReason || null,
      createdAt: record.createdAt.toISOString(),
    };
  }
}
