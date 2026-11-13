import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsIn,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';

export class CreateWorkspaceDto {
  @IsString()
  @IsNotEmpty({ message: 'Workspace name is required' })
  @MinLength(2, { message: 'Workspace name must be at least 2 characters' })
  @MaxLength(80, { message: 'Workspace name cannot exceed 80 characters' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name: string;

  @IsOptional()
  @IsString()
  @IsIn(['Starter', 'Pro Growth', 'Enterprise Scale'])
  plan?: string;

  @IsOptional()
  @IsString()
  @IsIn(['monthly', 'yearly'])
  billingCycle?: 'monthly' | 'yearly';
}

export class UpdateWorkspaceDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'Workspace name must be at least 2 characters' })
  @MaxLength(80, { message: 'Workspace name cannot exceed 80 characters' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name?: string;

  @IsOptional()
  @IsString()
  @IsIn(['monthly', 'yearly'])
  billingCycle?: 'monthly' | 'yearly';
}
