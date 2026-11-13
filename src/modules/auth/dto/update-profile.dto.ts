import {
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";
import { Transform } from "class-transformer";
import { ApiPropertyOptional } from "@nestjs/swagger";

export class UpdateProfileDto {
  @ApiPropertyOptional({ example: "Alex Rivera" })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @IsOptional()
  @MinLength(2)
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ example: "alex.rivera@easezensolutions.com" })
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: "Please provide a valid email address" })
  @IsOptional()
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional({
    example:
      "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=160",
  })
  @IsString()
  @IsOptional()
  @MaxLength(2000000) // Supports URLs or base64 data URLs uploaded from profile settings
  avatarUrl?: string;

  @ApiPropertyOptional({ example: "Easezen Solutions HQ" })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @IsOptional()
  @MaxLength(100)
  organization?: string;
}
