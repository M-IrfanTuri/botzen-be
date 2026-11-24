import {
  Injectable,
  Logger,
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { generateText, streamText, LanguageModelV1 } from 'ai';

export interface PromptOptions {
  model?: string;
  provider?: string;
  systemPrompt?: string;
  userPrompt: string;
  temperature?: number;
  providerKey?: string;
  baseUrl?: string;
  organizationId?: string;
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(private configService: ConfigService) {}

  buildKnowledgeContext(
    docs: Array<{ name?: string; contentSnippet?: string }> | undefined,
    query: string,
    limit = 3,
  ): string {
    if (!Array.isArray(docs) || docs.length === 0) return '';
    const terms = query
      .toLowerCase()
      .split(/\W+/)
      .filter((t) => t.length > 2);

    const scored = docs
      .filter((d) => d.contentSnippet && d.contentSnippet.trim().length > 0)
      .map((d) => {
        const hay = `${d.name || ''} ${d.contentSnippet || ''}`.toLowerCase();
        const score = terms.reduce(
          (acc, term) => (hay.includes(term) ? acc + 1 : acc),
          0,
        );
        return { doc: d, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    if (scored.length === 0) return '';
    return scored
      .map(
        ({ doc }) =>
          `### ${doc.name || 'Knowledge Document'}\n${String(doc.contentSnippet).slice(0, 2000)}`,
      )
      .join('\n\n');
  }

  inferProvider(modelName: string, explicitProvider?: string): string {
    if (explicitProvider && explicitProvider.trim().length > 0) {
      return explicitProvider.trim().toLowerCase();
    }
    const lower = modelName.toLowerCase();
    if (lower.startsWith('claude')) return 'anthropic';
    if (lower.startsWith('gemini')) return 'gemini';
    if (lower.startsWith('llama') || lower.startsWith('mixtral') || lower.startsWith('gemma')) {
      return 'groq';
    }
    return 'openai';
  }

  private normalizeModelId(modelName: string): string {
    if (modelName === 'claude-3-5-sonnet') return 'claude-3-5-sonnet-latest';
    return modelName;
  }

  getModel(
    modelName = 'gpt-4o-mini',
    customKey?: string,
    options?: { provider?: string; baseUrl?: string; organizationId?: string },
  ): LanguageModelV1 {
    const resolvedModel = this.normalizeModelId(modelName);
    const provider = this.inferProvider(resolvedModel, options?.provider);

    if (provider === 'anthropic') {
      const apiKey = customKey || this.configService.get<string>('ANTHROPIC_API_KEY');
      if (!apiKey) {
        throw new BadRequestException(
          'No API key configured for Anthropic. Add a BYOK key in Settings -> AI Keys or set ANTHROPIC_API_KEY.',
        );
      }
      const anthropic = createAnthropic({ apiKey });
      return anthropic(resolvedModel);
    }

    if (provider === 'gemini' || provider === 'google') {
      const apiKey = customKey || this.configService.get<string>('GEMINI_API_KEY');
      if (!apiKey) {
        throw new BadRequestException(
          'No API key configured for Google Gemini. Add a BYOK key in Settings -> AI Keys or set GEMINI_API_KEY.',
        );
      }
      const google = createGoogleGenerativeAI({ apiKey });
      return google(resolvedModel);
    }

    if (provider === 'groq') {
      const apiKey = customKey || this.configService.get<string>('GROQ_API_KEY');
      if (!apiKey) {
        throw new BadRequestException(
          'No API key configured for Groq. Add a BYOK key in Settings -> AI Keys or set GROQ_API_KEY.',
        );
      }
      const groq = createOpenAI({
        apiKey,
        baseURL: options?.baseUrl || 'https://api.groq.com/openai/v1',
      });
      return groq(resolvedModel);
    }

    const apiKey = customKey || this.configService.get<string>('OPENAI_API_KEY');
    if (!apiKey) {
      throw new BadRequestException(
        `No API key configured for provider "${provider}". Add a BYOK key in Settings -> AI Keys or set OPENAI_API_KEY.`,
      );
    }
    const openai = createOpenAI({
      apiKey,
      ...(options?.baseUrl ? { baseURL: options.baseUrl } : {}),
      ...(options?.organizationId ? { organization: options.organizationId } : {}),
    });
    return openai(resolvedModel);
  }

  async runPromptWithUsage(
    options: PromptOptions,
  ): Promise<{ text: string; tokensUsed: number }> {
    try {
      const model = this.getModel(options.model, options.providerKey, {
        provider: options.provider,
        baseUrl: options.baseUrl,
        organizationId: options.organizationId,
      });
      const result = await generateText({
        model,
        system: options.systemPrompt,
        prompt: options.userPrompt,
        temperature: options.temperature ?? 0.7,
      });

      return {
        text: result.text,
        tokensUsed: result.usage?.totalTokens ?? 0,
      };
    } catch (err: any) {
      if (err instanceof BadRequestException) {
        throw err;
      }
      this.logger.error(
        `AI generation failed for model "${options.model || 'gpt-4o-mini'}": ${err.message}`,
      );
      throw new InternalServerErrorException(
        `AI generation provider error: ${err.message}`,
      );
    }
  }

  async runPrompt(options: PromptOptions): Promise<string> {
    const res = await this.runPromptWithUsage(options);
    return res.text;
  }

  streamPrompt(options: PromptOptions) {
    const model = this.getModel(options.model, options.providerKey, {
      provider: options.provider,
      baseUrl: options.baseUrl,
      organizationId: options.organizationId,
    });
    return streamText({
      model,
      system: options.systemPrompt,
      prompt: options.userPrompt,
      temperature: options.temperature ?? 0.7,
    });
  }
}

