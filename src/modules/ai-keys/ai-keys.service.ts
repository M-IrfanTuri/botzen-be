import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CryptoService } from '../../common/crypto/crypto.service';
import { AiService } from '../ai/ai.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { WorkspaceBotsRepository } from '../workspaces/workspace-bots.repository';
import { SaveKeyDto } from './dto/save-key.dto';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

export { SaveKeyDto };

interface StoredProviderKey {
  id: string;
  workspaceId: string;
  provider: string;
  encryptedKey: string;
  iv: string;
  authTag: string;
  organizationId: string | null;
  baseUrl: string | null;
  selectedModel: string;
  isValidated: boolean;
  lastTestedAt: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

@Injectable()
export class AiKeysService implements OnModuleInit {
  private readonly logger = new Logger(AiKeysService.name);
  private readonly vaultFilePath = path.join(
    process.cwd(),
    '.data',
    'ai-keys-vault.json',
  );
  private keysVault: StoredProviderKey[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoService: CryptoService,
    private readonly aiService: AiService,
    private readonly workspacesService: WorkspacesService,
    private readonly workspaceBotsRepo: WorkspaceBotsRepository,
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
        const raw = fs.readFileSync(this.vaultFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        this.keysVault = Array.isArray(parsed.keys) ? parsed.keys : [];
      }
    } catch (err: any) {
      this.logger.warn(`Failed to load AI keys vault: ${err.message}`);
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
        JSON.stringify({ keys: this.keysVault }, null, 2),
        'utf8',
      );
      fs.renameSync(tempPath, this.vaultFilePath);
    } catch (err: any) {
      this.logger.warn(`Failed to persist AI keys vault: ${err.message}`);
    }
  }

  async findAllForUser(user: AuthenticatedUser, workspaceId?: string) {
    const { workspace } =
      await this.workspacesService.resolveAuthorizedWorkspace(
        user,
        workspaceId,
      );
    return this.findAll(workspace.id);
  }

  async findAll(workspaceId: string) {
    let records: StoredProviderKey[] = [];

    if (this.usePrisma) {
      try {
        const dbKeys = await this.prisma.lLMProviderKey.findMany({
          where: { workspaceId },
        });
        records = dbKeys.map((k) => ({
          id: k.id,
          workspaceId: k.workspaceId,
          provider: k.provider,
          encryptedKey: k.encryptedKey,
          iv: k.iv,
          authTag: k.authTag,
          organizationId: k.organizationId,
          baseUrl: k.baseUrl,
          selectedModel: k.selectedModel,
          isValidated: k.isValidated,
          lastTestedAt: k.lastTestedAt ? k.lastTestedAt.toISOString() : null,
          errorMessage: k.errorMessage,
          createdAt: k.createdAt.toISOString(),
          updatedAt: k.updatedAt.toISOString(),
        }));
      } catch {
        this.prisma.isDatabaseConnected = false;
        records = this.keysVault.filter((k) => k.workspaceId === workspaceId);
      }
    } else {
      records = this.keysVault.filter((k) => k.workspaceId === workspaceId);
    }

    const result: Record<string, any> = {};

    for (const k of records) {
      let decrypted = '';
      try {
        decrypted = this.cryptoService.decrypt(
          k.encryptedKey,
          k.iv,
          k.authTag,
        );
      } catch {
        decrypted = '********';
      }

      const masked =
        decrypted.length > 8
          ? `${decrypted.slice(0, 4)}...${decrypted.slice(-4)}`
          : '********';

      result[k.provider] = {
        apiKey: masked,
        organizationId: k.organizationId,
        baseUrl: k.baseUrl,
        selectedModel: k.selectedModel,
        isValidated: k.isValidated,
        lastTestedAt: k.lastTestedAt,
        errorMessage: k.errorMessage,
      };
    }

    return result;
  }

  async saveKeyForUser(user: AuthenticatedUser, dto: SaveKeyDto) {
    const { workspace } =
      await this.workspacesService.resolveAuthorizedWorkspace(
        user,
        dto.workspaceId,
        { requireAdmin: true },
      );

    return this.saveKey({
      ...dto,
      workspaceId: workspace.id,
    });
  }

  private maskSecret(rawKey: string): string {
    if (!rawKey || rawKey === '********') return '********';
    return rawKey.length > 8
      ? `${rawKey.slice(0, 4)}...${rawKey.slice(-4)}`
      : '********';
  }

  private isMaskedPlaceholder(val?: string): boolean {
    if (!val) return false;
    const trimmed = val.trim();
    return trimmed === '********' || (trimmed.includes('...') && trimmed.length <= 16);
  }

  async saveKey(dto: SaveKeyDto) {
    const provider = (dto.provider || '').toLowerCase();
    if (!provider) {
      throw new BadRequestException('Provider is required');
    }

    const rawKey = dto.apiKey?.trim();
    if (rawKey && this.isMaskedPlaceholder(rawKey)) {
      throw new BadRequestException('Invalid API key placeholder');
    }

    const workspaceId = dto.workspaceId || '';
    const nowIso = new Date().toISOString();

    if (this.usePrisma) {
      try {
        const existing = await this.prisma.lLMProviderKey.findUnique({
          where: {
            workspaceId_provider: {
              workspaceId,
              provider,
            },
          },
        });

        if (!rawKey && !existing) {
          throw new BadRequestException('API key is required');
        }

        const encrypted = rawKey
          ? this.cryptoService.encrypt(rawKey)
          : {
              encryptedText: existing!.encryptedKey,
              iv: existing!.iv,
              authTag: existing!.authTag,
            };

        const saved = await this.prisma.lLMProviderKey.upsert({
          where: {
            workspaceId_provider: {
              workspaceId,
              provider,
            },
          },
          update: {
            encryptedKey: encrypted.encryptedText,
            iv: encrypted.iv,
            authTag: encrypted.authTag,
            ...(dto.organizationId !== undefined
              ? { organizationId: dto.organizationId || null }
              : {}),
            ...(dto.baseUrl !== undefined ? { baseUrl: dto.baseUrl || null } : {}),
            ...(dto.selectedModel ? { selectedModel: dto.selectedModel } : {}),
            ...(rawKey ? { isValidated: false, errorMessage: null } : {}),
          },
          create: {
            workspaceId,
            provider,
            encryptedKey: encrypted.encryptedText,
            iv: encrypted.iv,
            authTag: encrypted.authTag,
            organizationId: dto.organizationId || null,
            baseUrl: dto.baseUrl || null,
            selectedModel: dto.selectedModel || 'gpt-4o-mini',
            isValidated: false,
          },
        });

        let masked = '********';
        if (rawKey) {
          masked = this.maskSecret(rawKey);
        } else {
          try {
            masked = this.maskSecret(
              this.cryptoService.decrypt(
                saved.encryptedKey,
                saved.iv,
                saved.authTag,
              ),
            );
          } catch {
            masked = '********';
          }
        }

        return {
          id: saved.id,
          workspaceId: saved.workspaceId,
          provider: saved.provider,
          apiKey: masked,
          hasKey: true,
          organizationId: saved.organizationId,
          baseUrl: saved.baseUrl,
          selectedModel: saved.selectedModel,
          isValidated: saved.isValidated,
          lastTestedAt: saved.lastTestedAt ? saved.lastTestedAt.toISOString() : null,
          errorMessage: saved.errorMessage,
        };
      } catch (err) {
        if (err instanceof BadRequestException) throw err;
        this.prisma.isDatabaseConnected = false;
      }
    }

    const idx = this.keysVault.findIndex(
      (k) => k.workspaceId === workspaceId && k.provider === provider,
    );
    const existingVault = idx !== -1 ? this.keysVault[idx] : null;

    if (!rawKey && !existingVault) {
      throw new BadRequestException('API key is required');
    }

    const encrypted = rawKey
      ? this.cryptoService.encrypt(rawKey)
      : {
          encryptedText: existingVault!.encryptedKey,
          iv: existingVault!.iv,
          authTag: existingVault!.authTag,
        };

    const record: StoredProviderKey = {
      id: existingVault ? existingVault.id : crypto.randomUUID(),
      workspaceId,
      provider,
      encryptedKey: encrypted.encryptedText,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
      organizationId:
        dto.organizationId !== undefined
          ? dto.organizationId || null
          : existingVault?.organizationId || null,
      baseUrl:
        dto.baseUrl !== undefined
          ? dto.baseUrl || null
          : existingVault?.baseUrl || null,
      selectedModel:
        dto.selectedModel || existingVault?.selectedModel || 'gpt-4o-mini',
      isValidated: rawKey ? false : Boolean(existingVault?.isValidated),
      lastTestedAt: rawKey ? null : existingVault?.lastTestedAt || null,
      errorMessage: rawKey ? null : existingVault?.errorMessage || null,
      createdAt: existingVault ? existingVault.createdAt : nowIso,
      updatedAt: nowIso,
    };

    if (idx !== -1) {
      this.keysVault[idx] = record;
    } else {
      this.keysVault.push(record);
    }

    this.persistVault();
    return {
      id: record.id,
      workspaceId: record.workspaceId,
      provider: record.provider,
      apiKey: rawKey ? this.maskSecret(rawKey) : '********',
      hasKey: true,
      organizationId: record.organizationId,
      baseUrl: record.baseUrl,
      selectedModel: record.selectedModel,
      isValidated: record.isValidated,
      lastTestedAt: record.lastTestedAt,
      errorMessage: record.errorMessage,
    };
  }

  async testConnectionForUser(
    user: AuthenticatedUser,
    provider: string,
    dto: { apiKey?: string; model?: string; workspaceId?: string },
  ) {
    const { workspace } =
      await this.workspacesService.resolveAuthorizedWorkspace(
        user,
        dto.workspaceId,
      );
    const normalized = provider.toLowerCase();
    let apiKeyToTest = dto.apiKey?.trim();
    let modelToTest = dto.model;

    if (!apiKeyToTest || this.isMaskedPlaceholder(apiKeyToTest)) {
      const stored = await this.getStoredRecord(workspace.id, normalized);
      if (!stored) {
        return {
          valid: false,
          success: false,
          model: modelToTest || 'gpt-4o-mini',
          message: 'No API key found for this provider. Enter a key first.',
        };
      }
      try {
        apiKeyToTest = this.cryptoService.decrypt(
          stored.encryptedKey,
          stored.iv,
          stored.authTag,
        );
      } catch {
        return {
          valid: false,
          success: false,
          model: modelToTest || stored.selectedModel,
          message: 'Unable to decrypt stored API key. Please re-enter your key.',
        };
      }
      if (!modelToTest) {
        modelToTest = stored.selectedModel;
      }
    }

    const result = await this.testConnection(
      normalized,
      apiKeyToTest,
      modelToTest,
    );

    await this.updateValidationStatus(
      workspace.id,
      normalized,
      result.success,
      result.success ? null : result.message,
    );

    return result;
  }

  private async getStoredRecord(
    workspaceId: string,
    provider: string,
  ): Promise<StoredProviderKey | null> {
    if (this.usePrisma) {
      try {
        const found = await this.prisma.lLMProviderKey.findUnique({
          where: {
            workspaceId_provider: { workspaceId, provider },
          },
        });
        if (!found) return null;
        return {
          id: found.id,
          workspaceId: found.workspaceId,
          provider: found.provider,
          encryptedKey: found.encryptedKey,
          iv: found.iv,
          authTag: found.authTag,
          organizationId: found.organizationId,
          baseUrl: found.baseUrl,
          selectedModel: found.selectedModel,
          isValidated: found.isValidated,
          lastTestedAt: found.lastTestedAt ? found.lastTestedAt.toISOString() : null,
          errorMessage: found.errorMessage,
          createdAt: found.createdAt.toISOString(),
          updatedAt: found.updatedAt.toISOString(),
        };
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }
    return (
      this.keysVault.find(
        (k) => k.workspaceId === workspaceId && k.provider === provider,
      ) || null
    );
  }

  private async updateValidationStatus(
    workspaceId: string,
    provider: string,
    isValidated: boolean,
    errorMessage: string | null,
  ) {
    if (this.usePrisma) {
      try {
        await this.prisma.lLMProviderKey.updateMany({
          where: { workspaceId, provider },
          data: {
            isValidated,
            lastTestedAt: new Date(),
            errorMessage,
          },
        });
        return;
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const idx = this.keysVault.findIndex(
      (k) => k.workspaceId === workspaceId && k.provider === provider,
    );
    if (idx !== -1) {
      this.keysVault[idx] = {
        ...this.keysVault[idx],
        isValidated,
        lastTestedAt: new Date().toISOString(),
        errorMessage,
        updatedAt: new Date().toISOString(),
      };
      this.persistVault();
    }
  }

  private defaultModelForProvider(provider: string): string {
    switch (provider.toLowerCase()) {
      case 'anthropic':
        return 'claude-3-5-haiku-latest';
      case 'gemini':
      case 'google':
        return 'gemini-2.0-flash';
      case 'groq':
        return 'llama-3.1-8b-instant';
      default:
        return 'gpt-4o-mini';
    }
  }

  async getDecryptedProviderConfig(
    workspaceId: string,
    provider?: string,
  ): Promise<{
    provider: string;
    apiKey: string;
    selectedModel: string;
    organizationId: string | null;
    baseUrl: string | null;
  } | null> {
    let records: StoredProviderKey[] = [];

    if (this.usePrisma) {
      try {
        const dbKeys = await this.prisma.lLMProviderKey.findMany({
          where: provider
            ? { workspaceId, provider: provider.toLowerCase() }
            : { workspaceId },
        });
        records = dbKeys.map((k) => ({
          id: k.id,
          workspaceId: k.workspaceId,
          provider: k.provider,
          encryptedKey: k.encryptedKey,
          iv: k.iv,
          authTag: k.authTag,
          organizationId: k.organizationId,
          baseUrl: k.baseUrl,
          selectedModel: k.selectedModel,
          isValidated: k.isValidated,
          lastTestedAt: k.lastTestedAt ? k.lastTestedAt.toISOString() : null,
          errorMessage: k.errorMessage,
          createdAt: k.createdAt.toISOString(),
          updatedAt: k.updatedAt.toISOString(),
        }));
      } catch {
        this.prisma.isDatabaseConnected = false;
        records = this.keysVault.filter(
          (k) =>
            k.workspaceId === workspaceId &&
            (!provider || k.provider === provider.toLowerCase()),
        );
      }
    } else {
      records = this.keysVault.filter(
        (k) =>
          k.workspaceId === workspaceId &&
          (!provider || k.provider === provider.toLowerCase()),
      );
    }

    const picked =
      records.find((r) => r.isValidated) || records[0];
    if (!picked) {
      return null;
    }

    try {
      const apiKey = this.cryptoService.decrypt(
        picked.encryptedKey,
        picked.iv,
        picked.authTag,
      );
      return {
        provider: picked.provider,
        apiKey,
        selectedModel: picked.selectedModel || this.defaultModelForProvider(picked.provider),
        organizationId: picked.organizationId,
        baseUrl: picked.baseUrl,
      };
    } catch {
      return null;
    }
  }

  async completeForUser(
    user: AuthenticatedUser,
    body: {
      workspaceId?: string;
      botId?: string;
      provider?: string;
      model?: string;
      systemPrompt?: string;
      userPrompt: string;
      temperature?: number;
    },
  ) {
    if (!body.userPrompt || !body.userPrompt.trim()) {
      throw new BadRequestException('userPrompt is required');
    }

    const { workspace } =
      await this.workspacesService.resolveAuthorizedWorkspace(
        user,
        body.workspaceId,
      );

    let kbContext = '';
    if (body.botId) {
      const botRecord = await this.workspaceBotsRepo.findBotById(body.botId);
      if (botRecord && botRecord.bot.workspaceId === workspace.id) {
        kbContext = this.aiService.buildKnowledgeContext(
          botRecord.bot.knowledgeDocs,
          body.userPrompt,
        );
      }
    }

    const byok = await this.getDecryptedProviderConfig(
      workspace.id,
      body.provider,
    );

    const resolvedModel =
      body.model ||
      byok?.selectedModel ||
      this.defaultModelForProvider(body.provider || byok?.provider || 'openai');

    const effectiveSystemPrompt = kbContext
      ? `${body.systemPrompt || 'You are a helpful assistant.'}\n\nUse the following Knowledge Base context when relevant:\n${kbContext}`
      : body.systemPrompt;

    const result = await this.aiService.runPromptWithUsage({
      provider: body.provider || byok?.provider,
      model: resolvedModel,
      providerKey: byok?.apiKey,
      baseUrl: byok?.baseUrl || undefined,
      organizationId: byok?.organizationId || undefined,
      systemPrompt: effectiveSystemPrompt,
      userPrompt: body.userPrompt,
      temperature: body.temperature,
    });

    return {
      text: result.text,
      tokensUsed: result.tokensUsed,
      provider: body.provider || byok?.provider || 'openai',
      model: resolvedModel,
    };
  }

  async testConnection(provider: string, apiKey: string, model?: string) {
    const resolvedModel = model || this.defaultModelForProvider(provider);
    try {
      const response = await this.aiService.runPrompt({
        provider,
        model: resolvedModel,
        providerKey: apiKey,
        userPrompt: 'Ping test. Reply with "OK".',
      });

      return {
        valid: true,
        success: true,
        model: resolvedModel,
        message: 'Connection verified successfully.',
        sampleResponse: response,
      };
    } catch (err: any) {
      return {
        valid: false,
        success: false,
        model: resolvedModel,
        message: err.message || 'Connection failed',
      };
    }
  }

  async removeKeyForUser(
    user: AuthenticatedUser,
    provider: string,
    workspaceId?: string,
  ) {
    const { workspace } =
      await this.workspacesService.resolveAuthorizedWorkspace(
        user,
        workspaceId,
        { requireAdmin: true },
      );
    return this.removeKey(workspace.id, provider);
  }

  async removeKey(workspaceId: string, provider: string) {
    const normalized = provider.toLowerCase();

    if (this.usePrisma) {
      try {
        return await this.prisma.lLMProviderKey.deleteMany({
          where: {
            workspaceId,
            provider: normalized,
          },
        });
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    this.keysVault = this.keysVault.filter(
      (k) => !(k.workspaceId === workspaceId && k.provider === normalized),
    );
    this.persistVault();
    return { success: true, provider: normalized };
  }
}
