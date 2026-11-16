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

  @Public()
  @Get('widget/:botId.js')
  @ApiOperation({ summary: 'Public embeddable JS widget for external websites' })
  getWidgetScript(@Param('botId') botId: string, @Req() req: Request, @Res() res: Response) {
    const host = `${req.protocol}://${req.get('host')}`;
    const js = this.webchatService.generateWidgetJs(botId, host);
    res.setHeader('Content-Type', 'application/javascript');
    res.send(js);
  }

  @Public()
  @Get('embed/:botId')
  @ApiOperation({ summary: 'Public embeddable webchat iframe page' })
  async getEmbedHtml(@Param('botId') botId: string, @Req() req: Request, @Res() res: Response) {
    const host = `${req.protocol}://${req.get('host')}`;
    const html = await this.webchatService.generateEmbedHtml(botId, host);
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
