import {
  IsString,
  IsOptional,
  IsArray,
  IsBoolean,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';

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
}
