import { IsString, IsNotEmpty, IsOptional, IsIn } from 'class-validator';

export class UpgradePlanDto {
  @IsString()
  @IsNotEmpty()
  @IsIn(['Starter', 'Pro Growth', 'Enterprise Scale'])
  plan: 'Starter' | 'Pro Growth' | 'Enterprise Scale';

  @IsOptional()
  @IsString()
  @IsIn(['monthly', 'yearly'])
  billingCycle?: 'monthly' | 'yearly';
}
