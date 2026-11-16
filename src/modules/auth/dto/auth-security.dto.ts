import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { STRONG_PASSWORD_MESSAGE, STRONG_PASSWORD_REGEX } from "./signup.dto";

export class RefreshTokenDto {
  @ApiProperty({
    description: "Opaque refresh token issued during login or signup",
  })
  @IsString()
  @IsNotEmpty({ message: "Refresh token is required" })
  refreshToken: string;
}

export class ForgotPasswordDto {
  @ApiProperty({ example: "alex.rivera@agentos.com" })
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: "Please provide a valid email address" })
  @IsNotEmpty({ message: "Email address is required" })
  @MaxLength(254)
  email: string;
}

export class ResetPasswordDto {
  @ApiProperty({ description: "Password reset token" })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: "Reset token is required" })
  token: string;

  @ApiProperty({ example: "NewSecurePass#2026!" })
  @IsString()
  @MinLength(8, { message: "Password must be at least 8 characters long" })
  @MaxLength(128)
  @Matches(STRONG_PASSWORD_REGEX, { message: STRONG_PASSWORD_MESSAGE })
  newPassword: string;
}

export class ChangePasswordDto {
  @ApiProperty({ example: "OldSecurePass#2026!" })
  @IsString()
  @IsNotEmpty({ message: "Current password is required" })
  @MaxLength(128)
  currentPassword: string;

  @ApiProperty({ example: "NewSecurePass#2026!" })
  @IsString()
  @MinLength(8, { message: "New password must be at least 8 characters long" })
  @MaxLength(128)
  @Matches(STRONG_PASSWORD_REGEX, { message: STRONG_PASSWORD_MESSAGE })
  newPassword: string;
}

export class Toggle2FaDto {
  @ApiProperty({ example: true })
  @IsBoolean()
  enabled: boolean;
}

export class InviteTeamMemberDto {
  @ApiProperty({ example: "colleague@agentos.com" })
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: "Please provide a valid email address" })
  @IsNotEmpty()
  @MaxLength(254)
  email: string;

  @ApiPropertyOptional({ example: "Jordan Lee" })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @IsOptional()
  @MaxLength(80)
  name?: string;

  @ApiProperty({
    enum: ["Admin", "AI Engineer", "Viewer"],
    default: "AI Engineer",
  })
  @IsString()
  @IsIn(["Admin", "AI Engineer", "Viewer"])
  role: "Admin" | "AI Engineer" | "Viewer";

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  workspaceId?: string;
}

export class UpdateTeamMemberRoleDto {
  @ApiProperty({ enum: ["Admin", "AI Engineer", "Viewer"] })
  @IsString()
  @IsIn(["Admin", "AI Engineer", "Viewer"])
  role: "Admin" | "AI Engineer" | "Viewer";
}

export class DeleteAccountDto {
  @ApiProperty({
    example: "DELETE",
    description: "Must be exactly DELETE to confirm permanent account removal",
  })
  @IsString()
  @IsIn(["DELETE"], {
    message: "Please type DELETE to confirm permanent account deletion",
  })
  confirmation: string;

  @ApiProperty({
    description: "Current password verification",
  })
  @IsString()
  @IsNotEmpty({ message: "Current password is required to delete your account" })
  password: string;
}
