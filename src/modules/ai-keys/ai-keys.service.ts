import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CryptoService } from '../../common/crypto/crypto.service';
import { AiService } from '../ai/ai.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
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

  async saveKey(dto: SaveKeyDto) {
    const { encryptedText, iv, authTag } = this.cryptoService.encrypt(
      dto.apiKey,
    );
    const provider = dto.provider.toLowerCase();
    const nowIso = new Date().toISOString();

    if (this.usePrisma) {
      try {
        return await this.prisma.lLMProviderKey.upsert({
          where: {
            workspaceId_provider: {
              workspaceId: dto.workspaceId,
              provider,
            },
          },
          update: {
            encryptedKey: encryptedText,
            iv,
            authTag,
            organizationId: dto.organizationId,
            baseUrl: dto.baseUrl,
            selectedModel: dto.selectedModel || 'gpt-4o-mini',
            isValidated: true,
            lastTestedAt: new Date(),
            errorMessage: null,
          },
          create: {
            workspaceId: dto.workspaceId,
            provider,
            encryptedKey: encryptedText,
            iv,
            authTag,
            organizationId: dto.organizationId,
            baseUrl: dto.baseUrl,
            selectedModel: dto.selectedModel || 'gpt-4o-mini',
            isValidated: true,
            lastTestedAt: new Date(),
          },
        });
      } catch {
        this.prisma.isDatabaseConnected = false;
      }
    }

    const idx = this.keysVault.findIndex(
      (k) => k.workspaceId === dto.workspaceId && k.provider === provider,
    );

    const record: StoredProviderKey = {
      id: idx !== -1 ? this.keysVault[idx].id : crypto.randomUUID(),
      workspaceId: dto.workspaceId,
      provider,
      encryptedKey: encryptedText,
      iv,
      authTag,
      organizationId: dto.organizationId || null,
      baseUrl: dto.baseUrl || null,
      selectedModel: dto.selectedModel || 'gpt-4o-mini',
      isValidated: true,
      lastTestedAt: nowIso,
      errorMessage: null,
      createdAt: idx !== -1 ? this.keysVault[idx].createdAt : nowIso,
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
      selectedModel: record.selectedModel,
      isValidated: record.isValidated,
      lastTestedAt: record.lastTestedAt,
    };
  }

  async testConnection(provider: string, apiKey: string, model?: string) {
    try {
      const response = await this.aiService.runPrompt({
        model: model || 'gpt-4o-mini',
        providerKey: apiKey,
        userPrompt: 'Ping test. Reply with "OK".',
      });

      return {
        valid: true,
        success: true,
        model: model || 'gpt-4o-mini',
        message: 'Connection verified successfully.',
        sampleResponse: response,
      };
    } catch (err: any) {
      return {
        valid: false,
        success: false,
        model: model || 'gpt-4o-mini',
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
