import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthConfigService } from '../auth.config';

export const AUTH_RATE_LIMIT_KEY = 'auth_rate_limit_profile';

export type AuthRateLimitProfile = 'login' | 'signup' | 'refresh' | 'reset';

export const AuthRateLimit = (profile: AuthRateLimitProfile) =>
  SetMetadata(AUTH_RATE_LIMIT_KEY, profile);

interface RateBucket {
  timestamps: number[];
}

@Injectable()
export class AuthRateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, RateBucket>();

  constructor(
    private readonly reflector: Reflector,
    private readonly authConfig: AuthConfigService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const profile =
      this.reflector.getAllAndOverride<AuthRateLimitProfile>(AUTH_RATE_LIMIT_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) || 'login';

    const { maxRequests, windowMs } = this.resolveProfileLimits(profile);

    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();

    const forwarded = request.headers?.['x-forwarded-for'];
    const clientIp =
      (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : null) ||
      request.ip ||
      request.socket?.remoteAddress ||
      'unknown-ip';

    const bucketKey = `auth:${profile}:${clientIp}`;
    const now = Date.now();
    const windowStart = now - windowMs;

    let bucket = this.buckets.get(bucketKey);
    if (!bucket) {
      bucket = { timestamps: [] };
      this.buckets.set(bucketKey, bucket);
    }

    bucket.timestamps = bucket.timestamps.filter((ts) => ts > windowStart);

    const remaining = Math.max(0, maxRequests - bucket.timestamps.length - 1);
    const oldestInWindow = bucket.timestamps[0] || now;
    const resetEpochSeconds = Math.ceil((oldestInWindow + windowMs) / 1000);

    if (response?.setHeader) {
      response.setHeader('X-RateLimit-Limit', String(maxRequests));
      response.setHeader('X-RateLimit-Remaining', String(remaining));
      response.setHeader('X-RateLimit-Reset', String(resetEpochSeconds));
    }

    if (bucket.timestamps.length >= maxRequests) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldestInWindow + windowMs - now) / 1000),
      );
      if (response?.setHeader) {
        response.setHeader('Retry-After', String(retryAfterSeconds));
      }
      throw new HttpException(
        `Rate limit exceeded. Please wait ${retryAfterSeconds} seconds before trying again.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    bucket.timestamps.push(now);

    if (this.buckets.size > 5000) {
      for (const [k, v] of this.buckets.entries()) {
        if (v.timestamps.every((ts) => ts <= windowStart)) {
          this.buckets.delete(k);
        }
      }
    }

    return true;
  }

  private resolveProfileLimits(profile: AuthRateLimitProfile): {
    maxRequests: number;
    windowMs: number;
  } {
    switch (profile) {
      case 'signup':
        return {
          maxRequests: this.authConfig.rateLimitSignupMax,
          windowMs: this.authConfig.rateLimitWindowMs,
        };
      case 'refresh':
        return {
          maxRequests: this.authConfig.rateLimitRefreshMax,
          windowMs: this.authConfig.rateLimitWindowMs,
        };
      case 'reset':
        return {
          maxRequests: this.authConfig.rateLimitResetMax,
          windowMs: this.authConfig.rateLimitResetWindowMs,
        };
      case 'login':
      default:
        return {
          maxRequests: this.authConfig.rateLimitLoginMax,
          windowMs: this.authConfig.rateLimitWindowMs,
        };
    }
  }
}
