import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class AuthConfigService implements OnModuleInit {
  readonly jwtSecret: string;
  readonly jwtRefreshSecret: string;
  readonly jwtIssuer: string;
  readonly jwtAudience: string;
  readonly jwtAccessExpiresIn: string;
  readonly jwtAccessTtlSeconds: number;
  readonly jwtRefreshTtlSeconds: number;
  readonly jwtRefreshRememberTtlSeconds: number;

  readonly bcryptSaltRounds: number;
  readonly passwordPepper: string;

  readonly maxLoginAttempts: number;
  readonly lockoutDurationMs: number;
  readonly resetTokenTtlMs: number;

  readonly rateLimitWindowMs: number;
  readonly rateLimitLoginMax: number;
  readonly rateLimitSignupMax: number;
  readonly rateLimitRefreshMax: number;
  readonly rateLimitResetWindowMs: number;
  readonly rateLimitResetMax: number;

  readonly defaultWorkspacePlan: string;
  readonly defaultWorkspaceRole: string;

  constructor(private readonly configService: ConfigService) {
    this.jwtSecret = this.requireString('JWT_SECRET', 32);
    this.jwtRefreshSecret = this.requireString('JWT_REFRESH_SECRET', 32);
    this.jwtIssuer = this.requireString('JWT_ISSUER', 3);
    this.jwtAudience = this.requireString('JWT_AUDIENCE', 3);
    this.jwtAccessExpiresIn = this.requireString('JWT_ACCESS_EXPIRES_IN', 2);
    this.jwtAccessTtlSeconds = this.requirePositiveInt('JWT_ACCESS_TTL_SECONDS');
    this.jwtRefreshTtlSeconds = this.requirePositiveInt('JWT_REFRESH_TTL_SECONDS');
    this.jwtRefreshRememberTtlSeconds = this.requirePositiveInt(
      'JWT_REFRESH_REMEMBER_TTL_SECONDS',
    );

    this.bcryptSaltRounds = this.requirePositiveInt('BCRYPT_SALT_ROUNDS', 10, 16);
    this.passwordPepper = this.requireString('PASSWORD_PEPPER', 32);

    this.maxLoginAttempts = this.requirePositiveInt('AUTH_MAX_LOGIN_ATTEMPTS', 1, 50);
    this.lockoutDurationMs = this.requirePositiveInt('AUTH_LOCKOUT_DURATION_MS', 1000);
    this.resetTokenTtlMs = this.requirePositiveInt('AUTH_RESET_TOKEN_TTL_MS', 1000);

    this.rateLimitWindowMs = this.requirePositiveInt('AUTH_RATE_LIMIT_WINDOW_MS', 1000);
    this.rateLimitLoginMax = this.requirePositiveInt('AUTH_RATE_LIMIT_LOGIN_MAX', 1);
    this.rateLimitSignupMax = this.requirePositiveInt('AUTH_RATE_LIMIT_SIGNUP_MAX', 1);
    this.rateLimitRefreshMax = this.requirePositiveInt('AUTH_RATE_LIMIT_REFRESH_MAX', 1);
    this.rateLimitResetWindowMs = this.requirePositiveInt(
      'AUTH_RATE_LIMIT_RESET_WINDOW_MS',
      1000,
    );
    this.rateLimitResetMax = this.requirePositiveInt('AUTH_RATE_LIMIT_RESET_MAX', 1);

    this.defaultWorkspacePlan = this.requireString('DEFAULT_WORKSPACE_PLAN', 2);
    this.defaultWorkspaceRole = this.requireString('DEFAULT_WORKSPACE_ROLE', 2);
  }

  onModuleInit() {
    // Validated eagerly in constructor
  }

  private requireString(key: string, minLength = 1): string {
    const raw = this.configService.get<string>(key);
    if (!raw || typeof raw !== 'string' || raw.trim().length < minLength) {
      throw new Error(
        `FATAL CONFIG ERROR: Environment variable "${key}" is required in .env and must be at least ${minLength} characters long.`,
      );
    }
    return raw.trim();
  }

  private requirePositiveInt(key: string, min = 1, max?: number): number {
    const raw = this.configService.get<string>(key);
    const parsed = raw !== undefined ? Number.parseInt(String(raw), 10) : Number.NaN;
    if (!Number.isInteger(parsed) || parsed < min || (max !== undefined && parsed > max)) {
      throw new Error(
        `FATAL CONFIG ERROR: Environment variable "${key}" is required in .env and must be an integer >= ${min}${max !== undefined ? ` and <= ${max}` : ''}.`,
      );
    }
    return parsed;
  }
}

