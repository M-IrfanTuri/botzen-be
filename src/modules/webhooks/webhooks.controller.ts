import { Controller, Get, Post, Delete, Body, Param, Query, Req, Headers } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { WebhooksService } from './webhooks.service';
import { RegenerateSecretDto } from './dto/regenerate-secret.dto';
import { Public } from '../../common/decorators/public.decorator';
import {
  CurrentUser,
  AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

@ApiTags('Webhooks')
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooksService: WebhooksService) {}

  @ApiBearerAuth()
  @Get('config')
  @ApiOperation({ summary: 'Get webhook endpoint URL and signing secret' })
  getConfig(
    @CurrentUser() user: AuthenticatedUser,
    @Query('botId') botId: string,
  ) {
    return this.webhooksService.getEndpointConfig(user, botId || 'default-bot');
  }

  @ApiBearerAuth()
  @Post('regenerate-secret')
  @ApiOperation({ summary: 'Rotate webhook signing secret' })
  regenerateSecret(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RegenerateSecretDto,
  ) {
    return this.webhooksService.regenerateSecret(user, dto.botId);
  }

  @Public()
  @Post('inbound/:botId')
  @ApiOperation({ summary: 'Inbound webhook receiver with HMAC signature verification' })
  handleInbound(
    @Param('botId') botId: string,
    @Body() payload: any,
    @Req() req: any,
    @Headers('x-hub-signature-256') hubSig?: string,
    @Headers('x-agentos-signature') agentosSig?: string,
  ) {
    const ip = req.ip || req.connection?.remoteAddress || '127.0.0.1';
    const sig = hubSig || agentosSig;
    return this.webhooksService.handleInbound(botId, payload, ip, sig);
  }

  @ApiBearerAuth()
  @Get('logs')
  @ApiOperation({ summary: 'List recent inbound webhook events' })
  getLogs(
    @CurrentUser() user: AuthenticatedUser,
    @Query('botId') botId: string,
  ) {
    return this.webhooksService.getLogs(user, botId || 'default-bot');
  }

  @ApiBearerAuth()
  @Post('test')
  @ApiOperation({ summary: 'Dispatch an authenticated test webhook from Studio' })
  testWebhook(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: { botId: string; payload?: any },
    @Req() req: any,
  ) {
    const ip = req.ip || req.connection?.remoteAddress || '127.0.0.1';
    return this.webhooksService.testWebhook(user, body.botId, body.payload || {}, ip);
  }

  @ApiBearerAuth()
  @Delete('logs')
  @ApiOperation({ summary: 'Clear webhook event logs for a bot' })
  clearLogs(
    @CurrentUser() user: AuthenticatedUser,
    @Query('botId') botId: string,
  ) {
    return this.webhooksService.clearLogs(user, botId);
  }
}
