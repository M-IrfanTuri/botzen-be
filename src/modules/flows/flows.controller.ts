import { Controller, Get, Post, Delete, Body, Param, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { FlowsService } from './flows.service';
import { SaveFlowDto } from './dto/save-flow.dto';
import { PublishFlowDto } from './dto/publish-flow.dto';
import { CopilotFlowDto } from './dto/copilot-flow.dto';
import { DuplicateNodeDto } from './dto/duplicate-node.dto';
import {
  CurrentUser,
  AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

@ApiTags('Flows')
@ApiBearerAuth()
@Controller('flows')
export class FlowsController {
  constructor(private readonly flowsService: FlowsService) {}

  @Get()
  @ApiOperation({ summary: 'List all flows for a bot' })
  findByBot(
    @CurrentUser() user: AuthenticatedUser,
    @Query('botId') botId: string,
  ) {
    return this.flowsService.findByBot(user, botId || 'default-bot');
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get full flow canvas by ID' })
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.flowsService.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create or update flow canvas' })
  save(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SaveFlowDto,
    @Query('id') id?: string,
  ) {
    return this.flowsService.save(user, id || dto.id || null, dto);
  }

  @Post(':id/nodes/duplicate')
  @ApiOperation({ summary: 'Duplicate a node in flow and store in backend database' })
  duplicateNode(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: DuplicateNodeDto,
  ) {
    return this.flowsService.duplicateNode(user, id, dto);
  }

  @Post(':id/publish')
  @ApiOperation({ summary: 'Publish current flow state as a version snapshot' })
  publish(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: PublishFlowDto,
  ) {
    return this.flowsService.publish(user, id, dto?.changelog);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a flow by ID' })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.flowsService.remove(user, id);
  }

  @Post('copilot')
  @ApiOperation({ summary: 'Generate flow structure from natural language prompt' })
  copilot(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CopilotFlowDto,
  ) {
    return this.flowsService.generateCopilotFlow(user, dto.prompt, (dto as any).botId);
  }
}
