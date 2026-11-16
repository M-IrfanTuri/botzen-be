import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { AuthConfigService } from './auth.config';
import { AuthRepository, StoredUser, StoredWorkspace } from './auth.repository';
import { SignupDto } from './dto/signup.dto';
import { LoginDto } from './dto/login.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import {
  ChangePasswordDto,
  DeleteAccountDto,
  ForgotPasswordDto,
  InviteTeamMemberDto,
  RefreshTokenDto,
  ResetPasswordDto,
  Toggle2FaDto,
  UpdateTeamMemberRoleDto,
} from './dto/auth-security.dto';

export { SignupDto, LoginDto, UpdateProfileDto };

export interface RequestMetadata {
  ipAddress: string | null;
  userAgent: string | null;
}

@Injectable()
export class AuthService implements OnModuleInit {
  private timingProtectionHash = '';

  constructor(
    private readonly repo: AuthRepository,
    private readonly jwtService: JwtService,
    private readonly authConfig: AuthConfigService,
  ) {}

  async onModuleInit() {
    // Dynamically derive a timing-defense bcrypt hash using the configured .env salt rounds and pepper
    const randomSeed = crypto.randomBytes(32).toString('hex');
    this.timingProtectionHash = await this.hashPassword(randomSeed);
  }

  async signup(dto: SignupDto, meta: RequestMetadata) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.repo.findUserByEmail(email);
    if (existing) {
      throw new ConflictException('An account with this email address already exists');
    }

    const passwordHash = await this.hashPassword(dto.password);
    const orgName = (dto.organization || `${dto.name.trim()}'s Workspace`).trim();
    const baseSlug = orgName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
    const slug = `${baseSlug || 'workspace'}-${crypto.randomBytes(4).toString('hex')}`;

    const { user, workspace } = await this.repo.createUserWithWorkspace({
      name: dto.name.trim(),
      email,
      passwordHash,
      organization: orgName,
      slug,
      role: this.authConfig.defaultWorkspaceRole,
      plan: this.authConfig.defaultWorkspacePlan,
    });

    await this.repo.recordAuditLog({
      userId: user.id,
      email: user.email,
      event: 'SIGNUP',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { workspaceId: workspace.id, organization: orgName },
    });

    return this.issueSessionTokens(user, workspace, Boolean(dto.rememberMe), meta);
  }

  async login(dto: LoginDto, meta: RequestMetadata) {
    const email = dto.email.trim().toLowerCase();
    const found = await this.repo.findUserByEmail(email);

    if (!found) {
      // Constant-time comparison against dynamically generated bcrypt hash to prevent timing enumeration
      await this.verifyPassword(dto.password, this.timingProtectionHash);
      await this.repo.recordAuditLog({
        email,
        event: 'LOGIN_FAILED_UNKNOWN_EMAIL',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    const { user, workspace } = found;

    // Enforce account lockout policy from .env
    if (user.lockedUntil) {
      const lockExpiry = new Date(user.lockedUntil).getTime();
      const now = Date.now();
      if (lockExpiry > now) {
        const remainingMinutes = Math.max(1, Math.ceil((lockExpiry - now) / 60_000));
        throw new HttpException(
          `Account is temporarily locked due to failed login attempts. Try again in ${remainingMinutes} minute(s).`,
          HttpStatus.LOCKED,
        );
      }
    }

    const isPasswordValid = await this.verifyPassword(dto.password, user.passwordHash);
    if (!isPasswordValid) {
      const attempts = (user.failedLoginAttempts || 0) + 1;
      const shouldLock = attempts >= this.authConfig.maxLoginAttempts;
      const lockedUntil = shouldLock
        ? new Date(Date.now() + this.authConfig.lockoutDurationMs)
        : null;

      await this.repo.updateUser(user.id, {
        failedLoginAttempts: attempts,
        lockedUntil,
      });

      await this.repo.recordAuditLog({
        userId: user.id,
        email: user.email,
        event: shouldLock ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED_BAD_PASSWORD',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { attempts, locked: shouldLock },
      });

      if (shouldLock) {
        const lockoutMinutes = Math.ceil(this.authConfig.lockoutDurationMs / 60_000);
        throw new HttpException(
          `Account locked for ${lockoutMinutes} minutes after ${this.authConfig.maxLoginAttempts} failed login attempts.`,
          HttpStatus.LOCKED,
        );
      }

      const attemptsRemaining = this.authConfig.maxLoginAttempts - attempts;
      throw new UnauthorizedException(
        attemptsRemaining <= 2
          ? `Invalid email or password (${attemptsRemaining} attempt${attemptsRemaining === 1 ? '' : 's'} remaining before lockout)`
          : 'Invalid email or password',
      );
    }

    const updatedUser =
      (await this.repo.updateUser(user.id, {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        lastLoginIp: meta.ipAddress,
      })) || user;

    await this.repo.recordAuditLog({
      userId: user.id,
      email: user.email,
      event: 'LOGIN_SUCCESS',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.issueSessionTokens(updatedUser, workspace, Boolean(dto.rememberMe), meta);
  }

  async refreshSession(dto: RefreshTokenDto, meta: RequestMetadata) {
    const rawToken = dto.refreshToken?.trim();
    if (!rawToken) {
      throw new UnauthorizedException('Refresh token is required');
    }

    const tokenHash = this.hmacRefreshToken(rawToken);
    const session = await this.repo.findSessionByRefreshTokenHash(tokenHash);

    if (!session) {
      throw new UnauthorizedException('Invalid or unrecognized refresh token');
    }

    if (session.revokedAt) {
      await this.repo.revokeTokenFamily(
        session.tokenFamily,
        'Compromised token family: revoked refresh token reuse detected',
      );
      await this.repo.recordAuditLog({
        userId: session.userId,
        event: 'TOKEN_REUSE_DETECTED',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { sessionId: session.id, tokenFamily: session.tokenFamily },
      });
      throw new UnauthorizedException(
        'Security alert: refresh token reuse detected. All sessions in this family have been revoked.',
      );
    }

    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      await this.repo.updateSession(session.id, {
        revokedAt: new Date(),
        revokedReason: 'Refresh token expired',
      });
      throw new UnauthorizedException('Session has expired. Please sign in again.');
    }

    const foundUser = await this.repo.findUserById(session.userId);
    if (!foundUser) {
      throw new UnauthorizedException('User account no longer exists');
    }

    const nextRefreshToken = this.generateRawRefreshToken();
    const nextRefreshHash = this.hmacRefreshToken(nextRefreshToken);
    const ttlSeconds = session.rememberMe
      ? this.authConfig.jwtRefreshRememberTtlSeconds
      : this.authConfig.jwtRefreshTtlSeconds;
    const nextExpiresAt = new Date(Date.now() + ttlSeconds * 1000);

    await this.repo.updateSession(session.id, {
      refreshTokenHash: nextRefreshHash,
      lastActiveAt: new Date(),
      expiresAt: nextExpiresAt,
    });

    const accessToken = this.signAccessToken(
      foundUser.user,
      session.id,
      foundUser.workspace?.id,
    );

    return {
      token: accessToken,
      accessToken,
      refreshToken: nextRefreshToken,
      expiresIn: this.authConfig.jwtAccessTtlSeconds,
      user: this.serializeUser(foundUser.user, foundUser.workspace),
    };
  }

  async logout(userId: string, sessionId?: string, refreshToken?: string) {
    if (sessionId) {
      await this.repo.updateSession(sessionId, {
        revokedAt: new Date(),
        revokedReason: 'User logged out',
      });
    } else if (refreshToken) {
      const hash = this.hmacRefreshToken(refreshToken);
      const session = await this.repo.findSessionByRefreshTokenHash(hash);
      if (session && session.userId === userId) {
        await this.repo.updateSession(session.id, {
          revokedAt: new Date(),
          revokedReason: 'User logged out',
        });
      }
    }

    await this.repo.recordAuditLog({
      userId,
      event: 'LOGOUT',
      metadata: { sessionId },
    });

    return { success: true, message: 'Signed out and session revoked' };
  }

  async logoutAllOtherSessions(userId: string, currentSessionId?: string) {
    const revokedCount = await this.repo.revokeUserSessions(
      userId,
      'Revoked by user via Security Settings',
      currentSessionId,
    );

    await this.repo.recordAuditLog({
      userId,
      event: 'LOGOUT_ALL_OTHER_SESSIONS',
      metadata: { revokedCount, keptSessionId: currentSessionId },
    });

    return {
      success: true,
      revokedCount,
      message: `Revoked ${revokedCount} other active session(s).`,
    };
  }

  async getSessions(userId: string, currentSessionId?: string) {
    const sessions = await this.repo.listActiveSessions(userId);
    return sessions.map((s) => ({
      id: s.id,
      deviceName: s.deviceName,
      deviceType: s.deviceType,
      ipAddress: s.ipAddress || 'Unknown IP',
      lastActiveAt: s.lastActiveAt,
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
      isCurrent: Boolean(currentSessionId && s.id === currentSessionId),
    }));
  }

  async getAuditLogs(userId: string, limit = 15) {
    const logs = await this.repo.listAuditLogs(userId, limit);
    return logs.map((l) => ({
      id: l.id,
      event: l.event,
      ipAddress: l.ipAddress || 'Unknown IP',
      deviceName: this.parseUserAgent(l.userAgent).deviceName,
      createdAt: l.createdAt,
    }));
  }

  async revokeSession(userId: string, targetSessionId: string) {
    const session = await this.repo.findSessionById(targetSessionId);
    if (!session || session.userId !== userId) {
      throw new NotFoundException('Session not found');
    }

    await this.repo.updateSession(targetSessionId, {
      revokedAt: new Date(),
      revokedReason: 'Revoked manually by user',
    });

    await this.repo.recordAuditLog({
      userId,
      event: 'SESSION_REVOKED',
      metadata: { targetSessionId },
    });

    return { success: true, id: targetSessionId };
  }

  async getMe(userId: string) {
    const found = await this.repo.findUserById(userId);
    if (!found) {
      throw new UnauthorizedException('User session not found');
    }
    return this.serializeUser(found.user, found.workspace);
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const found = await this.repo.findUserById(userId);
    if (!found) {
      throw new UnauthorizedException('User not found');
    }

    if (dto.email && dto.email.toLowerCase() !== found.user.email.toLowerCase()) {
      const emailTaken = await this.repo.findUserByEmail(dto.email);
      if (emailTaken && emailTaken.user.id !== userId) {
        throw new ConflictException('Email address is already in use by another account');
      }
    }

    const updated = await this.repo.updateUser(userId, {
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.email !== undefined ? { email: dto.email.toLowerCase() } : {}),
      ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl } : {}),
      ...(dto.organization !== undefined ? { organization: dto.organization } : {}),
    });

    if (!updated) {
      throw new NotFoundException('Unable to update user profile');
    }

    return this.serializeUser(updated, found.workspace);
  }

  async changePassword(
    userId: string,
    currentSessionId: string | undefined,
    dto: ChangePasswordDto,
    meta: RequestMetadata,
  ) {
    const found = await this.repo.findUserById(userId);
    if (!found) {
      throw new UnauthorizedException('User account not found');
    }

    const isCurrentValid = await this.verifyPassword(
      dto.currentPassword,
      found.user.passwordHash,
    );
    if (!isCurrentValid) {
      await this.repo.recordAuditLog({
        userId,
        email: found.user.email,
        event: 'PASSWORD_CHANGE_FAILED',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException('Current password is incorrect');
    }

    const isSamePassword = await this.verifyPassword(
      dto.newPassword,
      found.user.passwordHash,
    );
    if (isSamePassword) {
      throw new BadRequestException(
        'New password must be different from your current password',
      );
    }

    const newPasswordHash = await this.hashPassword(dto.newPassword);
    await this.repo.updateUser(userId, {
      passwordHash: newPasswordHash,
      passwordChangedAt: new Date(),
    });

    const revokedSessions = await this.repo.revokeUserSessions(
      userId,
      'Password changed',
      currentSessionId,
    );

    await this.repo.recordAuditLog({
      userId,
      email: found.user.email,
      event: 'PASSWORD_CHANGED',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { revokedSessions },
    });

    return {
      success: true,
      revokedSessions,
      message: 'Password updated successfully. All other devices have been signed out.',
    };
  }

  async forgotPassword(dto: ForgotPasswordDto, meta: RequestMetadata) {
    const email = dto.email.trim().toLowerCase();
    const found = await this.repo.findUserByEmail(email);
    const expiresInMinutes = Math.ceil(this.authConfig.resetTokenTtlMs / 60_000);

    if (!found) {
      await this.repo.recordAuditLog({
        email,
        event: 'PASSWORD_RESET_REQUESTED_UNKNOWN_EMAIL',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      return {
        success: true,
        message:
          'If an account exists for that email address, password reset instructions have been issued.',
        expiresInMinutes,
      };
    }

    const rawResetToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = this.hmacRefreshToken(rawResetToken);
    const expiresAt = new Date(Date.now() + this.authConfig.resetTokenTtlMs);

    await this.repo.createPasswordResetToken({
      userId: found.user.id,
      tokenHash,
      expiresAt,
      requestedIp: meta.ipAddress,
    });

    await this.repo.recordAuditLog({
      userId: found.user.id,
      email: found.user.email,
      event: 'PASSWORD_RESET_REQUESTED',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      success: true,
      message:
        'If an account exists for that email address, password reset instructions have been issued.',
      expiresInMinutes,
    };
  }

  async resetPassword(dto: ResetPasswordDto, meta: RequestMetadata) {
    const tokenHash = this.hmacRefreshToken(dto.token.trim());
    const resetRecord = await this.repo.findPasswordResetToken(tokenHash);

    if (!resetRecord) {
      throw new BadRequestException('Invalid or expired password reset token');
    }

    if (resetRecord.usedAt) {
      throw new BadRequestException('This password reset token has already been used');
    }

    if (new Date(resetRecord.expiresAt).getTime() <= Date.now()) {
      throw new BadRequestException(
        'Password reset token has expired. Please request a new one.',
      );
    }

    const found = await this.repo.findUserById(resetRecord.userId);
    if (!found) {
      throw new NotFoundException('Account associated with this token no longer exists');
    }

    const passwordHash = await this.hashPassword(dto.newPassword);
    await this.repo.updateUser(found.user.id, {
      passwordHash,
      passwordChangedAt: new Date(),
      failedLoginAttempts: 0,
      lockedUntil: null,
    });

    await this.repo.markPasswordResetTokenUsed(resetRecord.id);
    await this.repo.revokeUserSessions(found.user.id, 'Password reset completed');

    await this.repo.recordAuditLog({
      userId: found.user.id,
      email: found.user.email,
      event: 'PASSWORD_RESET_COMPLETED',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      success: true,
      message: 'Your password has been reset. You can now sign in with your new password.',
    };
  }

  async toggleTwoFactor(userId: string, dto: Toggle2FaDto) {
    const updated = await this.repo.updateUser(userId, {
      twoFactorEnabled: dto.enabled,
    });
    if (!updated) {
      throw new NotFoundException('User not found');
    }

    await this.repo.recordAuditLog({
      userId,
      email: updated.email,
      event: dto.enabled ? '2FA_ENABLED' : '2FA_DISABLED',
    });

    return {
      success: true,
      twoFactorEnabled: updated.twoFactorEnabled,
    };
  }

  async getTeamMembers(userId: string, requestedWorkspaceId?: string) {
    const found = await this.repo.findUserById(userId);
    if (!found) {
      throw new UnauthorizedException('User not found');
    }
    const workspaceId = requestedWorkspaceId || found.workspace?.id;
    if (!workspaceId) {
      return [];
    }
    return this.repo.listWorkspaceMembers(workspaceId);
  }

  async inviteTeamMember(userId: string, dto: InviteTeamMemberDto) {
    const found = await this.repo.findUserById(userId);
    if (!found) {
      throw new UnauthorizedException('User not found');
    }

    if (
      found.workspaceRole &&
      found.workspaceRole !== 'OWNER' &&
      found.workspaceRole !== 'ADMIN'
    ) {
      throw new ForbiddenException('Only Workspace Owners and Admins can invite team members');
    }

    const workspaceId = dto.workspaceId || found.workspace?.id;
    if (!workspaceId) {
      throw new BadRequestException('Active workspace is required to invite team members');
    }

    const member = await this.repo.inviteWorkspaceMember({
      workspaceId,
      email: dto.email,
      name: dto.name,
      role: dto.role,
    });

    await this.repo.recordAuditLog({
      userId,
      email: found.user.email,
      event: 'TEAM_MEMBER_INVITED',
      metadata: { invitedEmail: dto.email, role: dto.role, workspaceId },
    });

    return member;
  }

  async updateTeamMemberRole(
    userId: string,
    memberId: string,
    dto: UpdateTeamMemberRoleDto,
    workspaceId?: string,
  ) {
    const found = await this.repo.findUserById(userId);
    if (!found) {
      throw new UnauthorizedException('User not found');
    }

    const targetWorkspaceId = workspaceId || found.workspace?.id;
    if (!targetWorkspaceId) {
      throw new ForbiddenException('No active workspace found');
    }

    if (
      found.workspaceRole &&
      found.workspaceRole !== 'OWNER' &&
      found.workspaceRole !== 'ADMIN'
    ) {
      throw new ForbiddenException('Only Workspace Owners and Admins can change member roles');
    }

    const res = await this.repo.updateWorkspaceMemberRole(
      memberId,
      dto.role,
      targetWorkspaceId,
    );
    if (!res) {
      throw new NotFoundException('Team member not found');
    }
    if (res.isOwner) {
      throw new ForbiddenException('Cannot modify the role of the primary Workspace Owner');
    }

    await this.repo.recordAuditLog({
      userId,
      event: 'TEAM_MEMBER_ROLE_UPDATED',
      metadata: { memberId, newRole: dto.role, workspaceId: targetWorkspaceId },
    });

    return res;
  }

  async removeTeamMember(userId: string, memberId: string, workspaceId?: string) {
    const found = await this.repo.findUserById(userId);
    if (!found) {
      throw new UnauthorizedException('User not found');
    }

    const targetWorkspaceId = workspaceId || found.workspace?.id;
    if (!targetWorkspaceId) {
      throw new ForbiddenException('No active workspace found');
    }

    if (
      found.workspaceRole &&
      found.workspaceRole !== 'OWNER' &&
      found.workspaceRole !== 'ADMIN'
    ) {
      throw new ForbiddenException('Only Workspace Owners and Admins can remove team members');
    }

    const res = await this.repo.removeWorkspaceMember(memberId, targetWorkspaceId);
    if (res.isOwner) {
      throw new ForbiddenException('Cannot remove the primary Workspace Owner');
    }
    if (!res.removed) {
      throw new NotFoundException('Team member not found');
    }

    await this.repo.recordAuditLog({
      userId,
      event: 'TEAM_MEMBER_REMOVED',
      metadata: { memberId, workspaceId: targetWorkspaceId },
    });

    return { success: true, id: memberId };
  }

  async deleteAccount(userId: string, dto: DeleteAccountDto, meta: RequestMetadata) {
    const found = await this.repo.findUserById(userId);
    if (!found) {
      throw new UnauthorizedException('User account not found');
    }

    const valid = await this.verifyPassword(dto.password, found.user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Incorrect password confirmation');
    }

    await this.repo.recordAuditLog({
      userId,
      email: found.user.email,
      event: 'ACCOUNT_DELETED',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    await this.repo.deleteUserAndOwnedWorkspaces(userId);

    return {
      success: true,
      message: 'Account and owned workspaces permanently deleted.',
    };
  }

  async validateJwtSession(payload: {
    sub: string;
    sid?: string;
    iat?: number;
  }) {
    const found = await this.repo.findUserById(payload.sub);
    if (!found) {
      throw new UnauthorizedException('User account no longer exists');
    }

    if (payload.sid) {
      const session = await this.repo.findSessionById(payload.sid);
      if (!session || session.revokedAt) {
        throw new UnauthorizedException('Session has been revoked or signed out');
      }
      if (new Date(session.expiresAt).getTime() <= Date.now()) {
        throw new UnauthorizedException('Session has expired');
      }
    }

    return {
      id: found.user.id,
      email: found.user.email,
      name: found.user.name,
      role: found.user.role,
      organization: found.user.organization,
      activeWorkspaceId: found.workspace?.id,
      sessionId: payload.sid,
    };
  }

  private async hashPassword(plainPassword: string): Promise<string> {
    const peppered = this.pepperPassword(plainPassword);
    return bcrypt.hash(peppered, this.authConfig.bcryptSaltRounds);
  }

  private async verifyPassword(
    plainPassword: string,
    storedHash: string,
  ): Promise<boolean> {
    const peppered = this.pepperPassword(plainPassword);
    return bcrypt.compare(peppered, storedHash);
  }

  private pepperPassword(plainPassword: string): string {
    return crypto
      .createHmac('sha256', this.authConfig.passwordPepper)
      .update(plainPassword)
      .digest('hex');
  }

  private hmacRefreshToken(rawToken: string): string {
    return crypto
      .createHmac('sha256', this.authConfig.jwtRefreshSecret)
      .update(rawToken)
      .digest('hex');
  }

  private async issueSessionTokens(
    user: StoredUser,
    workspace: StoredWorkspace | null,
    rememberMe: boolean,
    meta: RequestMetadata,
  ) {
    const rawRefreshToken = this.generateRawRefreshToken();
    const refreshTokenHash = this.hmacRefreshToken(rawRefreshToken);
    const tokenFamily = crypto.randomUUID();
    const ttlSeconds = rememberMe
      ? this.authConfig.jwtRefreshRememberTtlSeconds
      : this.authConfig.jwtRefreshTtlSeconds;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    const { deviceName, deviceType } = this.parseUserAgent(meta.userAgent);

    const session = await this.repo.createSession({
      userId: user.id,
      refreshTokenHash,
      tokenFamily,
      userAgent: meta.userAgent,
      deviceName,
      deviceType,
      ipAddress: meta.ipAddress,
      rememberMe,
      expiresAt,
    });

    const accessToken = this.signAccessToken(user, session.id, workspace?.id);

    return {
      token: accessToken,
      accessToken,
      refreshToken: rawRefreshToken,
      expiresIn: this.authConfig.jwtAccessTtlSeconds,
      session: {
        id: session.id,
        deviceName: session.deviceName,
        deviceType: session.deviceType,
        expiresAt: session.expiresAt,
      },
      user: this.serializeUser(user, workspace),
    };
  }

  private signAccessToken(
    user: StoredUser,
    sessionId: string,
    workspaceId?: string,
  ): string {
    return this.jwtService.sign(
      {
        sub: user.id,
        email: user.email,
        sid: sessionId,
        role: user.role,
        workspaceId,
        type: 'access',
      },
      {
        secret: this.authConfig.jwtSecret,
        issuer: this.authConfig.jwtIssuer,
        audience: this.authConfig.jwtAudience,
        expiresIn: this.authConfig.jwtAccessExpiresIn as any,
      },
    );
  }

  private generateRawRefreshToken(): string {
    return `rt_${crypto.randomBytes(48).toString('hex')}`;
  }

  private parseUserAgent(ua: string | null): {
    deviceName: string;
    deviceType: 'desktop' | 'mobile';
  } {
    if (!ua) {
      return { deviceName: 'Web Client • Browser', deviceType: 'desktop' };
    }

    const isMobile = /iPhone|iPad|iPod|Android|Mobile/i.test(ua);
    let os = 'Desktop OS';
    if (/Windows NT/i.test(ua)) os = 'Windows PC';
    else if (/Mac OS X/i.test(ua) && !/iPhone|iPad/i.test(ua)) os = 'macOS';
    else if (/iPhone/i.test(ua)) os = 'Apple iPhone';
    else if (/iPad/i.test(ua)) os = 'Apple iPad';
    else if (/Android/i.test(ua)) os = 'Android Device';
    else if (/Linux/i.test(ua)) os = 'Linux Workstation';

    let browser = 'Browser';
    if (/Edg\//i.test(ua)) browser = 'Edge';
    else if (/Chrome\//i.test(ua)) browser = 'Chrome';
    else if (/Firefox\//i.test(ua)) browser = 'Firefox';
    else if (/Safari\//i.test(ua)) browser = 'Safari';

    return {
      deviceName: `${os} • ${browser}`,
      deviceType: isMobile ? 'mobile' : 'desktop',
    };
  }

  private serializeUser(user: StoredUser, workspace: StoredWorkspace | null) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      avatar: user.avatarUrl || '',
      role: user.role,
      organization: user.organization,
      plan: workspace?.plan || this.authConfig.defaultWorkspacePlan,
      workspaceId: workspace?.id,
      twoFactorEnabled: user.twoFactorEnabled,
      emailVerified: user.emailVerified,
      createdAt: user.createdAt.split('T')[0],
    };
  }
}
