import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class TestKeyDto {
  @ApiPropertyOptional({ example: 'sk-proj-xxxxxx' })
  @IsString()
  @IsOptional()
  apiKey?: string;

  @ApiPropertyOptional({ example: 'gpt-4o-mini' })
  @IsString()
  @IsOptional()
  model?: string;

  @ApiPropertyOptional({ example: 'workspace-uuid' })
  @IsString()
  @IsOptional()
  workspaceId?: string;
}

