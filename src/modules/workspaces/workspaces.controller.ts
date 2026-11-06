import { Controller, Get, Post, Body, Param } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { WorkspacesService } from './workspaces.service';
import { CreateWorkspaceDto } from './dto/create-workspace.dto';
import { UpgradePlanDto } from './dto/upgrade-plan.dto';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';

@ApiTags('Workspaces')
@ApiBearerAuth()
@Controller('workspaces')
export class WorkspacesController {
  constructor(private readonly workspacesService: WorkspacesService) {}

  @Get()
  @ApiOperation({ summary: 'List all workspaces accessible to current user' })
  findAll(@CurrentUser() user: AuthenticatedUser | null) {
    return this.workspacesService.findAll(user?.id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new workspace' })
  create(
    @Body() dto: CreateWorkspaceDto,
    @CurrentUser() user: AuthenticatedUser | null,
  ) {
    return this.workspacesService.create(dto.name, user?.id);
  }

  @Get(':id/usage')
  @ApiOperation({ summary: 'Get workspace resource limits and usage quotas' })
  getUsage(@Param('id') id: string) {
    return this.workspacesService.getUsage(id);
  }

  @Post(':id/plan')
  @ApiOperation({ summary: 'Upgrade workspace subscription tier' })
  upgradePlan(
    @Param('id') id: string,
    @Body() dto: UpgradePlanDto,
  ) {
    return this.workspacesService.upgradePlan(id, dto.plan, dto.billingCycle);
  }
}
