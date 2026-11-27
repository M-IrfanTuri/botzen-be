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

  async generateWidgetJs(botId: string, host: string): Promise<string> {
    const cfg = await this.getConfig(botId);
    const safeBotId = JSON.stringify(botId);
    const safeHost = JSON.stringify(host);
    const width = Number(cfg.windowWidth) || 400;
    const height = Number(cfg.windowHeight) || 640;
    const isLeft = cfg.launcherPosition === 'bottom-left';
    const side = isLeft ? 'left' : 'right';
    const primary = JSON.stringify(cfg.primaryColor || '#a53231');
    const launcherStyle = cfg.launcherStyle === 'circle' ? 'circle' : 'pill';
    const launcherLabel = JSON.stringify(cfg.launcherLabel || 'Chat with AI');
    const showUnread = cfg.showUnreadBadge !== false;

    return `
(function() {
  if (window.AgentOSWidgetLoaded) return;
  window.AgentOSWidgetLoaded = true;

  var botId = ${safeBotId};
  var fallbackHost = ${safeHost};
  var host = fallbackHost;
  try {
    var cs = document.currentScript || document.querySelector('script[src*="/api/v1/webchat/widget/"]');
    if (cs && cs.src) {
      host = new URL(cs.src, window.location.href).origin;
    }
  } catch (e) {}
  var primaryColor = ${primary};
  var launcherStyle = ${JSON.stringify(launcherStyle)};
  var launcherLabel = ${launcherLabel};
  var showUnread = ${showUnread};

  function mountWidget() {
    if (!document.body) return;

    var container = document.createElement("div");
    container.id = "agentos-webchat-root";
    container.style.position = "fixed";
    container.style.bottom = "20px";
    container.style.${side} = "20px";
    container.style.zIndex = "999999";
    container.style.display = "flex";
    container.style.flexDirection = "column";
    container.style.alignItems = ${isLeft ? '"flex-start"' : '"flex-end"'};
    container.style.gap = "12px";

    var iframe = document.createElement("iframe");
    iframe.src = host + "/api/v1/webchat/embed/" + encodeURIComponent(botId);
    iframe.title = "AgentOS Chat";
    iframe.allow = "clipboard-write";
    iframe.style.width = "${width}px";
    iframe.style.maxWidth = "calc(100vw - 32px)";
    iframe.style.height = "${height}px";
    iframe.style.maxHeight = "calc(100vh - 104px)";
    iframe.style.border = "none";
    iframe.style.borderRadius = "16px";
    iframe.style.boxShadow = "0 16px 48px rgba(0,0,0,0.24)";
    iframe.style.display = "none";
    iframe.style.transition = "opacity 0.2s ease, transform 0.2s ease";

    var toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "agentos-launcher-button";
    toggleBtn.setAttribute("aria-label", "Toggle chat widget");
    toggleBtn.style.height = "52px";
    toggleBtn.style.minWidth = "52px";
    toggleBtn.style.padding = launcherStyle === "pill" ? "0 18px" : "0";
    toggleBtn.style.borderRadius = "9999px";
    toggleBtn.style.border = "none";
    toggleBtn.style.background = primaryColor;
    toggleBtn.style.color = "#ffffff";
    toggleBtn.style.cursor = "pointer";
    toggleBtn.style.display = "inline-flex";
    toggleBtn.style.alignItems = "center";
    toggleBtn.style.justifyContent = "center";
    toggleBtn.style.gap = "8px";
    toggleBtn.style.fontFamily = "Inter, -apple-system, BlinkMacSystemFont, sans-serif";
    toggleBtn.style.fontSize = "13px";
    toggleBtn.style.fontWeight = "600";
    toggleBtn.style.boxShadow = "0 8px 24px rgba(0,0,0,0.22)";
    toggleBtn.style.position = "relative";

    var badgeHtml = showUnread
      ? '<span id="agentos-unread-dot" style="position:absolute;top:-2px;right:-2px;width:12px;height:12px;border-radius:9999px;background:#f43f5e;border:2px solid #ffffff;"></span>'
      : '';
    var chatIcon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
    var closeIcon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

    function renderButton(open) {
      if (open) {
        toggleBtn.style.padding = "0";
        toggleBtn.style.width = "52px";
        toggleBtn.innerHTML = closeIcon;
      } else {
        toggleBtn.style.width = launcherStyle === "pill" ? "auto" : "52px";
        toggleBtn.style.padding = launcherStyle === "pill" ? "0 18px" : "0";
        toggleBtn.innerHTML = chatIcon + (launcherStyle === "pill" ? '<span>' + launcherLabel.replace(/</g, '&lt;') + '</span>' : '') + badgeHtml;
      }
    }

    var isOpen = false;
    renderButton(false);

    function setOpen(next) {
      isOpen = Boolean(next);
      iframe.style.display = isOpen ? "block" : "none";
      if (isOpen) showUnread = false;
      renderButton(isOpen);
    }

    toggleBtn.addEventListener("click", function() {
      setOpen(!isOpen);
    });

    window.agentosWebchat = {
      open: function() { setOpen(true); },
      close: function() { setOpen(false); },
      toggle: function() { setOpen(!isOpen); }
    };

    container.appendChild(iframe);
    container.appendChild(toggleBtn);
    document.body.appendChild(container);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountWidget);
  } else {
    mountWidget();
  }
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

    let result = await this.engineService.step(
      flow.nodes,
      flow.edges || [],
      ctx,
      text,
    );

    let messages = result.outputs
      .filter((o) => o.type === 'message' && o.content)
      .map((o) => o.content as string);

    // If the flow had already finished on a previous turn and produced no new messages,
    // re-enter an autonomous or ai_agent node so multi-turn AI chat continues working.
    if (text && messages.length === 0 && !result.nextContext.isWaitingForInput) {
      const aiNode =
        flow.nodes.find((n: any) => n.type === 'autonomousNode' || n.data?.isAutonomous) ||
        flow.nodes.find((n: any) =>
          Array.isArray(n.data?.cards) && n.data.cards.some((c: any) => c.type === 'ai_agent' && c.enabled !== false),
        );
      if (aiNode) {
        const retryCtx: ExecutionContext = {
          ...result.nextContext,
          currentNodeId: aiNode.id,
          cardIndex: 0,
          isWaitingForInput: false,
          waitingCard: undefined,
        };
        result = await this.engineService.step(
          flow.nodes,
          flow.edges || [],
          retryCtx,
          text,
        );
        messages = result.outputs
          .filter((o) => o.type === 'message' && o.content)
          .map((o) => o.content as string);
      }
    }

    this.sessions.set(sid, result.nextContext);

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
    const bg = isDark ? '#0f172a' : '#f8fafc';
    const fg = isDark ? '#f8fafc' : '#0f172a';
    const borderCol = isDark ? 'rgba(51, 65, 85, 0.7)' : 'rgba(0,0,0,0.08)';
    const inputBg = isDark ? 'rgba(30, 41, 59, 0.85)' : 'rgba(255, 255, 255, 0.95)';
    const primary = cfg.primaryColor || '#3B82F6';
    const userBubble = cfg.userBubbleColor || primary;
    const botBubble = cfg.botBubbleColor || (isDark ? '#1a2333' : '#ffffff');
    const customCss = String(cfg.customCss || '').replace(/<\/style>/gi, '');
    const greeting = String(cfg.greetingMessage || 'Hello! How can I assist you today?').replace(/</g, '&lt;');
    const placeholder = String(cfg.composerPlaceholder || 'Type your message...').replace(/"/g, '&quot;');
    const botName = String(cfg.botName || 'AgentOS Assistant').replace(/</g, '&lt;');
    const botTagline = String(cfg.botTagline || '').replace(/</g, '&lt;');
    const botAvatar = cfg.botAvatar || '';

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1" />
  <link rel="icon" href="data:," />
  <title>${botName}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; -webkit-tap-highlight-color: transparent; }
    body {
      background: ${bg};
      color: ${fg};
      height: 100vh;
      height: 100dvh;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      position: relative;
    }

    /* Top Bar */
    header {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 52px;
      padding: 0 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      z-index: 20;
    }
    .header-left {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 13.5px;
      font-weight: 600;
      color: ${fg};
      letter-spacing: -0.01em;
    }
    .header-left svg {
      width: 15px;
      height: 15px;
      opacity: 0.7;
    }
    .header-share {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 12px;
      font-weight: 500;
      color: ${isDark ? '#94a3b8' : '#64748b'};
      cursor: pointer;
      text-decoration: none;
      padding: 6px 10px;
      border-radius: 8px;
      transition: background 0.15s, color 0.15s;
    }
    .header-share:hover {
      background: ${isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)'};
      color: ${fg};
    }
    .header-share svg {
      width: 13px;
      height: 13px;
    }

    /* Main Container */
    .app-viewport {
      flex: 1;
      display: flex;
      flex-direction: column;
      position: relative;
      height: 100%;
      width: 100%;
      max-width: 900px;
      margin: 0 auto;
    }

    /* Messages Stream Area */
    #msgs {
      flex: 1;
      overflow-y: auto;
      padding: 68px 24px 100px 24px;
      display: flex;
      flex-direction: column;
      gap: 16px;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.4s ease;
      scroll-behavior: smooth;
    }
    #msgs.active {
      opacity: 1;
      pointer-events: auto;
    }

    .date-separator {
      align-self: center;
      font-size: 11px;
      font-weight: 500;
      color: ${isDark ? '#64748b' : '#94a3b8'};
      margin: 12px 0 4px 0;
      text-transform: capitalize;
    }

    .msg-row {
      display: flex;
      align-items: flex-end;
      gap: 10px;
      width: 100%;
      animation: msgFadeIn 0.28s cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }
    @keyframes msgFadeIn {
      from { opacity: 0; transform: translateY(8px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .msg-row.user {
      justify-content: flex-end;
      flex-direction: column;
      align-items: flex-end;
    }
    .msg-row.bot {
      justify-content: flex-start;
    }

    .avatar-wrap {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      flex-shrink: 0;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      background: ${isDark ? '#1e293b' : '#e2e8f0'};
      border: 1px solid ${borderCol};
      box-shadow: 0 2px 6px rgba(0,0,0,0.12);
    }
    .avatar-wrap img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .avatar-wrap svg {
      width: 18px;
      height: 18px;
      color: ${primary};
    }

    .bubble-container {
      max-width: 78%;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .msg {
      padding: 12px 16px;
      border-radius: 18px;
      font-size: 13.5px;
      line-height: 1.55;
      white-space: pre-wrap;
      word-break: break-word;
      box-shadow: 0 2px 8px rgba(0,0,0,0.06);
    }
    .bot .msg {
      background: ${botBubble};
      color: ${fg};
      border: 1px solid ${borderCol};
      border-bottom-left-radius: 4px;
    }
    .user .msg {
      background: ${userBubble};
      color: #ffffff;
      border-bottom-right-radius: 4px;
      align-self: flex-end;
    }
    .status-receipt {
      font-size: 10.5px;
      color: ${isDark ? '#64748b' : '#94a3b8'};
      margin-top: 3px;
      margin-right: 4px;
    }

    .choices-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 4px;
      align-items: center;
    }
    .choice-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 7px 14px;
      border-radius: 20px;
      border: 1px solid ${isDark ? 'rgba(56, 189, 248, 0.25)' : 'rgba(14, 165, 233, 0.3)'};
      background: ${isDark ? 'rgba(56, 189, 248, 0.08)' : 'rgba(14, 165, 233, 0.08)'};
      color: ${isDark ? '#38bdf8' : '#0284c7'};
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.16s ease;
    }
    .choice-btn:hover {
      background: ${isDark ? 'rgba(56, 189, 248, 0.16)' : 'rgba(14, 165, 233, 0.16)'};
      border-color: ${isDark ? 'rgba(56, 189, 248, 0.45)' : 'rgba(14, 165, 233, 0.5)'};
      transform: translateY(-1px);
    }

    /* Typing indicator */
    .typing-indicator {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 10px 14px;
      border-radius: 16px;
      background: ${isDark ? '#1a2333' : '#ffffff'};
      border: 1px solid ${borderCol};
      width: fit-content;
    }
    .typing-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: ${isDark ? '#94a3b8' : '#64748b'};
      animation: typingPulse 1.4s infinite ease-in-out;
    }
    .typing-dot:nth-child(2) { animation-delay: 0.2s; }
    .typing-dot:nth-child(3) { animation-delay: 0.4s; }
    @keyframes typingPulse {
      0%, 60%, 100% { transform: translateY(0); opacity: 0.4; }
      30% { transform: translateY(-4px); opacity: 1; }
    }

    /* Interactive Center Stage / Bottom Stage for Input */
    .chat-dock {
      position: absolute;
      left: 0;
      right: 0;
      width: 100%;
      max-width: 680px;
      margin: 0 auto;
      padding: 0 20px;
      z-index: 30;
      display: flex;
      flex-direction: column;
      align-items: center;
      transition: bottom 0.55s cubic-bezier(0.16, 1, 0.3, 1),
                  transform 0.55s cubic-bezier(0.16, 1, 0.3, 1);
    }
    /* Centered initial state */
    .chat-dock.center {
      bottom: 50%;
      transform: translateY(50%);
    }
    /* Transitioned bottom state */
    .chat-dock.bottom {
      bottom: 20px;
      transform: translateY(0);
    }

    /* Centered Hero Header (Avatar + Title + Tagline) */
    .hero-meta {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      margin-bottom: 24px;
      transition: opacity 0.35s ease, transform 0.4s ease, max-height 0.4s ease, margin 0.4s ease;
      max-height: 220px;
      opacity: 1;
      transform: scale(1);
    }
    .chat-dock.bottom .hero-meta {
      opacity: 0;
      max-height: 0;
      margin-bottom: 0;
      transform: scale(0.92);
      pointer-events: none;
      overflow: hidden;
    }

    .hero-avatar {
      width: 60px;
      height: 60px;
      border-radius: 50%;
      background: ${isDark ? '#1e293b' : '#f1f5f9'};
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 16px;
      overflow: hidden;
      border: 1px solid ${borderCol};
      box-shadow: 0 4px 16px rgba(0,0,0,0.18);
    }
    .hero-avatar img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .hero-avatar svg {
      width: 30px;
      height: 30px;
      color: ${primary};
    }

    .hero-title {
      font-size: 20px;
      font-weight: 700;
      color: ${fg};
      letter-spacing: -0.02em;
      margin-bottom: 5px;
    }
    .hero-tagline {
      font-size: 13px;
      font-weight: 500;
      color: ${isDark ? '#94a3b8' : '#64748b'};
    }

    /* Pill-style Input Form */
    .input-bar {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 10px;
      background: ${inputBg};
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      border: 1px solid ${isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.12)'};
      border-radius: 9999px;
      padding: 8px 12px 8px 16px;
      box-shadow: 0 8px 28px rgba(0,0,0,0.16);
      transition: border-color 0.2s, box-shadow 0.2s;
    }
    .input-bar:focus-within {
      border-color: ${primary};
      box-shadow: 0 0 0 3px ${isDark ? 'rgba(165,50,49,0.28)' : 'rgba(165,50,49,0.18)'}, 0 10px 30px rgba(0,0,0,0.22);
    }

    .icon-action-btn {
      background: transparent;
      border: none;
      color: ${isDark ? '#94a3b8' : '#64748b'};
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 6px;
      border-radius: 50%;
      transition: color 0.15s, background 0.15s;
      flex-shrink: 0;
    }
    .icon-action-btn:hover {
      color: ${fg};
      background: ${isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'};
    }
    .icon-action-btn svg {
      width: 16px;
      height: 16px;
    }

    .input-bar input {
      flex: 1;
      background: transparent;
      border: none;
      outline: none;
      color: ${fg};
      font-size: 13.5px;
      font-weight: 400;
    }
    .input-bar input::placeholder {
      color: ${isDark ? '#64748b' : '#94a3b8'};
    }

    .send-btn {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      border: none;
      background: ${primary};
      color: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
      transition: transform 0.15s, opacity 0.15s;
    }
    .send-btn:hover:not(:disabled) {
      transform: scale(1.05);
    }
    .send-btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    .send-btn svg {
      width: 15px;
      height: 15px;
    }

    /* Footer Branding */
    .branding-footer {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      margin-top: 10px;
      font-size: 11px;
      font-weight: 500;
      color: ${isDark ? '#64748b' : '#94a3b8'};
    }
    .branding-footer svg {
      width: 12px;
      height: 12px;
      color: #f59e0b;
    }
  </style>
</head>
<body>
  <!-- Header with agent name and share link -->
  <header>
    <div class="header-left">
      <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
        <path stroke-linecap="round" stroke-linejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
      </svg>
      <span>${botName}</span>
    </div>
    <a href="#" class="header-share" id="btnShare" title="Copy share link">
      <span>Share</span>
      <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
        <path stroke-linecap="round" stroke-linejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
      </svg>
    </a>
  </header>

  <div class="app-viewport">
    <!-- Messages Scrollable Viewport -->
    <div id="msgs">
      <div class="date-separator">Today</div>
    </div>

    <!-- Centered to Bottom Chat Dock -->
    <div class="chat-dock center" id="chatDock">
      <div class="hero-meta" id="heroMeta">
        <div class="hero-avatar">
          ${
            botAvatar
              ? `<img src="${botAvatar}" alt="${botName}" />`
              : `<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>`
          }
        </div>
        <div class="hero-title">${botName}</div>
        <div class="hero-tagline">${botTagline}</div>
      </div>

      <div id="pendingFiles" style="width:100%;display:none;flex-wrap:wrap;gap:8px;margin-bottom:8px;"></div>

      <form class="input-bar" id="f">
        <input type="file" id="fileInp" multiple style="display:none" />
        <button type="button" class="icon-action-btn" title="Attach files" id="btnPlus">
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 4v16m8-8H4" />
          </svg>
        </button>
        <input id="inp" placeholder="${placeholder}" autocomplete="off" />
        <button type="button" class="icon-action-btn" title="Voice Input" id="btnMic">
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M19 11a7 7 0 01-14 0m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
          </svg>
        </button>
        <button type="submit" class="send-btn" id="btnSend" title="Send message">
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
          </svg>
        </button>
      </form>

      <div class="branding-footer">
        <svg viewBox="0 0 20 20" fill="currentColor">
          <path fill-rule="evenodd" d="M11.3 1.046A1 1 0 0112 2v5h4a1 1 0 01.82 1.573l-7 10A1 1 0 018 18v-5H4a1 1 0 01-.82-1.573l7-10a1 1 0 011.12-.38z" clip-rule="evenodd" />
        </svg>
        <span>by AgentOS</span>
      </div>
    </div>
  </div>

  <script>
    var sid = null;
    var msgs = document.getElementById('msgs');
    var chatDock = document.getElementById('chatDock');
    var inp = document.getElementById('inp');
    var hasStarted = false;
    var botAvatarUrl = ${JSON.stringify(botAvatar)};
    var initialGreeting = ${JSON.stringify(greeting)};

    function renderAvatar() {
      if (botAvatarUrl) {
        return '<img src="' + botAvatarUrl + '" alt="Bot" />';
      }
      return '<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>';
    }

    function addMessage(text, sender, choices) {
      if (!hasStarted) {
        hasStarted = true;
        chatDock.classList.remove('center');
        chatDock.classList.add('bottom');
        msgs.classList.add('active');
      }

      var row = document.createElement('div');
      row.className = 'msg-row ' + sender;

      if (sender === 'bot') {
        var av = document.createElement('div');
        av.className = 'avatar-wrap';
        av.innerHTML = renderAvatar();
        row.appendChild(av);

        var bubbleWrap = document.createElement('div');
        bubbleWrap.className = 'bubble-container';

        var bubble = document.createElement('div');
        bubble.className = 'msg';
        bubble.textContent = text;
        bubbleWrap.appendChild(bubble);

        if (choices && choices.length > 0) {
          var choicesRow = document.createElement('div');
          choicesRow.className = 'choices-row';
          choices.forEach(function(ch) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'choice-btn';
            btn.textContent = ch.label || ch.text || ch;
            btn.onclick = function() {
              submitMessage(ch.label || ch.text || ch);
            };
            choicesRow.appendChild(btn);
          });
          bubbleWrap.appendChild(choicesRow);
        }

        row.appendChild(bubbleWrap);
      } else {
        var bubble = document.createElement('div');
        bubble.className = 'msg';
        bubble.textContent = text;
        row.appendChild(bubble);

        var receipt = document.createElement('div');
        receipt.className = 'status-receipt';
        receipt.textContent = 'Delivered';
        row.appendChild(receipt);
      }

      msgs.appendChild(row);
      msgs.scrollTop = msgs.scrollHeight;
    }

    function showTyping() {
      var row = document.createElement('div');
      row.className = 'msg-row bot';
      row.id = 'typingRow';

      var av = document.createElement('div');
      av.className = 'avatar-wrap';
      av.innerHTML = renderAvatar();
      row.appendChild(av);

      var indicator = document.createElement('div');
      indicator.className = 'typing-indicator';
      indicator.innerHTML = '<div class="typing-dot"></div><div class="typing-dot"></div><div class="typing-dot"></div>';
      row.appendChild(indicator);

      msgs.appendChild(row);
      msgs.scrollTop = msgs.scrollHeight;
    }

    function hideTyping() {
      var row = document.getElementById('typingRow');
      if (row) row.remove();
    }

    async function submitMessage(txt) {
      if (!txt) return;
      addMessage(txt, 'user');
      showTyping();

      try {
        var r = await fetch('/api/v1/webchat/message', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({ botId: '${botId}', sessionId: sid, message: txt })
        });
        var data = await r.json();
        hideTyping();
        if (data.sessionId) sid = data.sessionId;

        var messagesReceived = data.messages || [];
        if (messagesReceived.length === 0 && initialGreeting) {
          messagesReceived = [initialGreeting];
        }

        messagesReceived.forEach(function(m, i) {
          var isLast = i === messagesReceived.length - 1;
          addMessage(m, 'bot', isLast ? data.choices : []);
        });
      } catch (err) {
        hideTyping();
        addMessage('Connection error. Please try again.', 'bot');
      }
    }

    var pendingFilesEl = document.getElementById('pendingFiles');
    var fileInp = document.getElementById('fileInp');
    var pendingAttachments = [];

    function renderPendingFiles() {
      pendingFilesEl.innerHTML = '';
      if (pendingAttachments.length === 0) {
        pendingFilesEl.style.display = 'none';
        return;
      }
      pendingFilesEl.style.display = 'flex';
      pendingAttachments.forEach(function(item, idx) {
        var chip = document.createElement('div');
        chip.style.cssText = 'display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:10px;font-size:12px;background:${isDark ? '#1e293b' : '#ffffff'};border:1px solid ${borderCol};color:${fg};';
        var label = document.createElement('span');
        label.textContent = item.name;
        label.style.cssText = 'max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
        var rm = document.createElement('button');
        rm.type = 'button';
        rm.textContent = '×';
        rm.style.cssText = 'background:none;border:none;color:inherit;cursor:pointer;font-size:14px;line-height:1;opacity:0.7;';
        rm.onclick = function() {
          pendingAttachments.splice(idx, 1);
          renderPendingFiles();
        };
        chip.appendChild(label);
        chip.appendChild(rm);
        pendingFilesEl.appendChild(chip);
      });
    }

    document.getElementById('btnPlus').addEventListener('click', function() {
      fileInp.click();
    });

    fileInp.addEventListener('change', function(e) {
      var files = Array.prototype.slice.call(e.target.files || []);
      files.forEach(function(f) {
        if (f.size <= 10 * 1024 * 1024) {
          pendingAttachments.push({ name: f.name, size: f.size, type: f.type });
        }
      });
      renderPendingFiles();
      fileInp.value = '';
    });

    document.getElementById('f').addEventListener('submit', function(e) {
      e.preventDefault();
      var txt = inp.value.trim();
      if (!txt && pendingAttachments.length === 0) return;
      var names = pendingAttachments.map(function(f) { return f.name; }).join(', ');
      var payload = txt
        ? (names ? txt + '\\n[Attached: ' + names + ']' : txt)
        : '[Attached file: ' + names + ']';
      inp.value = '';
      pendingAttachments = [];
      renderPendingFiles();
      submitMessage(payload);
    });

    document.getElementById('btnShare').addEventListener('click', function(e) {
      e.preventDefault();
      if (navigator.clipboard) {
        navigator.clipboard.writeText(window.location.href);
        alert('Chat link copied to clipboard!');
      }
    });
  </script>
</body>
</html>`;
  }
}
