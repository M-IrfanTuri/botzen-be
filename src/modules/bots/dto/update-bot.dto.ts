import {
  IsString,
  IsOptional,
  IsArray,
  IsBoolean,
  IsNumber,
  IsObject,
  IsIn,
  ValidateNested,
  MaxLength,
  MinLength,
  Min,
  Max,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

export class BotSettingsDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  defaultProvider?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  personaTone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  safetyGuardrails?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(1440)
  sessionTimeoutMinutes?: number;
}

export class CreateKnowledgeDocDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name!: string;

  @IsIn(['file', 'url', 'text'])
  sourceType!: 'file' | 'url' | 'text';

  @IsOptional()
  @IsString()
  @MaxLength(50)
  size?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50000)
  contentSnippet?: string;
}

export class ExtractKnowledgeUrlDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  url!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name?: string;
}

export class UpsertBotIntegrationDto {
  @IsOptional()
  @IsBoolean()
  isInstalled?: boolean;

  @IsOptional()
  @IsBoolean()
  isConnected?: boolean;

  @IsOptional()
  @IsObject()
  configValues?: Record<string, any>;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  webhookUrl?: string;
}

export class UpdateBotDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Agent name must be at least 2 characters' })
  @MaxLength(80, { message: 'Agent name cannot exceed 80 characters' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  description?: string;

  @IsOptional()
  @IsString()
  status?: string; // 'Published' | 'Draft' | 'Paused' | 'PUBLISHED' | 'DRAFT' | 'PAUSED'

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  avatarColor?: string;

  @IsOptional()
  @IsString()
  avatarIcon?: string;

  @IsOptional()
  @IsString()
  version?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  channels?: string[];

  @IsOptional()
  @IsBoolean()
  isAutonomous?: boolean;

  @IsOptional()
  @IsString()
  instructions?: string;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => BotSettingsDto)
  settings?: BotSettingsDto;
}
