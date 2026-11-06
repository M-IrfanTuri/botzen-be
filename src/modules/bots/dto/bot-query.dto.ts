import { IsOptional, IsString } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class BotQueryDto {
  @ApiPropertyOptional({ example: 'default-workspace' })
  @IsString()
  @IsOptional()
  workspaceId?: string;

  @ApiPropertyOptional({ example: 'support' })
  @IsString()
  @IsOptional()
  search?: string;

  @ApiPropertyOptional({ example: 'CUSTOMER_SUPPORT' })
  @IsString()
  @IsOptional()
  category?: string;

  @ApiPropertyOptional({ example: 'PUBLISHED' })
  @IsString()
  @IsOptional()
  status?: string;
}

