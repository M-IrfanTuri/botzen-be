import { Controller, Get, Put, Post, Delete, Body, Param, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AiKeysService } from './ai-keys.service';
import { SaveKeyDto } from './dto/save-key.dto';
import { TestKeyDto } from './dto/test-key.dto';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';

@ApiTags('AI Keys (BYOK)')
@ApiBearerAuth()
@Controller('ai-keys')
export class AiKeysController {
  constructor(private readonly aiKeysService: AiKeysService) {}

  @Get()
  @ApiOperation({ summary: 'List configured provider keys (masked)' })
  findAll(
    @CurrentUser() user: AuthenticatedUser | null,
    @Query('workspaceId') workspaceId?: string,
  ) {
    const targetWorkspaceId = workspaceId || user?.activeWorkspaceId || 'default-workspace';
    return this.aiKeysService.findAll(targetWorkspaceId);
  }

  @Put(':provider')
  @ApiOperation({ summary: 'Encrypt and save BYOK provider key' })
  saveKey(
    @Param('provider') provider: string,
    @Body() dto: SaveKeyDto,
    @CurrentUser() user: AuthenticatedUser | null,
  ) {
    const targetWorkspaceId = dto.workspaceId || user?.activeWorkspaceId || 'default-workspace';
    return this.aiKeysService.saveKey({
      ...dto,
      provider,
      workspaceId: targetWorkspaceId,
    });
  }

  @Post(':provider/test')
  @ApiOperation({ summary: 'Test provider credentials with a test query' })
  testConnection(@Param('provider') provider: string, @Body() dto: TestKeyDto) {
    return this.aiKeysService.testConnection(provider, dto.apiKey, dto.model);
  }

  @Delete(':provider')
  @ApiOperation({ summary: 'Delete provider key' })
  remove(
    @Param('provider') provider: string,
    @CurrentUser() user: AuthenticatedUser | null,
    @Query('workspaceId') workspaceId?: string,
  ) {
    const targetWorkspaceId = workspaceId || user?.activeWorkspaceId || 'default-workspace';
    return this.aiKeysService.removeKey(targetWorkspaceId, provider);
  }
}
