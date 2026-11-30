import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { BotsService } from './bots.service';
import { CreateBotDto } from './dto/create-bot.dto';
import {
  UpdateBotDto,
  CreateKnowledgeDocDto,
  ExtractKnowledgeUrlDto,
  UpsertBotIntegrationDto,
} from './dto/update-bot.dto';
import { BotQueryDto } from './dto/bot-query.dto';
import {
  CurrentUser,
  AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

@Controller('bots')
export class BotsController {
  constructor(private readonly botsService: BotsService) { }

  @Get('templates')
  getTemplates() {
    return this.botsService.getTemplates();
  }

  @Get()
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: BotQueryDto,
  ) {
    return this.botsService.findAll(user, query);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.botsService.findOne(user, id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() createBotDto: CreateBotDto,
  ) {
    return this.botsService.create(user, createBotDto);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() updateBotDto: UpdateBotDto,
  ) {
    return this.botsService.update(user, id, updateBotDto);
  }

  @Post(':id/duplicate')
  @HttpCode(HttpStatus.CREATED)
  duplicate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.botsService.duplicate(user, id);
  }

  @Delete(':id')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.botsService.remove(user, id);
  }

  @Get(':id/analytics')
  getAnalytics(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Query('range') range?: string,
  ) {
    return this.botsService.getAnalytics(user, id, range);
  }

  @Get(':id/transcripts')
  getTranscripts(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.botsService.getTranscripts(user, id);
  }

  @Post(':id/knowledge')
  @HttpCode(HttpStatus.CREATED)
  addKnowledgeDoc(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: CreateKnowledgeDocDto,
  ) {
    return this.botsService.addKnowledgeDoc(user, id, dto);
  }

  @Post(':id/knowledge/upload')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  uploadKnowledgeFile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @UploadedFile()
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer } | undefined,
    @Body('name') name?: string,
  ) {
    return this.botsService.uploadKnowledgeFile(user, id, file, name);
  }

  @Post(':id/knowledge/extract-url')
  @HttpCode(HttpStatus.CREATED)
  extractKnowledgeUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: ExtractKnowledgeUrlDto,
  ) {
    return this.botsService.extractKnowledgeUrl(user, id, dto);
  }

  @Delete(':id/knowledge/:docId')
  removeKnowledgeDoc(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('docId') docId: string,
  ) {
    return this.botsService.removeKnowledgeDoc(user, id, docId);
  }

  @Put(':id/integrations/:integrationId')
  upsertIntegration(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('integrationId') integrationId: string,
    @Body() dto: UpsertBotIntegrationDto,
  ) {
    return this.botsService.upsertIntegration(user, id, integrationId, dto);
  }

  @Post(':id/integrations/:integrationId/test')
  @HttpCode(HttpStatus.OK)
  testIntegration(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('integrationId') integrationId: string,
    @Body() body: { configValues?: Record<string, any> },
  ) {
    return this.botsService.testIntegration(
      user,
      id,
      integrationId,
      body?.configValues,
    );
  }

  @Post(':id/integrations/zendesk/sync-kb')
  @HttpCode(HttpStatus.OK)
  syncZendeskKb(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.botsService.syncZendeskKnowledgeBase(user, id);
  }

  @Post(':id/integrations/:integrationId/execute')
  @HttpCode(HttpStatus.OK)
  executeIntegrationAction(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('integrationId') integrationId: string,
    @Body() body: { action: string; params?: Record<string, any> },
  ) {
    return this.botsService.executeIntegrationAction(
      user,
      id,
      integrationId,
      body.action,
      body.params || {},
    );
  }

  @Delete(':id/integrations/:integrationId')
  removeIntegration(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('integrationId') integrationId: string,
  ) {
    return this.botsService.removeIntegration(user, id, integrationId);
  }

  @Post(':id/http-proxy')
  @HttpCode(HttpStatus.OK)
  proxyHttpRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body()
    body: {
      url: string;
      method?: string;
      headers?: Record<string, string>;
      body?: string;
    },
  ) {
    return this.botsService.proxyHttpRequest(user, id, body);
  }

  @Post(':id/http-ai-fill')
  @HttpCode(HttpStatus.OK)
  aiFillHttpRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body()
    body: {
      instructions?: string;
      url?: string;
      urlMode?: 'ai' | 'manual';
      method?: string;
      methodMode?: 'ai' | 'manual';
      headers?: string;
      headersMode?: 'ai' | 'manual';
      body?: string;
      bodyMode?: 'ai' | 'manual';
      forceThinking?: boolean;
      thinkingReason?: string;
      userMessage?: string;
    },
  ) {
    return this.botsService.aiFillHttpRequest(user, id, body);
  }
}
