import { Controller, Get, Post, Delete, Body, Param, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { FlowsService } from './flows.service';
import { SaveFlowDto } from './dto/save-flow.dto';
import { PublishFlowDto } from './dto/publish-flow.dto';
import { CopilotFlowDto } from './dto/copilot-flow.dto';

@ApiTags('Flows')
@ApiBearerAuth()
@Controller('flows')
export class FlowsController {
  constructor(private readonly flowsService: FlowsService) {}

  @Get()
  @ApiOperation({ summary: 'List all flows for a bot' })
  findByBot(@Query('botId') botId: string) {
    return this.flowsService.findByBot(botId || 'default-bot');
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get full flow canvas by ID' })
  findOne(@Param('id') id: string) {
    return this.flowsService.findOne(id);
  }

  @Post()
  @ApiOperation({ summary: 'Create or update flow canvas' })
  save(@Body() dto: SaveFlowDto, @Query('id') id?: string) {
    return this.flowsService.save(id || dto.id || null, dto);
  }

  @Post(':id/publish')
  @ApiOperation({ summary: 'Publish current flow state as a version snapshot' })
  publish(@Param('id') id: string, @Body() dto: PublishFlowDto) {
    return this.flowsService.publish(id, dto?.changelog);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a flow by ID' })
  remove(@Param('id') id: string) {
    return this.flowsService.remove(id);
  }

  @Post('copilot')
  @ApiOperation({ summary: 'Generate flow structure from natural language prompt' })
  copilot(@Body() dto: CopilotFlowDto) {
    return this.flowsService.generateCopilotFlow(dto.prompt);
  }
}
