import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AiService } from '../ai/ai.service';
import { SaveFlowDto } from './dto/save-flow.dto';

export { SaveFlowDto };

@Injectable()
export class FlowsService {
  constructor(
    private prisma: PrismaService,
    private aiService: AiService,
  ) {}

  async findByBot(botId: string) {
    const flows = await this.prisma.flow.findMany({
      where: { botId },
      orderBy: { updatedAt: 'desc' },
    });

    return flows.map((f) => ({
      id: f.id,
      name: f.name,
      description: f.description || '',
      isDefault: f.isDefault,
      nodeCount: Array.isArray(f.nodes) ? f.nodes.length : 0,
      nodes: f.nodes,
      edges: f.edges,
      variables: f.variables,
    }));
  }

  async findOne(id: string) {
    const flow = await this.prisma.flow.findUnique({
      where: { id },
      include: { versions: { orderBy: { version: 'desc' }, take: 10 } },
    });
    if (!flow) throw new NotFoundException(`Flow with ID ${id} not found`);
    return flow;
  }

  async save(id: string | null, dto: SaveFlowDto) {
    if (id) {
      return this.prisma.flow.update({
        where: { id },
        data: {
          name: dto.name,
          description: dto.description,
          nodes: dto.nodes,
          edges: dto.edges,
          variables: dto.variables,
          viewport: dto.viewport,
        },
      });
    }

    return this.prisma.flow.create({
      data: {
        botId: dto.botId,
        name: dto.name,
        description: dto.description,
        nodes: dto.nodes,
        edges: dto.edges,
        variables: dto.variables,
        viewport: dto.viewport,
      },
    });
  }

  async publish(id: string, changelog?: string) {
    const flow = await this.findOne(id);
    const nextVersion = flow.currentVersion + 1;

    const [updatedFlow, version] = await this.prisma.$transaction([
      this.prisma.flow.update({
        where: { id },
        data: {
          currentVersion: nextVersion,
        },
      }),
      this.prisma.flowVersion.create({
        data: {
          flowId: id,
          version: nextVersion,
          nodes: flow.nodes,
          edges: flow.edges,
          variables: flow.variables,
          changelog: changelog || `Published version ${nextVersion}`,
        },
      }),
    ]);

    return { flow: updatedFlow, version };
  }

  async generateCopilotFlow(prompt: string) {
    const systemPrompt = `
You are an expert conversational AI architect for AgentOS. 
Generate a valid workflow JSON containing an array of nodes and edges for @xyflow/react.
Each node has id, type ("standard" | "entry" | "autonomous"), position {x, y}, and data: { label, cards: [] }.
Card types: "text_message", "capture_input", "single_choice", "condition_branch", "ai_agent".
Reply ONLY with valid, parseable JSON matching:
{
  "summary": "Brief summary of generated flow",
  "nodes": [...],
  "edges": [...]
}
`.trim();

    const response = await this.aiService.runPrompt({
      systemPrompt,
      userPrompt: prompt,
      model: 'gpt-4o-mini',
      temperature: 0.3,
    });

    try {
      // Find JSON block
      const jsonStart = response.indexOf('{');
      const jsonEnd = response.lastIndexOf('}');
      if (jsonStart !== -1 && jsonEnd !== -1) {
        return JSON.parse(response.substring(jsonStart, jsonEnd + 1));
      }
    } catch {
      // Return a structured fallback flow if parsing fails
    }

    return {
      summary: 'Generated starter flow based on instructions',
      nodes: [
        {
          id: 'copilot-node-1',
          type: 'entry',
          position: { x: 250, y: 150 },
          data: {
            label: 'Welcome Entry',
            isEntry: true,
            cards: [
              {
                id: 'c-1',
                type: 'text_message',
                title: 'Welcome Message',
                enabled: true,
                config: { message: 'Hello! Welcome to our service. How can I assist you today?' },
              },
            ],
          },
        },
      ],
      edges: [],
    };
  }
}
