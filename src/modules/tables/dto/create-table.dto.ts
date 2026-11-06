import { IsArray, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateTableDto {
  @ApiProperty({ example: 'bot-support-id' })
  @IsString()
  @IsNotEmpty()
  botId: string;

  @ApiProperty({ example: 'Customers' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({ example: 'Stores customer contact information and tier' })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiProperty({
    example: [
      { id: 'col-1', name: 'Email', key: 'email', type: 'string', required: true },
      { id: 'col-2', name: 'Plan', key: 'plan', type: 'string', required: false },
    ],
  })
  @IsArray()
  columns: any[];
}

