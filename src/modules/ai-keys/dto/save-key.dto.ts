import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SaveKeyDto {
  @ApiPropertyOptional({ example: 'default-workspace' })
  @IsString()
  @IsOptional()
  workspaceId?: string;

  @ApiProperty({ example: 'openai', description: 'Provider name: openai, anthropic, gemini, groq, custom' })
  @IsString()
  @IsNotEmpty()
  provider: string;

  @ApiProperty({ example: 'sk-proj-xxxxxx', description: 'Raw API key to be encrypted' })
  @IsString()
  @IsNotEmpty()
  apiKey: string;

  @ApiPropertyOptional({ example: 'org-12345' })
  @IsString()
  @IsOptional()
  organizationId?: string;

  @ApiPropertyOptional({ example: 'https://api.openai.com/v1' })
  @IsString()
  @IsOptional()
  baseUrl?: string;

  @ApiPropertyOptional({ example: 'gpt-4o-mini' })
  @IsString()
  @IsOptional()
  selectedModel?: string;
}

