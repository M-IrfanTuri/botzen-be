import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export enum BotCategoryEnum {
  CUSTOMER_SUPPORT = 'CUSTOMER_SUPPORT',
  SALES_AND_LEADS = 'SALES_AND_LEADS',
  INTERNAL_OPS = 'INTERNAL_OPS',
  ECOMMERCE = 'ECOMMERCE',
  AI_ASSISTANT = 'AI_ASSISTANT',
}

export class CreateBotDto {
  @ApiPropertyOptional({ example: 'default-workspace' })
  @IsString()
  @IsOptional()
  workspaceId?: string;

  @ApiProperty({ example: 'Customer Support Agent' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({ example: 'Autonomous tier-1 support agent with real-time live agent handoff.' })
  @IsString()
  @IsNotEmpty()
  description: string;

  @ApiProperty({ enum: BotCategoryEnum, example: BotCategoryEnum.CUSTOMER_SUPPORT })
  @IsEnum(BotCategoryEnum)
  category: BotCategoryEnum;

  @ApiPropertyOptional({ example: 'from-[#a53231] to-[#8a2828]' })
  @IsString()
  @IsOptional()
  avatarColor?: string;

  @ApiPropertyOptional({ example: 'Headphones' })
  @IsString()
  @IsOptional()
  avatarIcon?: string;

  @ApiPropertyOptional({ example: 'tpl-customer-support' })
  @IsString()
  @IsOptional()
  templateId?: string;
}

