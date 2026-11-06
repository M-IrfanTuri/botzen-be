import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class WebchatService {
  constructor(private prisma: PrismaService) {}

  async getConfig(botId: string) {
    let config = await this.prisma.webchatConfig.findUnique({
      where: { botId },
    });

    if (!config) {
      config = await this.prisma.webchatConfig.create({
        data: { botId },
      });
    }

    return config;
  }

  async updateConfig(botId: string, patch: any) {
    return this.prisma.webchatConfig.upsert({
      where: { botId },
      update: patch,
      create: { botId, ...patch },
    });
  }

  generateWidgetJs(botId: string, host: string): string {
    return `
(function() {
  if (window.AgentOSWidgetLoaded) return;
  window.AgentOSWidgetLoaded = true;

  var botId = "${botId}";
  var host = "${host}";

  var iframe = document.createElement("iframe");
  iframe.src = host + "/webchat-embed/" + botId;
  iframe.style.position = "fixed";
  iframe.style.bottom = "20px";
  iframe.style.right = "20px";
  iframe.style.width = "420px";
  iframe.style.height = "660px";
  iframe.style.border = "none";
  iframe.style.zIndex = "999999";
  iframe.style.borderRadius = "16px";
  iframe.style.boxShadow = "0 20px 40px rgba(0,0,0,0.2)";
  iframe.allow = "microphone";

  document.body.appendChild(iframe);
})();
    `.trim();
  }
}

