import { IsBoolean, IsNotEmpty, IsNumber, IsOptional, IsString } from 'class-validator';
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

  @ApiPropertyOptional({ example: '' })
  @IsString()
  @IsOptional()
  botAvatar?: string;

  @ApiPropertyOptional({ example: 'Next-Gen Autonomous Agent' })
  @IsString()
  @IsOptional()
  botTagline?: string;

  @ApiPropertyOptional({ example: 'Hello! How can I help you today?' })
  @IsString()
  @IsOptional()
  greetingMessage?: string;

  @ApiPropertyOptional({ example: 'Type a message...' })
  @IsString()
  @IsOptional()
  composerPlaceholder?: string;

  @ApiPropertyOptional({ example: 'dark' })
  @IsString()
  @IsOptional()
  themeMode?: string;

  @ApiPropertyOptional({ example: '#a53231' })
  @IsString()
  @IsOptional()
  primaryColor?: string;

  @ApiPropertyOptional({ example: '#a53231' })
  @IsString()
  @IsOptional()
  userBubbleColor?: string;

  @ApiPropertyOptional({ example: '#18181b' })
  @IsString()
  @IsOptional()
  botBubbleColor?: string;

  @ApiPropertyOptional({ example: 'rounded-2xl' })
  @IsString()
  @IsOptional()
  borderRadius?: string;

  @ApiPropertyOptional({ example: 'Inter' })
  @IsString()
  @IsOptional()
  fontFamily?: string;

  @ApiPropertyOptional({ example: '14px' })
  @IsString()
  @IsOptional()
  fontSize?: string;

  @ApiPropertyOptional({ example: '' })
  @IsString()
  @IsOptional()
  headerBackground?: string;

  @ApiPropertyOptional({ example: 400 })
  @IsNumber()
  @IsOptional()
  windowWidth?: number;

  @ApiPropertyOptional({ example: 640 })
  @IsNumber()
  @IsOptional()
  windowHeight?: number;

  @ApiPropertyOptional({ example: 'bottom-right' })
  @IsString()
  @IsOptional()
  launcherPosition?: string;

  @ApiPropertyOptional({ example: 'pill' })
  @IsString()
  @IsOptional()
  launcherStyle?: string;

  @ApiPropertyOptional({ example: 'Chat with AI' })
  @IsString()
  @IsOptional()
  launcherLabel?: string;

  @ApiPropertyOptional({ example: true })
  @IsBoolean()
  @IsOptional()
  showUnreadBadge?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsBoolean()
  @IsOptional()
  soundEffects?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsBoolean()
  @IsOptional()
  enableVoiceInput?: boolean;

  @ApiPropertyOptional({ example: '' })
  @IsString()
  @IsOptional()
  customCss?: string;
}

