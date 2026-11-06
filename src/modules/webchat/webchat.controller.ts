import { Controller, Get, Put, Body, Query, Param, Res, Req } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Response, Request } from 'express';
import { WebchatService } from './webchat.service';
import { UpdateWebchatDto } from './dto/update-webchat.dto';
import { Public } from '../../common/decorators/public.decorator';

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
  updateConfig(@Body() body: UpdateWebchatDto) {
    const { botId, ...patch } = body;
    return this.webchatService.updateConfig(botId || 'default-bot', patch);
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
}
