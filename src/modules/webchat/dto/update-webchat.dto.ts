import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateWebchatDto {
  @ApiProperty({ example: 'bot-support-id' })
  @IsString()
  @IsNotEmpty()
  botId: string;

  @ApiPropertyOptional({ example: 'Support Assistant' })
  @IsString()
  @IsOptional()
  botName?: string;

  @ApiPropertyOptional({ example: '#a53231' })
  @IsString()
  @IsOptional()
  primaryColor?: string;

  @ApiPropertyOptional({ example: 'dark' })
  @IsString()
  @IsOptional()
  themeMode?: string;

  @ApiPropertyOptional({ example: 'Hello! How can I help you today?' })
  @IsString()
  @IsOptional()
  greetingMessage?: string;
}

