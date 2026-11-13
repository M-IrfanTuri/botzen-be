import { IsArray, IsNotEmpty, IsOptional, IsString } from 'class-validator';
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

  @ApiProperty({ type: [Object], example: [] })
  @IsArray()
  nodes: any[];

  @ApiProperty({ type: [Object], example: [] })
  @IsArray()
  edges: any[];

  @ApiProperty({ type: [Object], example: [] })
  @IsArray()
  variables: any[];

  @ApiPropertyOptional({ example: { x: 0, y: 0, zoom: 1 } })
  @IsOptional()
  viewport?: any;
}

