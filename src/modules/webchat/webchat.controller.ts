import { Controller, Get, Put, Post, Body, Query, Param, Res, Req } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Response, Request } from 'express';
import { WebchatService } from './webchat.service';
import { UpdateWebchatDto } from './dto/update-webchat.dto';
import { Public } from '../../common/decorators/public.decorator';
import {
  CurrentUser,
  AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';

@ApiTags('Webchat Customizer')
@Controller('webchat')
export class WebchatController {
  constructor(private readonly webchatService: WebchatService) {}

  @Public()
  @Get('config')
  @ApiOperation({ summary: 'Get webchat customization styling and CSS' })
  getConfig(@Query('botId') botId: string) {
    return this.webchatService.getConfig(botId || 'default-bot');
  }

  @ApiBearerAuth()
  @Put('config')
  @ApiOperation({ summary: 'Update webchat customization styling' })
  updateConfig(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: UpdateWebchatDto,
  ) {
    const { botId, ...patch } = body;
    return this.webchatService.updateConfig(user, botId || 'default-bot', patch);
  }

  private resolveHost(req: Request): string {
    const protoHeader = req.headers['x-forwarded-proto'];
    const proto =
      (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader)?.split(',')[0]?.trim() ||
      req.protocol ||
      'http';
    const hostHeader = req.headers['x-forwarded-host'];
    const host =
      (Array.isArray(hostHeader) ? hostHeader[0] : hostHeader)?.split(',')[0]?.trim() ||
      req.get('host');
    return `${proto}://${host}`;
  }

  @Public()
  @Get('widget/:botId')
  @ApiOperation({ summary: 'Public embeddable JS widget for external websites' })
  async getWidgetScript(@Param('botId') botId: string, @Req() req: Request, @Res() res: Response) {
    const cleanBotId = botId.replace(/\.js$/i, '');
    const host = this.resolveHost(req);
    const js = await this.webchatService.generateWidgetJs(cleanBotId, host);
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.send(js);
  }

  @Public()
  @Get('embed/:botId')
  @ApiOperation({ summary: 'Public embeddable webchat iframe page' })
  async getEmbedHtml(@Param('botId') botId: string, @Req() req: Request, @Res() res: Response) {
    const host = this.resolveHost(req);
    const html = await this.webchatService.generateEmbedHtml(botId, host);
    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy', 'frame-ancestors *');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  @Public()
  @Post('message')
  @ApiOperation({ summary: 'Public end-user webchat message endpoint' })
  handleMessage(
    @Body() body: { botId: string; sessionId?: string; message?: string },
  ) {
    return this.webchatService.handleMessage(
      body.botId,
      body.sessionId,
      body.message,
    );
  }
}
