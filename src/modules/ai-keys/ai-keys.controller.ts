import {
  Controller,
  Get,
  Put,
  Post,
  Delete,
  Body,
  Param,
  Query,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AiKeysService } from './ai-keys.service';
import { SaveKeyDto } from './dto/save-key.dto';
import { TestKeyDto } from './dto/test-key.dto';
import {
  CurrentUser,
  AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

@ApiTags('AI Keys (BYOK)')
@ApiBearerAuth()
@Controller('ai-keys')
export class AiKeysController {
  constructor(private readonly aiKeysService: AiKeysService) {}

  @Get()
  @ApiOperation({ summary: 'List configured provider keys (masked)' })
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query('workspaceId') workspaceId?: string,
  ) {
    return this.aiKeysService.findAllForUser(user, workspaceId);
  }

  @Put(':provider')
  @ApiOperation({ summary: 'Encrypt and save BYOK provider key' })
  saveKey(
    @Param('provider') provider: string,
    @Body() dto: SaveKeyDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.aiKeysService.saveKeyForUser(user, {
      ...dto,
      provider,
    });
  }

  @Post(':provider/test')
  @ApiOperation({ summary: 'Test provider credentials with a test query' })
  testConnection(
    @Param('provider') provider: string,
    @Body() dto: TestKeyDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.aiKeysService.testConnectionForUser(user, provider, dto);
  }

  @Post('complete')
  @ApiOperation({ summary: 'Execute an LLM completion using the workspace BYOK key' })
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @Body()
    body: {
      workspaceId?: string;
      botId?: string;
      provider?: string;
      model?: string;
      systemPrompt?: string;
      userPrompt: string;
      temperature?: number;
    },
  ) {
    return this.aiKeysService.completeForUser(user, body);
  }

  @Delete(':provider')
  @ApiOperation({ summary: 'Delete provider key' })
  remove(
    @Param('provider') provider: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('workspaceId') workspaceId?: string,
  ) {
    return this.aiKeysService.removeKeyForUser(user, provider, workspaceId);
  }
}
