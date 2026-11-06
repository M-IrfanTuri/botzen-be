import { IsNotEmpty, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CopilotFlowDto {
  @ApiProperty({ example: 'Create an e-commerce order return flow with tracking lookup' })
  @IsString()
  @IsNotEmpty()
  prompt: string;
}

