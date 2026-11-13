import {
  IsBoolean,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { Transform } from "class-transformer";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export const STRONG_PASSWORD_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,128}$/;
export const STRONG_PASSWORD_MESSAGE =
  "Password must be 8–128 characters and include at least one uppercase letter, one lowercase letter, one number, and one special character";

export class SignupDto {
  @ApiProperty({ example: "Alex Rivera", description: "Full name of the user" })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: "Full name is required" })
  @MinLength(2, { message: "Full name must be at least 2 characters" })
  @MaxLength(80, { message: "Full name cannot exceed 80 characters" })
  name: string;

  @ApiProperty({
    example: "alex.rivera@easezensolutions.com",
    description: "User corporate email",
  })
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: "Please provide a valid work email address" })
  @IsNotEmpty({ message: "Email address is required" })
  @MaxLength(254)
  email: string;

  @ApiProperty({
    example: "SecurePass#2026!",
    minLength: 8,
    description: "Strong password (uppercase, lowercase, number, special char)",
  })
  @IsString()
  @MinLength(8, { message: "Password must be at least 8 characters long" })
  @MaxLength(128, { message: "Password cannot exceed 128 characters" })
  @Matches(STRONG_PASSWORD_REGEX, { message: STRONG_PASSWORD_MESSAGE })
  password: string;

  @ApiPropertyOptional({
    example: "Easezen Solutions",
    description: "Organization or workspace name",
  })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @IsOptional()
  @MaxLength(100)
  organization?: string;

  @ApiPropertyOptional({
    example: true,
    description: "Keep session signed in for 30 days",
  })
  @IsBoolean()
  @IsOptional()
  rememberMe?: boolean;
}
