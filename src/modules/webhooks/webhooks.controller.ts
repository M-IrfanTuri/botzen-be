import { Controller, Get, Post, Body, Param, Query, Req, Headers } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { WebhooksService } from './webhooks.service';
import { RegenerateSecretDto } from './dto/regenerate-secret.dto';
import { Public } from '../../common/decorators/public.decorator';

@ApiTags('Webhooks')
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooksService: WebhooksService) {}

  @ApiBearerAuth()
  @Get('config')
  @ApiOperation({ summary: 'Get webhook endpoint URL and signing secret' })
  getConfig(@Query('botId') botId: string) {
    return this.webhooksService.getEndpointConfig(botId || 'default-bot');
  }

  @ApiBearerAuth()
  @Post('regenerate-secret')
  @ApiOperation({ summary: 'Rotate webhook signing secret' })
  regenerateSecret(@Body() dto: RegenerateSecretDto) {
    return this.webhooksService.regenerateSecret(dto.botId);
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
  getLogs(@Query('botId') botId: string) {
    return this.webhooksService.getLogs(botId || 'default-bot');
  }
}
