import { IsOptional, IsString, IsIn } from 'class-validator';

export class BotQueryDto {
  @IsOptional()
  @IsString()
  workspaceId?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  channel?: string;

  @IsOptional()
  @IsString()
  @IsIn(['edited', 'traffic', 'csat', 'name'])
  sortBy?: 'edited' | 'traffic' | 'csat' | 'name';
}
