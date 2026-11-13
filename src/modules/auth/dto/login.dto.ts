import {
  IsBoolean,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";
import { Transform } from "class-transformer";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class LoginDto {
  @ApiProperty({
    example: "alex.rivera@easezensolutions.com",
    description: "Normalized corporate email address",
  })
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: "Please provide a valid email address" })
  @IsNotEmpty({ message: "Email address is required" })
  @MaxLength(254)
  email: string;

  @ApiProperty({
    example: "SecurePass#2026!",
    description: "User account password",
  })
  @IsString()
  @IsNotEmpty({ message: "Password is required" })
  @MaxLength(128)
  password: string;

  @ApiPropertyOptional({
    example: true,
    description: "Extend refresh token session to 30 days",
  })
  @IsBoolean()
  @IsOptional()
  rememberMe?: boolean;
}
