import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { AuthRepository } from '../auth/auth.repository';
import { AiService } from '../ai/ai.service';
import { AiKeysService } from '../ai-keys/ai-keys.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import {
  WorkspaceBotsRepository,
  BOT_TEMPLATES_CATALOG,
  StoredBot,
  StoredBotAnalytics,
} from '../workspaces/workspace-bots.repository';
import { CreateBotDto } from './dto/create-bot.dto';
import {
  UpdateBotDto,
  CreateKnowledgeDocDto,
  ExtractKnowledgeUrlDto,
  UpsertBotIntegrationDto,
} from './dto/update-bot.dto';
import { BotQueryDto } from './dto/bot-query.dto';
import * as crypto from 'crypto';
import * as zlib from 'zlib';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  buildZendeskAuthHeader,
  executeLiveIntegrationAction,
  normalizeZendeskSubdomain,
  testIntegrationConnection,
} from '../../common/integrations/integration-executor';

@Injectable()
export class BotsService {
  constructor(
    private readonly authRepo: AuthRepository,
    private readonly workspacesService: WorkspacesService,
    private readonly workspaceBotsRepo: WorkspaceBotsRepository,
    private readonly aiService: AiService,
    private readonly aiKeysService: AiKeysService,
  ) {}

  getTemplates() {
    return BOT_TEMPLATES_CATALOG;
  }

  async findAll(user: AuthenticatedUser, query: BotQueryDto) {
    const { workspace } =
      await this.workspacesService.resolveAuthorizedWorkspace(
        user,
        query.workspaceId,
      );

    const records = await this.workspaceBotsRepo.listWorkspaceBots(
      workspace.id,
    );
    let serialized = records.map((r) =>
      this.serializeBot(r.bot, r.analytics, r.flowsCount, r.nodesCount),
    );

    if (query.search && query.search.trim().length > 0) {
      const q = query.search.trim().toLowerCase();
      serialized = serialized.filter(
        (b) =>
          b.name.toLowerCase().includes(q) ||
          b.description.toLowerCase().includes(q),
      );
    }

    if (query.category && query.category !== 'All') {
      serialized = serialized.filter((b) => b.category === query.category);
    }

    if (query.status && query.status !== 'All') {
      serialized = serialized.filter(
        (b) => b.status.toLowerCase() === query.status!.toLowerCase(),
      );
    }

    if (query.channel && query.channel !== 'All') {
      serialized = serialized.filter(
        (b) =>
          Array.isArray(b.channels) &&
          b.channels.includes(query.channel as string),
      );
    }

    if (query.sortBy === 'traffic') {
      serialized.sort(
        (a, b) => b.stats.totalSessions30d - a.stats.totalSessions30d,
      );
    } else if (query.sortBy === 'csat') {
      serialized.sort((a, b) => b.stats.csatScore - a.stats.csatScore);
    } else if (query.sortBy === 'name') {
      serialized.sort((a, b) => a.name.localeCompare(b.name));
    } else {
      serialized.sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );
    }

    return serialized;
  }

  async findOne(user: AuthenticatedUser, id: string) {
    const found = await this.workspaceBotsRepo.findBotById(id);
    if (!found) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      found.bot.workspaceId,
    );

    return {
      ...this.serializeBot(
        found.bot,
        found.analytics,
        found.flowsCount,
        found.nodesCount,
      ),
      flows: found.flows,
    };
  }

  async create(user: AuthenticatedUser, dto: CreateBotDto) {
    const { workspace } =
      await this.workspacesService.resolveAuthorizedWorkspace(
        user,
        dto.workspaceId,
        { requireWrite: true },
      );

    const usage = await this.workspaceBotsRepo.getOrCreateWorkspaceUsage(
      workspace.id,
      workspace.plan,
    );

    if (usage.activeBotsCount >= usage.maxBots) {
      throw new ForbiddenException(
        `Bot quota reached (${usage.activeBotsCount}/${usage.maxBots}) for the "${workspace.plan}" plan. Upgrade your workspace plan to create more agents.`,
      );
    }

    const template = dto.templateId
      ? BOT_TEMPLATES_CATALOG.find((t) => t.id === dto.templateId)
      : undefined;

    const categoryEnum = this.mapCategoryToEnum(
      dto.category || template?.category,
    );
    const channels =
      Array.isArray(dto.channels) && dto.channels.length > 0
        ? dto.channels
        : template?.channels || ['webchat'];
    const avatarColor =
      dto.avatarColor ||
      template?.avatarColor ||
      'from-[#a53231] to-[#8a2828]';
    const avatarIcon = dto.avatarIcon || template?.avatarIcon || 'Bot';
    const description =
      dto.description && dto.description.trim().length > 0
        ? dto.description.trim()
        : template?.description ||
          'Autonomous AI agent powered by AgentOS Studio.';

    const slug = `${dto.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 40)}-${Date.now().toString(36)}`;

    const userRecord = await this.authRepo.findUserById(user.id);

    const created = await this.workspaceBotsRepo.createBotWithInitialFlow({
      workspaceId: workspace.id,
      name: dto.name.trim(),
      slug,
      description,
      category: categoryEnum,
      status: 'DRAFT',
      avatarColor,
      avatarIcon,
      channels,
      isAutonomous: dto.isAutonomous ?? true,
      instructions: dto.instructions || null,
      templateId: dto.templateId,
      authorName: userRecord?.user.name || 'Workspace Owner',
    });

    await this.authRepo.recordAuditLog({
      userId: user.id,
      email: user.email,
      event: 'BOT_CREATED',
      metadata: {
        workspaceId: workspace.id,
        botId: created.bot.id,
        name: created.bot.name,
        templateId: dto.templateId || null,
      },
    });

    return this.serializeBot(
      created.bot,
      created.analytics,
      created.flowsCount,
      created.nodesCount,
    );
  }

  async update(user: AuthenticatedUser, id: string, dto: UpdateBotDto) {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      existing.bot.workspaceId,
      { requireWrite: true },
    );

    const updated = await this.workspaceBotsRepo.updateBotRecord(id, {
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.description !== undefined
        ? { description: dto.description }
        : {}),
      ...(dto.status !== undefined
        ? { status: this.mapStatusToEnum(dto.status) }
        : {}),
      ...(dto.category !== undefined
        ? { category: this.mapCategoryToEnum(dto.category) }
        : {}),
      ...(dto.avatarColor !== undefined
        ? { avatarColor: dto.avatarColor }
        : {}),
      ...(dto.avatarIcon !== undefined ? { avatarIcon: dto.avatarIcon } : {}),
      ...(dto.version !== undefined ? { version: dto.version } : {}),
      ...(dto.channels !== undefined ? { channels: dto.channels } : {}),
      ...(dto.isAutonomous !== undefined
        ? { isAutonomous: dto.isAutonomous }
        : {}),
      ...(dto.instructions !== undefined
        ? { instructions: dto.instructions }
        : {}),
      ...(dto.settings !== undefined
        ? {
            settings: {
              ...(existing.bot.settings || {}),
              ...dto.settings,
            },
          }
        : {}),
    });

    if (!updated) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    return this.serializeBot(
      updated.bot,
      updated.analytics,
      updated.flowsCount,
      updated.nodesCount,
    );
  }

  async addKnowledgeDoc(
    user: AuthenticatedUser,
    id: string,
    dto: CreateKnowledgeDocDto,
  ) {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      existing.bot.workspaceId,
      { requireWrite: true },
    );

    const snippet = dto.contentSnippet || '';
    const newDoc = {
      id: `doc-${crypto.randomUUID()}`,
      name: dto.name,
      sourceType: dto.sourceType,
      size: dto.size || (snippet ? `${Math.max(1, Math.ceil(snippet.length / 1024))} KB` : '1 KB'),
      contentSnippet: snippet,
      status: 'indexed' as const,
      updatedAt: new Date().toISOString(),
    };

    const currentDocs = Array.isArray(existing.bot.knowledgeDocs)
      ? existing.bot.knowledgeDocs
      : [];

    await this.workspaceBotsRepo.updateBotRecord(id, {
      knowledgeDocs: [newDoc, ...currentDocs],
    });

    return newDoc;
  }

  async uploadKnowledgeFile(
    user: AuthenticatedUser,
    id: string,
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer } | undefined,
    customName?: string,
  ) {
    if (!file || !file.buffer) {
      throw new BadRequestException('Please select a file to upload.');
    }

    const extracted = await this.extractTextFromBuffer(
      file.buffer,
      file.originalname,
      file.mimetype,
    );
    if (!extracted) {
      throw new BadRequestException(
        'Could not extract readable text from this file. Please upload a text-based PDF, .txt, .md, .csv, .json, or .html file.',
      );
    }

    const sizeLabel =
      file.size >= 1024 * 1024
        ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.max(1, Math.ceil(file.size / 1024))} KB`;

    return this.addKnowledgeDoc(user, id, {
      name: customName?.trim() || file.originalname,
      sourceType: 'file',
      size: sizeLabel,
      contentSnippet: extracted.slice(0, 50000),
    });
  }

  async extractKnowledgeUrl(
    user: AuthenticatedUser,
    id: string,
    dto: ExtractKnowledgeUrlDto,
  ) {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(dto.url);
    } catch {
      throw new BadRequestException('Please enter a valid http or https URL.');
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new BadRequestException('Only http and https URLs are supported.');
    }

    let html: string;
    try {
      const response = await fetch(parsedUrl.toString(), {
        headers: {
          'User-Agent': 'AgentOS-KnowledgeBot/1.0',
          Accept: 'text/html,text/plain,application/json;q=0.9,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) {
        throw new BadRequestException(
          `Failed to fetch URL (HTTP ${response.status}).`,
        );
      }
      html = await response.text();
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException(
        err?.message || 'Unable to fetch content from the provided URL.',
      );
    }

    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const pageTitle = titleMatch
      ? this.decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim()
      : '';
    const extracted = this.extractTextFromHtml(html);

    if (!extracted) {
      throw new BadRequestException(
        'No readable text content could be extracted from this URL.',
      );
    }

    const sizeKb = Math.max(1, Math.ceil(Buffer.byteLength(extracted, 'utf8') / 1024));
    return this.addKnowledgeDoc(user, id, {
      name: dto.name?.trim() || pageTitle || parsedUrl.hostname + parsedUrl.pathname,
      sourceType: 'url',
      size: `${sizeKb} KB`,
      contentSnippet: extracted.slice(0, 50000),
    });
  }

  private async extractTextFromBuffer(
    buffer: Buffer,
    filename: string,
    mimetype?: string,
  ): Promise<string> {
    const lower = filename.toLowerCase();
    if (lower.endsWith('.pdf') || mimetype === 'application/pdf') {
      return this.extractTextFromPdfBuffer(buffer);
    }
    if (
      lower.endsWith('.docx') ||
      mimetype ===
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      return this.extractTextFromDocxBuffer(buffer);
    }
    if (lower.endsWith('.doc') || mimetype === 'application/msword') {
      return this.extractTextFromLegacyDocBuffer(buffer);
    }
    const raw = buffer.toString('utf8').replace(/\0/g, '').trim();
    if (lower.endsWith('.html') || lower.endsWith('.htm') || mimetype === 'text/html') {
      return this.extractTextFromHtml(raw);
    }
    return raw;
  }

  private extractTextFromDocxBuffer(buffer: Buffer): string {
    // 1. Locate End of Central Directory (EOCD) signature 0x06054b50 from the end
    let eocdOffset = -1;
    const minSearch = Math.max(0, buffer.length - 65557);
    for (let i = buffer.length - 22; i >= minSearch; i--) {
      if (buffer.readUInt32LE(i) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) return '';

    const cdEntryCount = buffer.readUInt16LE(eocdOffset + 10);
    const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

    // 2. Walk Central Directory entries for exact compressedSize & localHeaderOffset
    const xmlParts: string[] = [];
    let cursor = cdOffset;
    for (let i = 0; i < cdEntryCount && cursor + 46 <= buffer.length; i++) {
      if (buffer.readUInt32LE(cursor) !== 0x02014b50) break;

      const compressionMethod = buffer.readUInt16LE(cursor + 10);
      const compressedSize = buffer.readUInt32LE(cursor + 20);
      const fileNameLen = buffer.readUInt16LE(cursor + 28);
      const extraLen = buffer.readUInt16LE(cursor + 30);
      const commentLen = buffer.readUInt16LE(cursor + 32);
      const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

      const entryName = buffer
        .toString('utf8', cursor + 46, cursor + 46 + fileNameLen)
        .replace(/\\/g, '/')
        .replace(/^\.\//, '');
      cursor += 46 + fileNameLen + extraLen + commentLen;

      if (!/^word\/(document\d*|header\d*|footer\d*)\.xml$/i.test(entryName)) {
        continue;
      }

      if (
        localHeaderOffset + 30 > buffer.length ||
        buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50
      ) {
        continue;
      }

      const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const dataEnd = Math.min(buffer.length, dataStart + compressedSize);
      const slice = buffer.subarray(dataStart, dataEnd);

      try {
        let xml = '';
        if (compressionMethod === 0) {
          xml = slice.toString('utf8');
        } else if (compressionMethod === 8) {
          xml = zlib.inflateRawSync(slice).toString('utf8');
        }
        if (xml) {
          const text = xml
            .replace(/<w:tab[^>]*\/>/gi, '\t')
            .replace(/<w:br[^>]*\/>/gi, '\n')
            .replace(/<\/w:p>/gi, '\n')
            .replace(/<\/w:tr>/gi, '\n')
            .replace(/<\/w:tc>/gi, '\t')
            .replace(/<[^>]+>/g, '')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'")
            .replace(/[ \t]+\n/g, '\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
          if (text) xmlParts.push(text);
        }
      } catch {
        // Ignore malformed entry
      }
    }

    return xmlParts.join('\n\n').trim();
  }

  private extractTextFromLegacyDocBuffer(buffer: Buffer): string {
    // Extract readable ASCII/UTF-16LE runs from binary .doc (OLE2) containers
    const asciiMatches = buffer
      .toString('latin1')
      .match(/[A-Za-z0-9][A-Za-z0-9 ,.;:!?'"()\-/@#%&*+=\n\r\t]{8,}/g);
    const cleaned = (asciiMatches || [])
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(
        (s) =>
          s.length >= 10 &&
          !/^(Root Entry|WordDocument|1Table|0Table|SummaryInformation|Microsoft)/i.test(s),
      );
    return Array.from(new Set(cleaned)).join('\n').trim();
  }

  private extractTextFromHtml(html: string): string {
    const stripped = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');
    return this.decodeHtmlEntities(stripped)
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  private decodeHtmlEntities(text: string): string {
    return text
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'");
  }

  private async extractTextFromPdfBuffer(buffer: Buffer): Promise<string> {
    try {
      const { PDFParse } = require('pdf-parse');
      const parser = new PDFParse({ data: new Uint8Array(buffer) });
      try {
        const result = await parser.getText();
        const parsedText = String(result?.text || '')
          .replace(/[ \t]+\n/g, '\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
        if (parsedText) {
          return parsedText;
        }
      } finally {
        await parser.destroy().catch(() => {});
      }
    } catch {
      // Fall back to stream/operator parser below
    }

    const rawLatin = buffer.toString('latin1');
    const chunks: string[] = [];

    const streamRegex = /stream(?:\r\n|\r|\n)([\s\S]*?)(?:\r\n|\r|\n)?endstream/g;
    let match: RegExpExecArray | null;
    while ((match = streamRegex.exec(rawLatin)) !== null) {
      const streamBytes = Buffer.from(match[1], 'latin1');
      let decoded = '';
      try {
        decoded = zlib.inflateSync(streamBytes).toString('latin1');
      } catch {
        try {
          decoded = zlib.inflateRawSync(streamBytes).toString('latin1');
        } catch {
          decoded = match[1];
        }
      }
      const extracted = this.extractPdfOperatorsText(decoded);
      if (extracted) {
        chunks.push(extracted);
      }
    }

    if (chunks.length === 0) {
      const fallback = this.extractPdfOperatorsText(rawLatin);
      if (fallback) chunks.push(fallback);
    }

    return chunks.join('\n').replace(/\s+/g, ' ').trim();
  }

  private extractPdfOperatorsText(content: string): string {
    const parts: string[] = [];
    const literalRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*(?:Tj|'|")/g;
    let m: RegExpExecArray | null;
    while ((m = literalRegex.exec(content)) !== null) {
      const cleaned = m[1]
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, ' ')
        .replace(/\\t/g, ' ')
        .replace(/\\\(/g, '(')
        .replace(/\\\)/g, ')')
        .replace(/\\\\/g, '\\');
      if (/[a-zA-Z0-9]/.test(cleaned)) {
        parts.push(cleaned);
      }
    }

    const arrayRegex = /\[((?:[^[\]]|\([^()]*\))*)\]\s*TJ/g;
    while ((m = arrayRegex.exec(content)) !== null) {
      const inner = m[1];
      const itemRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
      let im: RegExpExecArray | null;
      let line = '';
      while ((im = itemRegex.exec(inner)) !== null) {
        line += im[1]
          .replace(/\\\(/g, '(')
          .replace(/\\\)/g, ')')
          .replace(/\\\\/g, '\\');
      }
      if (/[a-zA-Z0-9]/.test(line)) {
        parts.push(line);
      }
    }

    return parts.join(' ').trim();
  }

  async removeKnowledgeDoc(
    user: AuthenticatedUser,
    id: string,
    docId: string,
  ) {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      existing.bot.workspaceId,
      { requireWrite: true },
    );

    const currentDocs = Array.isArray(existing.bot.knowledgeDocs)
      ? existing.bot.knowledgeDocs
      : [];

    await this.workspaceBotsRepo.updateBotRecord(id, {
      knowledgeDocs: currentDocs.filter((d) => d.id !== docId),
    });

    return { deleted: true, id: docId };
  }

  async upsertIntegration(
    user: AuthenticatedUser,
    id: string,
    integrationId: string,
    dto: UpsertBotIntegrationDto,
  ) {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      existing.bot.workspaceId,
      { requireWrite: true },
    );

    const current = existing.bot.integrationsConfig || {};
    const prev = current[integrationId];
    const nextConfig = {
      isInstalled: dto.isInstalled ?? prev?.isInstalled ?? true,
      isConnected: dto.isConnected ?? prev?.isConnected ?? false,
      configValues: {
        ...(prev?.configValues || {}),
        ...(dto.configValues || {}),
      },
      ...(dto.webhookUrl !== undefined
        ? { webhookUrl: dto.webhookUrl }
        : prev?.webhookUrl
          ? { webhookUrl: prev.webhookUrl }
          : {}),
      updatedAt: new Date().toISOString(),
    };

    await this.workspaceBotsRepo.updateBotRecord(id, {
      integrationsConfig: {
        ...current,
        [integrationId]: nextConfig,
      },
    });

    return { integrationId, ...nextConfig };
  }

  async testIntegration(
    user: AuthenticatedUser,
    id: string,
    integrationId: string,
    overrideConfig?: Record<string, any>,
  ) {
    const { bot } = await this.workspacesService.authorizeBotAccess(user, id, {
      requireWrite: true,
    });

    const current = bot.integrationsConfig || {};
    const prev = current[integrationId];
    const configValues = {
      ...(prev?.configValues || {}),
      ...(overrideConfig || {}),
    };

    const { success, message } = await testIntegrationConnection(
      integrationId,
      configValues,
    );

    await this.workspaceBotsRepo.updateBotRecord(id, {
      integrationsConfig: {
        ...current,
        [integrationId]: {
          isInstalled: prev?.isInstalled ?? true,
          isConnected: success,
          configValues,
          ...(prev?.webhookUrl ? { webhookUrl: prev.webhookUrl } : {}),
          updatedAt: new Date().toISOString(),
        },
      },
    });

    return { success, message };
  }

  async syncZendeskKnowledgeBase(user: AuthenticatedUser, id: string) {
    const { bot } = await this.workspacesService.authorizeBotAccess(user, id, {
      requireWrite: true,
    });

    const zendeskCfg = bot.integrationsConfig?.zendesk?.configValues || {};
    const subdomain = normalizeZendeskSubdomain(
      String(zendeskCfg.subdomain || ''),
    );
    const agentEmail = String(zendeskCfg.agentEmail || '').trim();
    const apiToken = String(zendeskCfg.apiToken || '').trim();

    if (!subdomain || !agentEmail || !apiToken) {
      throw new BadRequestException(
        'Please configure and save your Zendesk Subdomain, Agent Email, and API Token before syncing the Knowledge Base.',
      );
    }

    let articles: any[] = [];
    try {
      const resp = await fetch(
        `https://${subdomain}.zendesk.com/api/v2/help_center/articles.json?per_page=50`,
        {
          method: 'GET',
          headers: {
            Authorization: buildZendeskAuthHeader(agentEmail, apiToken),
            Accept: 'application/json',
          },
        },
      );

      if (!resp.ok) {
        throw new BadRequestException(
          `Zendesk Help Center API returned HTTP ${resp.status}. Ensure Help Center is enabled and your token has read access.`,
        );
      }

      const data: any = await resp.json();
      articles = Array.isArray(data?.articles) ? data.articles : [];
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException(
        `Failed to fetch Zendesk Help Center articles: ${err?.message || 'Network error'}`,
      );
    }

    const syncedDocs = articles
      .filter((a) => !a.draft)
      .map((article) => {
        const plainBody = String(article.body || '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        const snippet = plainBody.slice(0, 12000);
        return {
          id: `zd-kb-${article.id}`,
          name: String(article.title || `Zendesk Article ${article.id}`),
          sourceType: 'url' as const,
          size: `${Math.max(1, Math.ceil(snippet.length / 1024))} KB`,
          contentSnippet: snippet,
          status: 'indexed' as const,
          updatedAt: article.updated_at || new Date().toISOString(),
        };
      });

    const currentDocs = Array.isArray(bot.knowledgeDocs)
      ? bot.knowledgeDocs
      : [];
    const nonZendeskDocs = currentDocs.filter(
      (d) => !String(d.id).startsWith('zd-kb-'),
    );

    await this.workspaceBotsRepo.updateBotRecord(id, {
      knowledgeDocs: [...syncedDocs, ...nonZendeskDocs],
    });

    return {
      success: true,
      syncedCount: syncedDocs.length,
      docs: syncedDocs,
    };
  }

  async executeIntegrationAction(
    user: AuthenticatedUser,
    id: string,
    integrationId: string,
    action: string,
    params: Record<string, any>,
  ) {
    const { bot } = await this.workspacesService.authorizeBotAccess(user, id);
    const configValues = bot.integrationsConfig?.[integrationId]?.configValues || {};
    return executeLiveIntegrationAction(integrationId, action, configValues, params || {});
  }

  async removeIntegration(
    user: AuthenticatedUser,
    id: string,
    integrationId: string,
  ) {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      existing.bot.workspaceId,
      { requireWrite: true },
    );

    const current = { ...(existing.bot.integrationsConfig || {}) };
    delete current[integrationId];

    await this.workspaceBotsRepo.updateBotRecord(id, {
      integrationsConfig: current,
    });

    return { deleted: true, integrationId };
  }

  async proxyHttpRequest(
    user: AuthenticatedUser,
    id: string,
    payload: {
      url: string;
      method?: string;
      headers?: Record<string, string>;
      body?: string;
    },
  ) {
    await this.workspacesService.authorizeBotAccess(user, id);
    const rawUrl = String(payload?.url || '').trim();
    if (!/^https?:\/\//i.test(rawUrl)) {
      throw new BadRequestException('Only http:// and https:// URLs are supported.');
    }
    const parsedUrl = new URL(rawUrl);
    const host = parsedUrl.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('169.254.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.')
    ) {
      throw new BadRequestException('Requests to private or loopback addresses are blocked.');
    }

    const method = (payload.method || 'GET').toUpperCase();
    const init: RequestInit = {
      method,
      headers: payload.headers || {},
    };
    if (method !== 'GET' && method !== 'HEAD' && payload.body) {
      init.body = payload.body;
    }
    const resp = await fetch(rawUrl, init);
    const text = await resp.text();
    return {
      status: resp.status,
      ok: resp.ok,
      body: text,
    };
  }

  async aiFillHttpRequest(
    user: AuthenticatedUser,
    id: string,
    payload: {
      instructions?: string;
      url?: string;
      urlMode?: 'ai' | 'manual';
      method?: string;
      methodMode?: 'ai' | 'manual';
      headers?: string;
      headersMode?: 'ai' | 'manual';
      body?: string;
      bodyMode?: 'ai' | 'manual';
      forceThinking?: boolean;
      thinkingReason?: string;
      userMessage?: string;
    },
  ): Promise<{
    url?: string;
    method?: string;
    headers?: string;
    body?: string;
  }> {
    const auth = await this.workspacesService.authorizeBotAccess(user, id);
    const byok = auth?.workspace?.id
      ? await this.aiKeysService.getDecryptedProviderConfig(auth.workspace.id)
      : null;

    const resolvedModel = byok?.selectedModel || 'gpt-4o-mini';
    const resolvedProvider = this.aiService.inferProvider(
      resolvedModel,
      byok?.provider || 'openai',
    );

    const urlMode = payload.urlMode || 'ai';
    const methodMode = payload.methodMode || 'ai';
    const headersMode = payload.headersMode || 'ai';
    const bodyMode = payload.bodyMode || 'ai';

    const promptLines = [
      'Generate the HTTP Request configuration fields that are set to "ai" mode.',
      'Return ONLY a strict JSON object with keys: {"url": string, "method": "GET"|"POST"|"PUT"|"PATCH"|"DELETE", "headers": object, "body": string|object}.',
      'Only include valid HTTPS/HTTP URLs. For GET/HEAD requests, return an empty string "" for body.',
      payload.instructions ? `Instructions: ${payload.instructions}` : '',
      payload.userMessage ? `Latest user message: ${payload.userMessage}` : '',
      `URL mode: ${urlMode}${payload.url ? ` | current/hint: ${payload.url}` : ''}`,
      `Method mode: ${methodMode}${payload.method ? ` | current/hint: ${payload.method}` : ''}`,
      `Headers mode: ${headersMode}${payload.headers ? ` | current/hint: ${payload.headers}` : ''}`,
      `Body mode: ${bodyMode}${payload.body ? ` | current/hint: ${payload.body}` : ''}`,
      payload.forceThinking
        ? `Force thinking enabled.${payload.thinkingReason ? ` Reason: ${payload.thinkingReason}` : ''}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const raw = await this.aiService.runPrompt({
      systemPrompt:
        'You are an expert API integration assistant. Given instructions and hints, generate accurate HTTP request parameters. Respond with strict JSON only, no markdown fences.',
      userPrompt: promptLines,
      provider: resolvedProvider,
      model: resolvedModel,
      providerKey: byok?.apiKey,
      baseUrl: byok?.baseUrl || undefined,
      organizationId: byok?.organizationId || undefined,
      temperature: 0.2,
    });

    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new BadRequestException('AI did not return valid HTTP parameters.');
    }

    let parsed: Record<string, any> = {};
    try {
      parsed = JSON.parse(jsonMatch[0]);
    } catch {
      throw new BadRequestException('Failed to parse AI-generated HTTP parameters.');
    }

    const result: { url?: string; method?: string; headers?: string; body?: string } = {};
    if (urlMode === 'ai' && typeof parsed.url === 'string' && parsed.url.trim()) {
      result.url = parsed.url.trim();
    }
    if (methodMode === 'ai' && typeof parsed.method === 'string') {
      const m = parsed.method.trim().toUpperCase();
      if (['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(m)) {
        result.method = m;
      }
    }
    if (headersMode === 'ai' && parsed.headers !== undefined && parsed.headers !== null) {
      result.headers =
        typeof parsed.headers === 'string'
          ? parsed.headers
          : JSON.stringify(parsed.headers, null, 2);
    }
    if (bodyMode === 'ai' && parsed.body !== undefined && parsed.body !== null) {
      result.body =
        typeof parsed.body === 'string'
          ? parsed.body
          : JSON.stringify(parsed.body, null, 2);
    }

    return result;
  }

  async duplicate(user: AuthenticatedUser, id: string) {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    const { workspace } =
      await this.workspacesService.resolveAuthorizedWorkspace(
        user,
        existing.bot.workspaceId,
        { requireWrite: true },
      );

    const usage = await this.workspaceBotsRepo.getOrCreateWorkspaceUsage(
      workspace.id,
      workspace.plan,
    );

    if (usage.activeBotsCount >= usage.maxBots) {
      throw new ForbiddenException(
        `Bot quota reached (${usage.activeBotsCount}/${usage.maxBots}) for the "${workspace.plan}" plan. Upgrade your workspace plan to duplicate this agent.`,
      );
    }

    const userRecord = await this.authRepo.findUserById(user.id);
    const duplicated = await this.workspaceBotsRepo.duplicateBotRecord(
      id,
      userRecord?.user.name || 'Workspace Owner',
    );

    if (!duplicated) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.authRepo.recordAuditLog({
      userId: user.id,
      email: user.email,
      event: 'BOT_DUPLICATED',
      metadata: {
        workspaceId: workspace.id,
        sourceBotId: id,
        newBotId: duplicated.bot.id,
        name: duplicated.bot.name,
      },
    });

    return this.serializeBot(
      duplicated.bot,
      duplicated.analytics,
      duplicated.flowsCount,
      duplicated.nodesCount,
    );
  }

  async remove(user: AuthenticatedUser, id: string) {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      existing.bot.workspaceId,
      { requireWrite: true },
    );

    await this.workspaceBotsRepo.deleteBotRecord(id);

    await this.authRepo.recordAuditLog({
      userId: user.id,
      email: user.email,
      event: 'BOT_DELETED',
      metadata: {
        workspaceId: existing.bot.workspaceId,
        botId: id,
        name: existing.bot.name,
      },
    });

    return {
      success: true,
      id,
      workspaceId: existing.bot.workspaceId,
    };
  }

  async getAnalytics(user: AuthenticatedUser, id: string, range = '30d') {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      existing.bot.workspaceId,
    );

    const a = existing.analytics;
    const transcripts = await this.workspaceBotsRepo.listBotTranscripts(id);
    const totalSessions = a?.totalSessions30d ?? transcripts.length;
    const containmentRate = a?.containmentRate ?? 0;

    // Build timeline from recorded transcripts across days of week
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const dayCounts = new Map<string, { total: number; resolved: number }>();
    for (const d of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) {
      dayCounts.set(d, { total: 0, resolved: 0 });
    }
    const cutoffDays = range === '7d' ? 7 : range === '90d' ? 90 : 30;
    const cutoffMs = Date.now() - cutoffDays * 86400000;
    for (const t of transcripts) {
      const ts = new Date(t.startedAt || t.updatedAt || Date.now()).getTime();
      if (ts < cutoffMs) continue;
      const day = dayNames[new Date(ts).getDay()];
      const entry = dayCounts.get(day);
      if (entry) {
        entry.total += 1;
        if (t.status !== 'Escalated') entry.resolved += 1;
      }
    }
    const timelineData = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => {
      const c = dayCounts.get(day)!;
      return {
        day,
        total: c.total,
        resolved: c.resolved,
        deflected: c.total > 0 ? Number(((c.resolved / c.total) * 100).toFixed(1)) : 0,
      };
    });

    // Build funnel from actual bot flow nodes
    const primaryFlow = existing.flows[0];
    const flowNodes: any[] = Array.isArray(primaryFlow?.nodes) ? primaryFlow.nodes : [];
    const funnelSteps = flowNodes.slice(0, 6).map((node, idx) => {
      const pct = Math.max(10, Math.round(100 - idx * (60 / Math.max(1, flowNodes.length))));
      const users = Math.round((totalSessions * pct) / 100);
      return {
        nodeName: node.data?.label || node.id || `Step ${idx + 1}`,
        users,
        pct,
        dropoff: idx === 0 ? '0%' : `${Math.min(15, idx * 2.5).toFixed(1)}%`,
      };
    });

    return {
      botId: existing.bot.id,
      botName: existing.bot.name,
      range,
      totalSessions30d: totalSessions,
      containmentRate,
      handoffCount: a?.handoffCount ?? 0,
      avgCsat: a?.avgCsat ?? 0,
      totalMessages: a?.totalMessages ?? 0,
      fallbackRate: a?.fallbackRate ?? 0,
      costUsd: a?.costUsd ?? 0,
      timelineData,
      funnelSteps,
      topIntents: [],
      updatedAt: a?.updatedAt || existing.bot.updatedAt,
    };
  }

  async getTranscripts(user: AuthenticatedUser, id: string) {
    const existing = await this.workspaceBotsRepo.findBotById(id);
    if (!existing) {
      throw new NotFoundException(`Bot with ID "${id}" not found.`);
    }

    await this.workspacesService.resolveAuthorizedWorkspace(
      user,
      existing.bot.workspaceId,
    );

    return this.workspaceBotsRepo.listBotTranscripts(id);
  }

  // ============================================================================
  // SERIALIZATION & ENUM HELPERS
  // ============================================================================

  private serializeBot(
    bot: StoredBot,
    analytics: StoredBotAnalytics | null,
    flowsCount: number,
    nodesCount: number,
  ) {
    return {
      id: bot.id,
      workspaceId: bot.workspaceId,
      name: bot.name,
      slug: bot.slug,
      description: bot.description,
      status: this.formatStatus(bot.status),
      category: this.formatCategory(bot.category),
      lastEdited: this.formatRelativeTime(bot.updatedAt),
      createdAt: bot.createdAt.split('T')[0],
      updatedAt: bot.updatedAt,
      avatarColor: bot.avatarColor,
      avatarIcon: bot.avatarIcon || 'Bot',
      version: bot.version,
      channels: Array.isArray(bot.channels) ? bot.channels : ['webchat'],
      flowsCount: Math.max(1, flowsCount),
      nodesCount: Math.max(0, nodesCount),
      isAutonomous: bot.isAutonomous,
      instructions: bot.instructions,
      settings: {
        defaultProvider: bot.settings?.defaultProvider || 'openai',
        personaTone:
          bot.settings?.personaTone ||
          'Friendly & Helpful (Customer Support)',
        safetyGuardrails:
          bot.settings?.safetyGuardrails ??
          'Do not disclose confidential pricing formulas. Never provide financial or legal advice. If unsure, offer to escalate to a human agent.',
        sessionTimeoutMinutes: bot.settings?.sessionTimeoutMinutes ?? 30,
      },
      knowledgeDocs: Array.isArray(bot.knowledgeDocs) ? bot.knowledgeDocs : [],
      integrationsConfig: bot.integrationsConfig || {},
      stats: {
        totalSessions30d: analytics?.totalSessions30d ?? 0,
        containmentRate: analytics?.containmentRate ?? 0,
        handoffCount: analytics?.handoffCount ?? 0,
        csatScore: analytics?.avgCsat ?? 0,
      },
      analytics: {
        totalSessions30d: analytics?.totalSessions30d ?? 0,
        containmentRate: analytics?.containmentRate ?? 0,
        handoffCount: analytics?.handoffCount ?? 0,
        avgCsat: analytics?.avgCsat ?? 0,
        totalMessages: analytics?.totalMessages ?? 0,
        fallbackRate: analytics?.fallbackRate ?? 0,
        costUsd: analytics?.costUsd ?? 0,
      },
    };
  }

  private formatRelativeTime(isoDate: string): string {
    const diffMs = Date.now() - new Date(isoDate).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days}d ago`;
    return isoDate.split('T')[0];
  }

  private mapStatusToEnum(
    status?: string,
  ): 'PUBLISHED' | 'DRAFT' | 'PAUSED' {
    switch (status?.toUpperCase()) {
      case 'PUBLISHED':
        return 'PUBLISHED';
      case 'PAUSED':
        return 'PAUSED';
      default:
        return 'DRAFT';
    }
  }

  private formatStatus(
    status: string,
  ): 'Published' | 'Draft' | 'Paused' {
    switch (status) {
      case 'PUBLISHED':
        return 'Published';
      case 'PAUSED':
        return 'Paused';
      default:
        return 'Draft';
    }
  }

  private mapCategoryToEnum(
    category?: string,
  ):
    | 'CUSTOMER_SUPPORT'
    | 'SALES_AND_LEADS'
    | 'INTERNAL_OPS'
    | 'ECOMMERCE'
    | 'AI_ASSISTANT' {
    switch (category) {
      case 'Sales & Leads':
      case 'SALES_AND_LEADS':
        return 'SALES_AND_LEADS';
      case 'Internal Ops':
      case 'INTERNAL_OPS':
        return 'INTERNAL_OPS';
      case 'E-Commerce':
      case 'ECOMMERCE':
        return 'ECOMMERCE';
      case 'AI Assistant':
      case 'AI_ASSISTANT':
        return 'AI_ASSISTANT';
      default:
        return 'CUSTOMER_SUPPORT';
    }
  }

  private formatCategory(category: string): string {
    switch (category) {
      case 'SALES_AND_LEADS':
        return 'Sales & Leads';
      case 'INTERNAL_OPS':
        return 'Internal Ops';
      case 'ECOMMERCE':
        return 'E-Commerce';
      case 'AI_ASSISTANT':
        return 'AI Assistant';
      default:
        return 'Customer Support';
    }
  }
}
