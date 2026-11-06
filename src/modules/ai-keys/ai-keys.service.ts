import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CryptoService } from '../../common/crypto/crypto.service';
import { AiService } from '../ai/ai.service';
import { SaveKeyDto } from './dto/save-key.dto';

export { SaveKeyDto };

@Injectable()
export class AiKeysService {
  constructor(
    private prisma: PrismaService,
    private cryptoService: CryptoService,
    private aiService: AiService,
  ) {}

  async findAll(workspaceId: string) {
    const keys = await this.prisma.lLMProviderKey.findMany({
      where: { workspaceId },
    });

    const result: Record<string, any> = {};

    for (const k of keys) {
      let decrypted = '';
      try {
        decrypted = this.cryptoService.decrypt(k.encryptedKey, k.iv, k.authTag);
      } catch {
        decrypted = '********';
      }

      // Mask key for security: sk-...XXXX
      const masked = decrypted.length > 8
        ? `${decrypted.slice(0, 4)}...${decrypted.slice(-4)}`
        : '********';

      result[k.provider] = {
        apiKey: masked,
        organizationId: k.organizationId,
        baseUrl: k.baseUrl,
        selectedModel: k.selectedModel,
        isValidated: k.isValidated,
        lastTestedAt: k.lastTestedAt?.toISOString(),
        errorMessage: k.errorMessage,
      };
    }

    return result;
  }

  async saveKey(dto: SaveKeyDto) {
    const { encryptedText, iv, authTag } = this.cryptoService.encrypt(dto.apiKey);

    return this.prisma.lLMProviderKey.upsert({
      where: {
        workspaceId_provider: {
          workspaceId: dto.workspaceId,
          provider: dto.provider.toLowerCase(),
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
        provider: dto.provider.toLowerCase(),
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
        message: 'Connection verified successfully.',
        sampleResponse: response,
      };
    } catch (err: any) {
      return {
        valid: false,
        message: err.message || 'Connection failed',
      };
    }
  }

  async removeKey(workspaceId: string, provider: string) {
    return this.prisma.lLMProviderKey.deleteMany({
      where: {
        workspaceId,
        provider: provider.toLowerCase(),
      },
    });
  }
}

