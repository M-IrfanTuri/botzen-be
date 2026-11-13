import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthConfigService } from './auth.config';
import { AuthController } from './auth.controller';
import { AuthRepository } from './auth.repository';
import { AuthService } from './auth.service';
import { AuthRateLimitGuard } from './guards/auth-rate-limit.guard';
import { JwtStrategy } from './jwt.strategy';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => {
        const secret = configService.get<string>('JWT_SECRET');
        const expiresIn = configService.get<string>('JWT_ACCESS_EXPIRES_IN');
        const issuer = configService.get<string>('JWT_ISSUER');
        const audience = configService.get<string>('JWT_AUDIENCE');

        if (!secret || !expiresIn || !issuer || !audience) {
          throw new Error(
            'FATAL: JWT_SECRET, JWT_ACCESS_EXPIRES_IN, JWT_ISSUER, and JWT_AUDIENCE must be configured in .env',
          );
        }

        return {
          secret,
          signOptions: {
            expiresIn: expiresIn as any,
            issuer,
            audience,
          },
        };
      },
      inject: [ConfigService],
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthConfigService,
    AuthRepository,
    AuthService,
    JwtStrategy,
    AuthRateLimitGuard,
  ],
  exports: [AuthConfigService, AuthService, AuthRepository, JwtModule, PassportModule],
})
export class AuthModule {}
