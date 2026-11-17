import { Injectable, Logger } from '@nestjs/common';
import * as vm from 'node:vm';
import { AiService } from '../ai/ai.service';
import { AiKeysService } from '../ai-keys/ai-keys.service';
import { WorkspaceBotsRepository } from '../workspaces/workspace-bots.repository';

export interface Card {
  id: string;
  type: string;
  title: string;
  enabled: boolean;
  config: Record<string, any>;
}

export interface Node {
  id: string;
  type?: string;
  data: {
    label: string;
    isEntry?: boolean;
    cards: Card[];
    [key: string]: any;
  };
}

export interface Edge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
}

export interface ExecutionContext {
  sessionId: string;
  flowId: string;
  workspaceId?: string;
  botId?: string;
  currentNodeId: string;
  cardIndex: number;
  variables: Record<string, any>;
  isWaitingForInput: boolean;
  waitingCard?: Card;
}

export interface StepOutput {
  type: 'message' | 'choice' | 'wait_input' | 'done' | 'highlight_node';
  nodeId: string;
  cardId?: string;
  content?: string;
  choices?: any[];
  variables?: Record<string, any>;
}

@Injectable()
export class EngineService {
  private readonly logger = new Logger(EngineService.name);

  constructor(
    private readonly aiService: AiService,
    private readonly aiKeysService: AiKeysService,
    private readonly workspaceBotsRepo: WorkspaceBotsRepository,
  ) {}

  interpolateVariables(text: string, variables: Record<string, any>): string {
    if (!text) return '';
    return text.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key) => {
      const bare = key.replace(/^(user\.|workflow\.|session\.|bot\.)/, '');
      const candidates = [
        variables[key],
        variables[bare],
        variables[`user.${bare}`],
        variables[`workflow.${bare}`],
        variables[`session.${bare}`],
        variables[`bot.${bare}`],
      ];
      const found = candidates.find(
        (v) => v !== undefined && v !== null && v !== '',
      );
      return found !== undefined ? String(found) : `{{${key}}}`;
    });
  }

  private isMaliciousPayload(code: string): boolean {
    // Defense-in-depth regex filter for constructor escapes and prototype poisoning
    const forbiddenPatterns = [
      /\bprocess\b/i,
      /\brequire\b/i,
      /\bimport\b/i,
      /\bchild_process\b/i,
      /\bfs\b/i,
      /\bconstructor\b/i,
      /\b__proto__\b/i,
      /\bprototype\b/i,
      /\bglobal\b/i,
      /\bglobalThis\b/i,
    ];
    return forbiddenPatterns.some((pattern) => pattern.test(code));
  }

  evaluateCondition(expression: string, variables: Record<string, any>): boolean {
    if (!expression || !expression.trim()) return false;

    if (this.isMaliciousPayload(expression)) {
      this.logger.error(`Blocked malicious condition expression attempt: "${expression}"`);
      return false;
    }

    try {
      const sandbox = Object.create(null);
      // Safely clone variables into null-prototype object
      for (const [k, v] of Object.entries(variables)) {
        sandbox[k] = v;
      }
      sandbox.Boolean = Boolean;
      sandbox.Number = Number;
      sandbox.String = String;
      sandbox.Math = Math;

      const context = vm.createContext(sandbox);
      const script = new vm.Script(`Boolean(${expression})`);
      const result = script.runInContext(context, {
        timeout: 500,
        displayErrors: false,
      });

      return Boolean(result);
    } catch (err: any) {
      this.logger.warn(`Safe condition evaluation failed for "${expression}": ${err.message}`);
      return false;
    }
  }

  executeJsSnippet(code: string, variables: Record<string, any>): Record<string, any> {
    if (!code || !code.trim()) return variables;

    if (this.isMaliciousPayload(code)) {
      this.logger.error(`Blocked malicious code snippet execution attempt`);
      return variables;
    }

    try {
      const sandboxVars = JSON.parse(JSON.stringify(variables));
      const sandbox = Object.create(null);
      sandbox.vars = sandboxVars;
      sandbox.Math = Math;
      sandbox.Number = Number;
      sandbox.String = String;
      sandbox.Date = Date;

      const context = vm.createContext(sandbox);
      const wrappedCode = `(function() { ${code}; })()`;
      const script = new vm.Script(wrappedCode);

      const timeoutMs = Math.max(
        100,
        Number(process.env.CODE_EXECUTION_TIMEOUT_MS || 1000),
      );
      script.runInContext(context, {
        timeout: timeoutMs,
        displayErrors: false,
      });

      return sandbox.vars || variables;
    } catch (err: any) {
      this.logger.error(`Sandboxed code snippet execution failed: ${err.message}`);
      return variables;
    }
  }

  async step(
    nodes: Node[],
    edges: Edge[],
    context: ExecutionContext,
    userInput?: string,
    depth = 0,
  ): Promise<{ nextContext: ExecutionContext; outputs: StepOutput[] }> {
    const maxSteps = Math.max(1, Number(process.env.MAX_EXECUTION_STEPS || 50));
    if (depth >= maxSteps) {
      return {
        nextContext: { ...context, isWaitingForInput: false },
        outputs: [
          {
            type: 'done',
            nodeId: context.currentNodeId || 'end',
            content: `Execution stopped: reached maximum step limit (${maxSteps}).`,
            variables: context.variables,
          },
        ],
      };
    }

    const outputs: StepOutput[] = [];
    const nodeMap = new Map<string, Node>(nodes.map((n) => [n.id, n]));
    let currentNode = nodeMap.get(context.currentNodeId);

    if (!currentNode) {
      // Find entry node
      currentNode = nodes.find((n) => n.data?.isEntry) || nodes[0];
      if (!currentNode) {
        return {
          nextContext: { ...context, isWaitingForInput: false },
          outputs: [{ type: 'done', nodeId: 'end', content: 'Flow finished: no entry node found.' }],
        };
      }
      context.currentNodeId = currentNode.id;
      context.cardIndex = 0;
    }

    outputs.push({
      type: 'highlight_node',
      nodeId: currentNode.id,
    });

    // If waiting for input and user replied:
    if (context.isWaitingForInput && userInput !== undefined && context.waitingCard) {
      const targetVar = context.waitingCard.config?.variableName || context.waitingCard.config?.targetVariable;
      if (targetVar) {
        context.variables[targetVar] = userInput;
      }
      context.isWaitingForInput = false;
      context.waitingCard = undefined;
      context.cardIndex++;
    }

    const cards = currentNode.data?.cards || [];

    while (context.cardIndex < cards.length) {
      const card = cards[context.cardIndex];
      if (!card.enabled) {
        context.cardIndex++;
        continue;
      }

      switch (card.type) {
        case 'text':
        case 'text_message': {
          const rawMsg = card.config?.message ?? card.config?.text ?? '';
          const msg = this.interpolateVariables(rawMsg, context.variables);
          outputs.push({
            type: 'message',
            nodeId: currentNode.id,
            cardId: card.id,
            content: msg,
          });
          context.cardIndex++;
          break;
        }

        case 'capture_input': {
          if (card.config?.promptMessage) {
            outputs.push({
              type: 'message',
              nodeId: currentNode.id,
              cardId: card.id,
              content: this.interpolateVariables(card.config.promptMessage, context.variables),
            });
          }
          context.isWaitingForInput = true;
          context.waitingCard = card;
          outputs.push({
            type: 'wait_input',
            nodeId: currentNode.id,
            cardId: card.id,
          });
          return { nextContext: context, outputs };
        }

        case 'single_choice': {
          if (card.config?.question) {
            outputs.push({
              type: 'message',
              nodeId: currentNode.id,
              cardId: card.id,
              content: this.interpolateVariables(card.config.question, context.variables),
            });
          }
          context.isWaitingForInput = true;
          context.waitingCard = card;
          outputs.push({
            type: 'choice',
            nodeId: currentNode.id,
            cardId: card.id,
            choices: card.config?.choices || [],
          });
          return { nextContext: context, outputs };
        }

        case 'set_variable': {
          const varName = card.config?.targetVariable || card.config?.variableName;
          const expr = card.config?.expression || card.config?.value;
          if (varName && expr) {
            context.variables[varName] = this.interpolateVariables(String(expr), context.variables);
          }
          context.cardIndex++;
          break;
        }

        case 'execute_code': {
          const snippet = card.config?.codeSnippet;
          if (snippet) {
            context.variables = this.executeJsSnippet(snippet, context.variables);
          }
          context.cardIndex++;
          break;
        }

        case 'condition_branch': {
          const cond = card.config?.conditionExpr;
          const passed = cond ? this.evaluateCondition(cond, context.variables) : true;
          const targetNodeId = passed ? card.config?.trueTargetNodeId : card.config?.falseTargetNodeId;
          
          if (targetNodeId && nodeMap.has(targetNodeId)) {
            context.currentNodeId = targetNodeId;
            context.cardIndex = 0;
            const next = await this.step(nodes, edges, context, undefined, depth + 1);
            return {
              nextContext: next.nextContext,
              outputs: [...outputs, ...next.outputs],
            };
          }
          context.cardIndex++;
          break;
        }

        case 'ai_agent': {
          const basePrompt = card.config?.systemPrompt || 'You are an intelligent assistant.';
          const userPrompt = this.interpolateVariables(card.config?.promptMessage || 'Assist the user.', context.variables);
          let kbContext = '';
          if (context.botId && card.config?.useKnowledgeBase !== false) {
            const botRecord = await this.workspaceBotsRepo.findBotById(context.botId);
            if (botRecord) {
              kbContext = this.aiService.buildKnowledgeContext(
                botRecord.bot.knowledgeDocs,
                userPrompt,
              );
            }
          }
          const prompt = kbContext
            ? `${basePrompt}\n\nUse the following Knowledge Base context when relevant:\n${kbContext}`
            : basePrompt;
          const byok = context.workspaceId
            ? await this.aiKeysService.getDecryptedProviderConfig(
                context.workspaceId,
                card.config?.provider,
              )
            : null;
          const response = await this.aiService.runPrompt({
            systemPrompt: prompt,
            userPrompt,
            provider: card.config?.provider || byok?.provider,
            model: card.config?.model || byok?.selectedModel || 'gpt-4o-mini',
            providerKey: byok?.apiKey,
            baseUrl: byok?.baseUrl || undefined,
            organizationId: byok?.organizationId || undefined,
            temperature: card.config?.temperature,
          });

          outputs.push({
            type: 'message',
            nodeId: currentNode.id,
            cardId: card.id,
            content: response,
          });

          if (card.config?.outputVariable) {
            context.variables[card.config.outputVariable] = response;
          }
          context.cardIndex++;
          break;
        }

        default:
          context.cardIndex++;
      }
    }

    // Node completed: follow outgoing edge to next node
    const outgoingEdge = edges.find((e) => e.source === currentNode?.id);
    if (outgoingEdge && outgoingEdge.target && nodeMap.has(outgoingEdge.target)) {
      context.currentNodeId = outgoingEdge.target;
      context.cardIndex = 0;
      const next = await this.step(nodes, edges, context, undefined, depth + 1);
      return {
        nextContext: next.nextContext,
        outputs: [...outputs, ...next.outputs],
      };
    }

    outputs.push({
      type: 'done',
      nodeId: currentNode.id,
      content: 'Execution completed.',
      variables: context.variables,
    });

    return { nextContext: context, outputs };
  }
}

