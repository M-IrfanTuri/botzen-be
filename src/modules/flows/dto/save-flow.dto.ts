import { IsArray, IsNotEmpty, IsObject, IsOptional, IsString } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SaveFlowDto {
  @ApiPropertyOptional({ example: 'flow-uuid' })
  @IsString()
  @IsOptional()
  id?: string;

  @ApiProperty({ example: 'bot-support-id' })
  @IsString()
  @IsNotEmpty()
  botId: string;

  @ApiProperty({ example: 'Main Qualification Flow' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({ example: 'Handles triage and conditional Zendesk routing' })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiPropertyOptional({ example: 'You are an intelligent AgentOS AI assistant...' })
  @IsString()
  @IsOptional()
  instructions?: string;

  @ApiProperty({ type: [Object], example: [] })
  @IsArray()
  @IsObject({ each: true })
  @Type(() => Object)
  nodes: Record<string, any>[];

  @ApiProperty({ type: [Object], example: [] })
  @IsArray()
  @IsObject({ each: true })
  @Type(() => Object)
  edges: Record<string, any>[];

  @ApiProperty({ type: [Object], example: [] })
  @IsArray()
  @IsObject({ each: true })
  @Type(() => Object)
  variables: Record<string, any>[];

  @ApiPropertyOptional({ type: [Object], example: [] })
  @IsArray()
  @IsOptional()
  @IsObject({ each: true })
  @Type(() => Object)
  duplicateNodes?: Record<string, any>[];

  @ApiPropertyOptional({ example: { x: 0, y: 0, zoom: 1 } })
  @IsObject()
  @IsOptional()
  @Type(() => Object)
  viewport?: { x: number; y: number; zoom: number };
}

