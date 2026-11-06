import { Injectable, Logger, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { generateText, streamText, LanguageModelV1 } from 'ai';

export interface PromptOptions {
  model?: string;
  systemPrompt?: string;
  userPrompt: string;
  temperature?: number;
  providerKey?: string;
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(private configService: ConfigService) {}

  getModel(modelName = 'gpt-4o-mini', customKey?: string): LanguageModelV1 {
    const lower = modelName.toLowerCase();

    if (lower.startsWith('claude')) {
      const apiKey = customKey || this.configService.get<string>('ANTHROPIC_API_KEY') || 'mock-key';
      const anthropic = createAnthropic({ apiKey });
      return anthropic(modelName);
    }

    if (lower.startsWith('gemini')) {
      const apiKey = customKey || this.configService.get<string>('GEMINI_API_KEY') || 'mock-key';
      const google = createGoogleGenerativeAI({ apiKey });
      return google(modelName);
    }

    // Default to OpenAI / OpenAI-compatible
    const apiKey = customKey || this.configService.get<string>('OPENAI_API_KEY') || 'mock-key';
    const openai = createOpenAI({ apiKey });
    return openai(modelName);
  }

  async runPrompt(options: PromptOptions): Promise<string> {
    try {
      const model = this.getModel(options.model, options.providerKey);
      const result = await generateText({
        model,
        system: options.systemPrompt,
        prompt: options.userPrompt,
        temperature: options.temperature ?? 0.7,
      });

      return result.text;
    } catch (err: any) {
      this.logger.error(`AI generation failed for model "${options.model || 'gpt-4o-mini'}": ${err.message}`);
      throw new InternalServerErrorException(`AI generation provider error: ${err.message}`);
    }
  }

  streamPrompt(options: PromptOptions) {
    const model = this.getModel(options.model, options.providerKey);
    return streamText({
      model,
      system: options.systemPrompt,
      prompt: options.userPrompt,
      temperature: options.temperature ?? 0.7,
    });
  }
}

