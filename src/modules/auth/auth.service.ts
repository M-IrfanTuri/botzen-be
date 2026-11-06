import { Injectable, UnauthorizedException, ConflictException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../../prisma/prisma.service';
import { SignupDto } from './dto/signup.dto';
import { LoginDto } from './dto/login.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';

export { SignupDto, LoginDto, UpdateProfileDto };

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
  ) {}

  async signup(dto: SignupDto) {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
    });
    if (existing) {
      throw new ConflictException('User with this email already exists');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const orgName = dto.organization || `${dto.name}'s Organization`;
    const slug = orgName.toLowerCase().replace(/[^a-z0-9]/g, '-') + '-' + Math.floor(Math.random() * 1000);

    // Create user, default workspace, and membership transactionally
    const result = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: dto.name,
          email: dto.email.toLowerCase(),
          passwordHash,
          organization: orgName,
          role: 'Workspace Owner',
        },
      });

      const workspace = await tx.workspace.create({
        data: {
          name: orgName,
          slug,
          plan: 'Pro Growth',
          members: {
            create: {
              userId: user.id,
              role: 'OWNER',
              status: 'Active',
            },
          },
          usage: {
            create: {
              monthlyActiveUsers: 0,
              aiTokensUsed: 0,
              activeBotsCount: 0,
            },
          },
        },
      });

      return { user, workspace };
    });

    const token = this.generateToken(result.user.id, result.user.email);
    return {
      token,
      user: {
        id: result.user.id,
        name: result.user.name,
        email: result.user.email,
        avatar: result.user.avatarUrl || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=160&q=80',
        role: result.user.role,
        organization: result.user.organization,
        plan: result.workspace.plan,
        workspaceId: result.workspace.id,
        createdAt: result.user.createdAt.toISOString().split('T')[0],
      },
    };
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
      include: {
        memberships: {
          include: { workspace: true },
          take: 1,
        },
      },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const isMatch = await bcrypt.compare(dto.password, user.passwordHash);
    if (!isMatch) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const token = this.generateToken(user.id, user.email);
    const workspace = user.memberships[0]?.workspace;

    return {
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        avatar: user.avatarUrl || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=160&q=80',
        role: user.role,
        organization: user.organization || 'Easezen Solutions',
        plan: workspace?.plan || 'Pro Growth',
        workspaceId: workspace?.id,
        createdAt: user.createdAt.toISOString().split('T')[0],
      },
    };
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        memberships: {
          include: { workspace: true },
          take: 1,
        },
      },
    });

    if (!user) throw new UnauthorizedException('User session not found');

    const workspace = user.memberships[0]?.workspace;
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      avatar: user.avatarUrl || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=160&q=80',
      role: user.role,
      organization: user.organization || 'Easezen Solutions',
      plan: workspace?.plan || 'Pro Growth',
      workspaceId: workspace?.id,
      createdAt: user.createdAt.toISOString().split('T')[0],
    };
  }

  async updateProfile(userId: string, patch: { name?: string; avatarUrl?: string; organization?: string }) {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: patch,
    });
    return updated;
  }

  async getTeamMembers(workspaceId: string) {
    const members = await this.prisma.workspaceMember.findMany({
      where: { workspaceId },
      include: { user: true },
      orderBy: { joinedDate: 'asc' },
    });

    return members.map((m) => ({
      id: m.id,
      name: m.user.name,
      email: m.user.email,
      avatar: m.user.avatarUrl || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=160&q=80',
      role: m.role,
      status: m.status,
      joinedDate: m.joinedDate.toISOString().split('T')[0],
    }));
  }

  private generateToken(userId: string, email: string): string {
    return this.jwtService.sign({ sub: userId, email });
  }
}

