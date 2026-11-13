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
} from '@nestjs/common';
import { BotsService } from './bots.service';
import { CreateBotDto } from './dto/create-bot.dto';
import { UpdateBotDto, CreateKnowledgeDocDto, UpsertBotIntegrationDto } from './dto/update-bot.dto';
import { BotQueryDto } from './dto/bot-query.dto';
import {
  CurrentUser,
  AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

@Controller('bots')
export class BotsController {
  constructor(private readonly botsService: BotsService) {}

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
  ) {
    return this.botsService.getAnalytics(user, id);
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

  @Delete(':id/integrations/:integrationId')
  removeIntegration(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('integrationId') integrationId: string,
  ) {
    return this.botsService.removeIntegration(user, id, integrationId);
  }
}
