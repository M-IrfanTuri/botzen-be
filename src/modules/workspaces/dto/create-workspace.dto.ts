import { IsNotEmpty, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateWorkspaceDto {
  @ApiProperty({ example: 'Acme Enterprise Workspace' })
  @IsString()
  @IsNotEmpty()
  name: string;
}

