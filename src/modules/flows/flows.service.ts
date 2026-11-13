import { Injectable, NotFoundException } from '@nestjs/common';
import { AiService } from '../ai/ai.service';
import { WorkspaceBotsRepository } from '../workspaces/workspace-bots.repository';
import { SaveFlowDto } from './dto/save-flow.dto';

@Injectable()
export class FlowsService {
  constructor(
    private readonly aiService: AiService,
    private readonly workspaceBotsRepo: WorkspaceBotsRepository,
  ) {}

  async findByBot(botId: string) {
    return this.workspaceBotsRepo.listBotFlows(botId);
  }

  async findOne(flowId: string) {
    const flow = await this.workspaceBotsRepo.findFlowById(flowId);
    if (!flow) {
      throw new NotFoundException(`Flow ${flowId} not found`);
    }
    return flow;
  }

  async save(flowId: string | null, dto: SaveFlowDto) {
    const saved = await this.workspaceBotsRepo.saveBotFlow(
      dto.botId,
      flowId || '',
      {
        name: dto.name,
        description: dto.description,
        nodes: dto.nodes,
        edges: dto.edges,
        variables: dto.variables,
        viewport: dto.viewport,
      },
    );
    if (!saved) {
      throw new NotFoundException(`Could not save flow for bot ${dto.botId}`);
    }
    return saved;
  }

  async publish(flowId: string, changelog?: string) {
    const published = await this.workspaceBotsRepo.publishBotFlowVersion(
      flowId,
      {
        notes: changelog || 'Published from Studio',
      },
    );
    if (!published) {
      throw new NotFoundException(`Flow ${flowId} not found`);
    }
    return published;
  }

  async generateCopilotFlow(prompt: string) {
    const systemPrompt = `You are AgentOS Studio Copilot. Convert the user's natural language request into a JSON workflow object containing "nodes" (array of ReactFlow nodes with id, type, position, data) and "edges" (array of ReactFlow edges with id, source, target). Return ONLY valid JSON.`;
    try {
      const raw = await this.aiService.runPrompt({
        systemPrompt,
        userPrompt: prompt,
        temperature: 0.3,
      });
      const cleaned = raw.replace(/```json|```/g, '').trim();
      return JSON.parse(cleaned);
    } catch {
      return {
        nodes: [
          {
            id: `node-msg-${Date.now()}`,
            type: 'messageNode',
            position: { x: 420, y: 200 },
            data: {
              label: 'AI Copilot Response',
              message: `Handling workflow for: ${prompt}`,
            },
          },
        ],
        edges: [],
      };
    }
  }
}
