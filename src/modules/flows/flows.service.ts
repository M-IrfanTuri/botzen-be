import { Injectable, NotFoundException } from '@nestjs/common';
import { AiService } from '../ai/ai.service';
import { AiKeysService } from '../ai-keys/ai-keys.service';
import { WorkspaceBotsRepository } from '../workspaces/workspace-bots.repository';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { SaveFlowDto } from './dto/save-flow.dto';
import { DuplicateNodeDto } from './dto/duplicate-node.dto';

@Injectable()
export class FlowsService {
  constructor(
    private readonly aiService: AiService,
    private readonly aiKeysService: AiKeysService,
    private readonly workspaceBotsRepo: WorkspaceBotsRepository,
    private readonly workspacesService: WorkspacesService,
  ) {}

  async findByBot(user: AuthenticatedUser, botId: string) {
    await this.workspacesService.authorizeBotAccess(user, botId);
    const flows = await this.workspaceBotsRepo.listBotFlows(botId);
    if (flows.length > 0) {
      return flows;
    }

    // Auto-initialize a starter flow if this bot has none yet
    const starter = await this.workspaceBotsRepo.saveBotFlow(botId, '', {
      name: 'Main Conversation Flow',
      description: 'Default conversation workflow',
      nodes: [
        {
          id: 'node-start',
          type: 'entryNode',
          position: { x: 80, y: 180 },
          data: {
            label: 'Start',
            category: 'flow',
            description: 'Conversation entry point',
            cards: [],
          },
        },
        {
          id: 'node-welcome',
          type: 'standardNode',
          position: { x: 500, y: 180 },
          data: {
            label: 'Welcome Message',
            category: 'flow',
            description: 'Greet the user and offer assistance',
            cards: [
              {
                id: 'card-welcome-text',
                type: 'text',
                title: 'Send Welcome Greeting',
                enabled: true,
                config: {
                  text: 'Hi there! How can I help you today?',
                },
              },
            ],
          },
        },
      ],
      edges: [
        {
          id: 'edge-start-welcome',
          source: 'node-start',
          target: 'node-welcome',
          type: 'smoothstep',
        },
      ],
      variables: [],
    });

    return starter ? [starter] : [];
  }

  async findOne(user: AuthenticatedUser, flowId: string) {
    const flow = await this.workspaceBotsRepo.findFlowById(flowId);
    if (!flow) {
      throw new NotFoundException(`Flow ${flowId} not found`);
    }
    await this.workspacesService.authorizeBotAccess(user, flow.botId);
    return flow;
  }

  async save(user: AuthenticatedUser, flowId: string | null, dto: SaveFlowDto) {
    await this.workspacesService.authorizeBotAccess(user, dto.botId, {
      requireWrite: true,
    });
    const saved = await this.workspaceBotsRepo.saveBotFlow(
      dto.botId,
      flowId || '',
      {
        name: dto.name,
        description: dto.description,
        instructions: dto.instructions,
        nodes: dto.nodes,
        edges: dto.edges,
        variables: dto.variables,
        duplicateNodes: dto.duplicateNodes,
        viewport: dto.viewport,
      },
    );
    if (!saved) {
      throw new NotFoundException(`Could not save flow for bot ${dto.botId}`);
    }
    return saved;
  }

  async duplicateNode(user: AuthenticatedUser, flowId: string, dto: DuplicateNodeDto) {
    const flow = await this.workspaceBotsRepo.findFlowById(flowId);
    if (!flow) {
      throw new NotFoundException(`Flow ${flowId} not found`);
    }
    await this.workspacesService.authorizeBotAccess(user, flow.botId, {
      requireWrite: true,
    });

    const result = await this.workspaceBotsRepo.duplicateNodeInFlow(flowId, dto);
    if (!result) {
      throw new NotFoundException(
        `Failed to duplicate node in flow ${flowId}: node not found`,
      );
    }
    return result;
  }

  async publish(user: AuthenticatedUser, flowId: string, changelog?: string) {
    const flow = await this.workspaceBotsRepo.findFlowById(flowId);
    if (!flow) {
      throw new NotFoundException(`Flow ${flowId} not found`);
    }
    await this.workspacesService.authorizeBotAccess(user, flow.botId, {
      requireWrite: true,
    });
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

  async remove(user: AuthenticatedUser, flowId: string) {
    const flow = await this.workspaceBotsRepo.findFlowById(flowId);
    if (!flow) {
      throw new NotFoundException(`Flow ${flowId} not found`);
    }
    await this.workspacesService.authorizeBotAccess(user, flow.botId, {
      requireWrite: true,
    });
    const deleted = await this.workspaceBotsRepo.deleteBotFlow(flowId);
    if (!deleted) {
      throw new NotFoundException(`Flow ${flowId} not found`);
    }
    return { success: true, id: flowId };
  }

  async generateCopilotFlow(user: AuthenticatedUser, prompt: string, botId?: string) {
    let workspaceId: string | undefined;
    if (botId) {
      const auth = await this.workspacesService.authorizeBotAccess(user, botId, {
        requireWrite: true,
      });
      workspaceId = auth.workspace.id;
    } else {
      const auth = await this.workspacesService.resolveAuthorizedWorkspace(user);
      workspaceId = auth.workspace.id;
    }

    const byok = workspaceId
      ? await this.aiKeysService.getDecryptedProviderConfig(workspaceId)
      : null;

    const systemPrompt = `You are AgentOS Studio Copilot. Convert the user's natural language request into a JSON workflow object containing "nodes" (array of ReactFlow nodes with id, type, position, data) and "edges" (array of ReactFlow edges with id, source, target). Return ONLY valid JSON.`;
    try {
      const raw = await this.aiService.runPrompt({
        systemPrompt,
        userPrompt: prompt,
        temperature: 0.3,
        provider: byok?.provider,
        model: byok?.selectedModel,
        providerKey: byok?.apiKey,
        baseUrl: byok?.baseUrl || undefined,
        organizationId: byok?.organizationId || undefined,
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
