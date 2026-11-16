import { Controller, Get, Post, Patch, Delete, Body, Param, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { TablesService } from './tables.service';
import { CreateTableDto } from './dto/create-table.dto';
import {
  CurrentUser,
  AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

@ApiTags('Custom Tables')
@ApiBearerAuth()
@Controller('tables')
export class TablesController {
  constructor(private readonly tablesService: TablesService) {}

  @Get()
  @ApiOperation({ summary: 'List custom tables and rows for a bot' })
  findByBot(
    @CurrentUser() user: AuthenticatedUser,
    @Query('botId') botId: string,
  ) {
    return this.tablesService.findByBot(user, botId || 'default-bot');
  }

  @Post()
  @ApiOperation({ summary: 'Create a new custom table schema' })
  createTable(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateTableDto,
  ) {
    return this.tablesService.createTable(user, dto);
  }

  @Patch(':tableId/columns')
  @ApiOperation({ summary: 'Update columns schema for a custom table' })
  updateColumns(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tableId') tableId: string,
    @Body() body: { columns: any[] },
  ) {
    return this.tablesService.updateColumns(user, tableId, body.columns || []);
  }

  @Post(':tableId/rows')
  @ApiOperation({ summary: 'Insert a new row into custom table' })
  addRow(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tableId') tableId: string,
    @Body() body: Record<string, any>,
  ) {
    return this.tablesService.addRow(user, tableId, body);
  }

  @Patch(':tableId/rows/:rowId')
  @ApiOperation({ summary: 'Update a row in custom table' })
  updateRow(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tableId') tableId: string,
    @Param('rowId') rowId: string,
    @Body() body: Record<string, any>,
  ) {
    return this.tablesService.updateRow(user, tableId, rowId, body);
  }

  @Delete(':tableId/rows/:rowId')
  @ApiOperation({ summary: 'Delete a row from custom table' })
  deleteRow(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tableId') tableId: string,
    @Param('rowId') rowId: string,
  ) {
    return this.tablesService.deleteRow(user, tableId, rowId);
  }

  @Delete(':tableId')
  @ApiOperation({ summary: 'Delete a custom table' })
  deleteTable(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tableId') tableId: string,
  ) {
    return this.tablesService.deleteTable(user, tableId);
  }
}
