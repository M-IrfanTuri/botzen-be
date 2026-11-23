import { IsObject, IsOptional, IsString } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class DuplicateNodeDto {
  @ApiPropertyOptional({ description: 'ID of the node in the flow to duplicate', example: 'node-start' })
  @IsString()
  @IsOptional()
  nodeId?: string;

  @ApiPropertyOptional({ description: 'Full node object to duplicate if sending from client' })
  @IsObject()
  @IsOptional()
  node?: Record<string, any>;

  @ApiPropertyOptional({ description: 'Optional target position for the duplicated node', example: { x: 300, y: 200 } })
  @IsObject()
  @IsOptional()
  position?: { x: number; y: number };

  @ApiPropertyOptional({ description: 'Optional custom label/name for the duplicated node', example: 'Autonomous (Duplicate)' })
  @IsString()
  @IsOptional()
  label?: string;
}
