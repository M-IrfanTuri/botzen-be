import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class WebchatService implements OnModuleInit {
  private readonly logger = new Logger(WebchatService.name);
  private readonly vaultFilePath = path.join(
    process.cwd(),
    '.data',
    'webchat-vault.json',
  );
  private configs: Record<string, any> = {};

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    this.loadVault();
  }

  private get usePrisma(): boolean {
    return this.prisma.isDatabaseConnected;
  }

  private loadVault() {
    try {
      const dir = path.dirname(this.vaultFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      if (fs.existsSync(this.vaultFilePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.vaultFilePath, 'utf8'));
        this.configs = parsed.configs || {};
      }
    } catch (err: any) {
      this.logger.warn(`Failed to load webchat vault: ${err.message}`);
    }
  }

  private persistVault() {
    try {
      const dir = path.dirname(this.vaultFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tempPath = `${this.vaultFilePath}.tmp`;
      fs.writeFileSync(
        tempPath,
        JSON.stringify({ configs: this.configs }, null, 2),
        'utf8',
      );
      fs.renameSync(tempPath, this.vaultFilePath);
    } catch (err: any) {
      this.logger.warn(`Failed to persist webchat vault: ${err.message}`);
    }
  }

  async getConfig(botId: string) {
    if (this.usePrisma) {
      try {
        let config = await this.prisma.webchatConfig.findUnique({
          where: { botId },
        });

        if (!config) {
          config = await this.prisma.webchatConfig.create({
            data: { botId },
          });
        }

        return config;
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    if (!this.configs[botId]) {
      this.configs[botId] = {
        id: crypto.randomUUID(),
        botId,
        botName: 'AgentOS Assistant',
        botAvatar: '',
        botTagline: 'Next-Gen Autonomous Agent',
        greetingMessage: 'Hello! How can I assist you today?',
        composerPlaceholder: 'Type a message...',
        themeMode: 'dark',
        primaryColor: '#a53231',
        userBubbleColor: '#a53231',
        botBubbleColor: '#18181b',
        borderRadius: 'rounded-2xl',
        fontFamily: 'Inter',
        fontSize: '14px',
        windowWidth: 400,
        windowHeight: 640,
        launcherPosition: 'bottom-right',
        launcherStyle: 'pill',
        launcherLabel: 'Chat with AI',
        showUnreadBadge: true,
        soundEffects: true,
        enableVoiceInput: true,
        customCss: '',
        updatedAt: new Date().toISOString(),
      };
      this.persistVault();
    }

    return this.configs[botId];
  }

  async updateConfig(botId: string, patch: any) {
    if (this.usePrisma) {
      try {
        return await this.prisma.webchatConfig.upsert({
          where: { botId },
          update: patch,
          create: { botId, ...patch },
        });
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const current = await this.getConfig(botId);
    const updated = {
      ...current,
      ...patch,
      botId,
      updatedAt: new Date().toISOString(),
    };
    this.configs[botId] = updated;
    this.persistVault();
    return updated;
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
