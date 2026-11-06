import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { BotsService } from './bots.service';
import { CreateBotDto } from './dto/create-bot.dto';
import { UpdateBotDto } from './dto/update-bot.dto';
import { BotQueryDto } from './dto/bot-query.dto';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';

@ApiTags('Bots')
@ApiBearerAuth()
@Controller('bots')
export class BotsController {
  constructor(private readonly botsService: BotsService) {}

  @Get()
  @ApiOperation({ summary: 'List all bots for a workspace with optional filters' })
  findAll(
    @Query() query: BotQueryDto,
    @CurrentUser() user: AuthenticatedUser | null,
  ) {
    const workspaceId = query.workspaceId || user?.activeWorkspaceId || 'default-workspace';
    return this.botsService.findAll({
      workspaceId,
      search: query.search,
      category: query.category,
      status: query.status,
    });
  }

  @Post()
  @ApiOperation({ summary: 'Create a new bot' })
  create(
    @Body() dto: CreateBotDto,
    @CurrentUser() user: AuthenticatedUser | null,
  ) {
    const workspaceId = dto.workspaceId || user?.activeWorkspaceId || 'default-workspace';
    return this.botsService.create({ ...dto, workspaceId });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a bot by ID' })
  findOne(@Param('id') id: string) {
    return this.botsService.findOne(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update bot metadata or status' })
  update(@Param('id') id: string, @Body() dto: UpdateBotDto) {
    return this.botsService.update(id, dto);
  }

  @Post(':id/duplicate')
  @ApiOperation({ summary: 'Duplicate a bot with all flows' })
  duplicate(@Param('id') id: string) {
    return this.botsService.duplicate(id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a bot' })
  remove(@Param('id') id: string) {
    return this.botsService.remove(id);
  }

  @Get(':id/analytics')
  @ApiOperation({ summary: 'Get 30-day analytics rollup for a bot' })
  getAnalytics(@Param('id') id: string) {
    return this.botsService.getAnalytics(id);
  }

  @Get(':id/transcripts')
  @ApiOperation({ summary: 'Get recent conversation session transcripts' })
  getTranscripts(@Param('id') id: string) {
    return this.botsService.getTranscripts(id);
  }
}
