import { IsEnum, IsOptional, IsString } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { BotCategoryEnum } from './create-bot.dto';

export enum BotStatusEnum {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
  PAUSED = 'PAUSED',
}

export class UpdateBotDto {
  @ApiPropertyOptional({ example: 'Customer Support Bot Pro' })
  @IsString()
  @IsOptional()
  name?: string;

  @ApiPropertyOptional({ example: 'Updated bot description' })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiPropertyOptional({ enum: BotStatusEnum, example: BotStatusEnum.PUBLISHED })
  @IsEnum(BotStatusEnum)
  @IsOptional()
  status?: BotStatusEnum;

  @ApiPropertyOptional({ enum: BotCategoryEnum })
  @IsEnum(BotCategoryEnum)
  @IsOptional()
  category?: BotCategoryEnum;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  avatarColor?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  avatarIcon?: string;
}

