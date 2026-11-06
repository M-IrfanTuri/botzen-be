import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class UpgradePlanDto {
  @ApiProperty({ enum: ['Starter', 'Pro Growth', 'Enterprise Scale'], example: 'Pro Growth' })
  @IsIn(['Starter', 'Pro Growth', 'Enterprise Scale'])
  @IsNotEmpty()
  plan: string;

  @ApiPropertyOptional({ enum: ['monthly', 'yearly'], example: 'monthly' })
  @IsIn(['monthly', 'yearly'])
  @IsOptional()
  billingCycle?: string;
}

