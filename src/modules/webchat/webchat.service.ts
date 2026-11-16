import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { WorkspaceBotsRepository } from '../workspaces/workspace-bots.repository';
import { EngineService, ExecutionContext } from '../engine/engine.service';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

@Injectable()
export class WebchatService implements OnModuleInit {
  private readonly logger = new Logger(WebchatService.name);
  private readonly vaultFilePath = path.join(
    process.cwd(),
    '.data',
    'webchat-vault.json',
  );
  private configs: Record<string, any> = {};

  private sessions = new Map<string, ExecutionContext>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly workspacesService: WorkspacesService,
    private readonly workspaceBotsRepo: WorkspaceBotsRepository,
    private readonly engineService: EngineService,
  ) {}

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

  async updateConfig(user: AuthenticatedUser, botId: string, patch: any) {
    await this.workspacesService.authorizeBotAccess(user, botId, {
      requireWrite: true,
    });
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
  iframe.src = host + "/api/v1/webchat/embed/" + botId;
  iframe.style.position = "fixed";
  iframe.style.bottom = "20px";
  iframe.style.right = "20px";
  iframe.style.width = "420px";
  iframe.style.height = "660px";
  iframe.style.border = "none";
  iframe.style.zIndex = "999999";
  iframe.style.borderRadius = "16px";
  iframe.style.boxShadow = "0 12px 40px rgba(0,0,0,0.22)";
  document.body.appendChild(iframe);
})();
`;
  }

  async handleMessage(botId: string, sessionId?: string, text?: string) {
    const sid = sessionId || `wc-${crypto.randomUUID()}`;
    const flows = await this.workspaceBotsRepo.listBotFlows(botId);
    const botRecord = await this.workspaceBotsRepo.findBotById(botId);

    if (flows.length === 0 || !Array.isArray(flows[0].nodes) || flows[0].nodes.length === 0) {
      const cfg = await this.getConfig(botId);
      return {
        sessionId: sid,
        messages: [
          text
            ? `Thanks for your message! (${cfg.botName || 'Assistant'} has no published flow nodes yet.)`
            : cfg.greetingMessage || 'Hello! How can I assist you today?',
        ],
        choices: [],
        isWaitingForInput: false,
      };
    }

    const flow = flows[0];
    let ctx = this.sessions.get(sid);
    if (!ctx) {
      ctx = {
        sessionId: sid,
        flowId: flow.id,
        botId,
        workspaceId: botRecord?.bot.workspaceId,
        currentNodeId: '',
        cardIndex: 0,
        variables: {},
        isWaitingForInput: false,
      };
    }

    const result = await this.engineService.step(
      flow.nodes,
      flow.edges || [],
      ctx,
      text,
    );
    this.sessions.set(sid, result.nextContext);

    const messages = result.outputs
      .filter((o) => o.type === 'message' && o.content)
      .map((o) => o.content as string);
    const choiceOutput = result.outputs.find((o) => o.type === 'choice');

    this.workspaceBotsRepo
      .recordConversationTurn({
        botId,
        sessionId: sid,
        channel: 'webchat',
        userMessage: text,
        botMessages: messages,
        variables: result.nextContext.variables,
      })
      .catch(() => {});

    return {
      sessionId: sid,
      messages,
      choices: choiceOutput?.choices || [],
      isWaitingForInput: result.nextContext.isWaitingForInput,
    };
  }

  async generateEmbedHtml(botId: string, host: string): Promise<string> {
    const cfg = await this.getConfig(botId);
    const isDark = cfg.themeMode === 'dark';
    const bg = isDark ? '#0f172a' : '#ffffff';
    const fg = isDark ? '#f8fafc' : '#0f172a';
    const primary = cfg.primaryColor || '#a53231';
    const greeting = String(cfg.greetingMessage || 'Hello! How can I assist you today?').replace(/</g, '&lt;');
    const placeholder = String(cfg.composerPlaceholder || 'Type a message...').replace(/"/g, '&quot;');
    const botName = String(cfg.botName || 'AgentOS Assistant').replace(/</g, '&lt;');

    return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${botName}</title>
  <style>
    *{box-sizing:border-box;font-family:Inter,system-ui,sans-serif}
    body{margin:0;background:${bg};color:${fg};display:flex;flex-direction:column;height:100vh}
    header{background:${primary};color:#fff;padding:14px 16px;font-weight:600;font-size:15px}
    #msgs{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px}
    .msg{max-width:82%;padding:10px 13px;border-radius:14px;font-size:14px;line-height:1.4;white-space:pre-wrap}
    .bot{align-self:flex-start;background:${isDark ? '#1e293b' : '#f1f5f9'};color:${fg}}
    .user{align-self:flex-end;background:${primary};color:#fff}
    form{display:flex;gap:8px;padding:12px;border-top:1px solid ${isDark ? '#1e293b' : '#e2e8f0'}}
    input{flex:1;padding:10px 12px;border-radius:10px;border:1px solid ${isDark ? '#334155' : '#cbd5e1'};background:transparent;color:${fg};outline:none}
    button{padding:10px 16px;border-radius:10px;border:none;background:${primary};color:#fff;font-weight:600;cursor:pointer}
  </style>
</head>
<body>
  <header>${botName}</header>
  <div id="msgs"><div class="msg bot">${greeting}</div></div>
  <form id="f">
    <input id="inp" placeholder="${placeholder}" autocomplete="off" />
    <button type="submit">Send</button>
  </form>
  <script>
    var sid = null;
    var msgs = document.getElementById('msgs');
    function add(text, cls){
      var d = document.createElement('div');
      d.className = 'msg ' + cls;
      d.textContent = text;
      msgs.appendChild(d);
      msgs.scrollTop = msgs.scrollHeight;
    }
    document.getElementById('f').addEventListener('submit', async function(e){
      e.preventDefault();
      var inp = document.getElementById('inp');
      var txt = inp.value.trim();
      if(!txt) return;
      inp.value = '';
      add(txt, 'user');
      try{
        var r = await fetch('${host}/api/v1/webchat/message', {
          method: 'POST',
          headers: {'Content-Type':'application/json'},
          body: JSON.stringify({ botId: '${botId}', sessionId: sid, message: txt })
        });
        var data = await r.json();
        if(data.sessionId) sid = data.sessionId;
        (data.messages || []).forEach(function(m){ add(m, 'bot'); });
      }catch(err){
        add('Connection error. Please try again.', 'bot');
      }
    });
  </script>
</body>
</html>`;
  }
}
