import { IsOptional, IsString } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class PublishFlowDto {
  @ApiPropertyOptional({ example: 'Added fallback edge and Zendesk ticket creation card' })
  @IsString()
  @IsOptional()
  changelog?: string;
}

