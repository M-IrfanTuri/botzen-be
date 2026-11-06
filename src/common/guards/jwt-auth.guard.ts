import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  private readonly logger = new Logger(JwtAuthGuard.name);

  constructor(
    private reflector: Reflector,
    private configService: ConfigService,
  ) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers?.authorization;

    if (!authHeader) {
      const nodeEnv = this.configService.get<string>('NODE_ENV') || 'development';
      const requireAuth = this.configService.get<string>('REQUIRE_AUTH') === 'true';

      if (nodeEnv !== 'production' && !requireAuth) {
        // Safe development fallback when running in local development mode
        request.user = {
          id: 'demo-user',
          email: 'developer@agentos.internal',
          name: 'AgentOS Developer',
          role: 'Workspace Owner',
          activeWorkspaceId: 'default-workspace',
        };
        return true;
      }

      throw new UnauthorizedException('Authorization Bearer token is required');
    }

    return super.canActivate(context);
  }
}
