import { Injectable, Logger } from '@nestjs/common';
import * as vm from 'node:vm';
import { AiService } from '../ai/ai.service';
import { AiKeysService } from '../ai-keys/ai-keys.service';
import { WorkspaceBotsRepository } from '../workspaces/workspace-bots.repository';
import { executeLiveIntegrationAction } from '../../common/integrations/integration-executor';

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

    if (userInput !== undefined && depth === 0) {
      context.variables['user.lastMessage'] = userInput;
      context.variables['userMessage'] = userInput;
      context.variables['lastMessage'] = userInput;
      context.variables['input'] = userInput;
      context.variables.__pendingUserInput = userInput;
      if (!Array.isArray(context.variables.__history)) {
        context.variables.__history = [];
      }
      context.variables.__history.push({ role: 'user', content: userInput });
      if (context.variables.__history.length > 20) {
        context.variables.__history = context.variables.__history.slice(-20);
      }
    }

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
    if (context.isWaitingForInput && userInput !== undefined) {
      if (context.waitingCard) {
        const targetVar = context.waitingCard.config?.variableName || context.waitingCard.config?.targetVariable;
        if (targetVar) {
          context.variables[targetVar] = userInput;
        }
        context.cardIndex++;
      }
      context.isWaitingForInput = false;
      context.waitingCard = undefined;
    }

    // Autonomous node handling: respond to user messages with bot instructions, KB, tools, variables, and exit conditions
    const isAutonomousNode =
      currentNode.type === 'autonomousNode' || Boolean(currentNode.data?.isAutonomous);
    if (isAutonomousNode) {
      const pendingInput = context.variables.__pendingUserInput;
      if (userInput === undefined && pendingInput === undefined && depth > 0) {
        context.isWaitingForInput = true;
        outputs.push({
          type: 'wait_input',
          nodeId: currentNode.id,
        });
        return { nextContext: context, outputs };
      }

      const query =
        userInput ||
        (pendingInput !== undefined
          ? String(pendingInput)
          : String(context.variables['user.lastMessage'] || 'Hello'));
      delete context.variables.__pendingUserInput;
      const botRecord = context.botId
        ? await this.workspaceBotsRepo.findBotById(context.botId)
        : null;

      // Filter Knowledge Base docs by node.data.knowledgeBases when specified
      const attachedKbs: string[] | undefined = currentNode.data?.knowledgeBases;
      let filteredDocs = botRecord?.bot.knowledgeDocs || [];
      if (Array.isArray(attachedKbs)) {
        if (attachedKbs.length === 0) {
          filteredDocs = [];
        } else if (!attachedKbs.includes('__all__')) {
          const directMatches = filteredDocs.filter((d) => attachedKbs.includes(d.id));
          filteredDocs = directMatches.length > 0 ? directMatches : filteredDocs;
        }
      }
      const kbContext = this.aiService.buildKnowledgeContext(filteredDocs, query);

      const baseInstructions =
        currentNode.data?.instructions ||
        botRecord?.bot.instructions ||
        'You are an intelligent AgentOS assistant. Answer inquiries clearly and concisely.';
      const personaTone = botRecord?.bot.settings?.personaTone;
      const safetyGuardrails = botRecord?.bot.settings?.safetyGuardrails;
      const learningRules = Array.isArray(currentNode.data?.learningExperiences)
        ? currentNode.data.learningExperiences
            .map((lx: any) => `- Scenario: "${lx.userQuery}" => Directive: ${lx.correction || 'Supervisor approved pattern'}`)
            .join('\n')
        : '';

      const autonomousVars: Array<{ id: string; name: string; access: 'read' | 'write' | 'read_write' }> =
        Array.isArray(currentNode.data?.autonomousVariables) ? currentNode.data.autonomousVariables : [];
      const readableVars = autonomousVars
        .filter((v) => v.access === 'read' || v.access === 'read_write')
        .map((v) => `- ${v.name}: ${JSON.stringify(context.variables[v.name] ?? context.variables[`workflow.${v.name}`] ?? '')}`)
        .join('\n');
      const writableVars = autonomousVars
        .filter((v) => v.access === 'write' || v.access === 'read_write')
        .map((v) => v.name);

      const enabledTools = (currentNode.data?.cards || []).filter((c) => c.enabled !== false);
      const transitions: Array<{ id: string; condition: string; targetNodeId?: string }> =
        Array.isArray(currentNode.data?.autonomousTransitions) ? currentNode.data.autonomousTransitions : [];

      const needsActionBlock = writableVars.length > 0 || enabledTools.length > 0 || transitions.length > 0;
      const toolDescriptions = enabledTools
        .map((t) => this.describeToolForPrompt(t, context.variables))
        .join('\n');
      const actionInstructions = needsActionBlock
        ? [
            'ACTION & TRANSITION PROTOCOL (REQUIRED WHEN APPLICABLE):',
            'When updating variables, invoking a tool, or when ANY exit condition below is satisfied, you MUST append this exact JSON block at the very end of your reply:',
            '<agent_actions>{"setVariables":{},"runTool":"","toolArgs":{},"transitionId":""}</agent_actions>',
            writableVars.length > 0 ? `Writable variables: ${writableVars.join(', ')}` : '',
            enabledTools.length > 0
              ? `Available tools (pass card id in "runTool" and any AI-decided inputs in "toolArgs"):\n${toolDescriptions}`
              : '',
            transitions.length > 0
              ? `MANDATORY EXIT CONDITIONS — if ANY condition is met (e.g. answer is not in the Knowledge Base), you MUST set "transitionId" to its id:\n${transitions.map((t) => `- id="${t.id}": ${t.condition}`).join('\n')}`
              : '',
          ]
            .filter(Boolean)
            .join('\n')
        : '';

      const historyLines = Array.isArray(context.variables.__history)
        ? context.variables.__history
            .slice(-10, -1)
            .map((h: any) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content}`)
            .join('\n')
        : '';

      const systemPrompt = [
        baseInstructions,
        personaTone ? `Persona & Tone: ${personaTone}` : '',
        safetyGuardrails ? `GLOBAL SAFETY GUARDRAILS (STRICT):\n${safetyGuardrails}` : '',
        kbContext ? `Use the following Knowledge Base context when relevant:\n${kbContext}` : '',
        learningRules ? `SUPERVISED LEARNING DIRECTIVES:\n${learningRules}` : '',
        readableVars ? `Current Variables:\n${readableVars}` : '',
        actionInstructions,
        historyLines ? `Recent conversation:\n${historyLines}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const nodeModelOverride =
        currentNode.data?.autonomousModel && currentNode.data.autonomousModel !== 'default'
          ? String(currentNode.data.autonomousModel)
          : undefined;
      const explicitProvider = nodeModelOverride
        ? this.aiService.inferProvider(nodeModelOverride)
        : botRecord?.bot.settings?.defaultProvider;

      const byok = context.workspaceId
        ? await this.aiKeysService.getDecryptedProviderConfig(
            context.workspaceId,
            explicitProvider,
          )
        : null;

      const resolvedModel = nodeModelOverride || byok?.selectedModel || 'gpt-4o-mini';
      const resolvedProvider = this.aiService.inferProvider(resolvedModel, explicitProvider || byok?.provider);
      const resolvedTemp =
        typeof currentNode.data?.autonomousTemperature === 'number'
          ? currentNode.data.autonomousTemperature
          : undefined;

      let rawReply = '';
      try {
        rawReply = await this.aiService.runPrompt({
          systemPrompt,
          userPrompt: query,
          provider: resolvedProvider,
          model: resolvedModel,
          providerKey: byok?.apiKey,
          baseUrl: byok?.baseUrl || undefined,
          organizationId: byok?.organizationId || undefined,
          temperature: resolvedTemp,
        });
      } catch (err: any) {
        this.logger.warn(`Autonomous node AI call failed: ${err?.message}`);
        rawReply = err?.message || 'Unable to generate AI response. Please check your AI Key configuration.';
      }

      // Parse & strip optional <agent_actions>...</agent_actions>
      let replyText = rawReply;
      let triggeredTransitionId = '';
      const actionMatch = rawReply.match(/<agent_actions>([\s\S]*?)<\/agent_actions>/i);
      if (actionMatch) {
        replyText = rawReply.replace(actionMatch[0], '').trim();
        try {
          const parsedActions = JSON.parse(actionMatch[1].trim());
          if (parsedActions?.setVariables && typeof parsedActions.setVariables === 'object') {
            for (const [k, v] of Object.entries(parsedActions.setVariables)) {
              if (writableVars.includes(k)) {
                context.variables[k] = v;
                context.variables[`workflow.${k}`] = v;
              }
            }
          }
          if (typeof parsedActions?.runTool === 'string' && parsedActions.runTool) {
            const toolCard = enabledTools.find((t) => t.id === parsedActions.runTool);
            if (toolCard) {
              const toolArgs =
                parsedActions?.toolArgs && typeof parsedActions.toolArgs === 'object'
                  ? parsedActions.toolArgs
                  : {};
              const toolResult = await this.executeToolCard(toolCard, context, toolArgs);
              if (toolCard.type === 'http_request' && toolResult) {
                try {
                  const followUp = await this.aiService.runPrompt({
                    systemPrompt: `${baseInstructions}\n\nYou just executed the HTTP Request tool "${toolCard.title || 'HTTP Request'}" and received this result:\n${toolResult}\n\nRespond to the user clearly using this result. Do not output <agent_actions>.`,
                    userPrompt: query,
                    provider: resolvedProvider,
                    model: resolvedModel,
                    providerKey: byok?.apiKey,
                    baseUrl: byok?.baseUrl || undefined,
                    organizationId: byok?.organizationId || undefined,
                    temperature: resolvedTemp,
                  });
                  if (followUp && followUp.trim()) {
                    replyText = followUp.replace(/<agent_actions>[\s\S]*?<\/agent_actions>/gi, '').trim();
                  }
                } catch (followUpErr: any) {
                  this.logger.warn(`HTTP tool follow-up prompt failed: ${followUpErr?.message}`);
                }
              }
            }
          }
          if (typeof parsedActions?.transitionId === 'string' && parsedActions.transitionId) {
            triggeredTransitionId = parsedActions.transitionId;
          }
        } catch {
          // Ignore malformed action JSON
        }
      }

      if (Array.isArray(context.variables.__history)) {
        context.variables.__history.push({ role: 'assistant', content: replyText });
      }
      if (replyText) {
        outputs.push({
          type: 'message',
          nodeId: currentNode.id,
          content: replyText,
        });
      }

      // Follow matching exit condition edge if triggered (match by ID or condition text)
      if (triggeredTransitionId) {
        const needle = triggeredTransitionId.toLowerCase().trim();
        const matchedTransition =
          transitions.find((t) => t.id === triggeredTransitionId) ||
          transitions.find((t) => t.condition.toLowerCase().trim() === needle) ||
          (transitions.length === 1 ? transitions[0] : undefined);
        const resolvedId = matchedTransition?.id || triggeredTransitionId;
        const transitionEdge =
          edges.find(
            (e) => e.source === currentNode?.id && e.sourceHandle === `transition-${resolvedId}`,
          ) ||
          (matchedTransition?.targetNodeId
            ? { target: matchedTransition.targetNodeId }
            : undefined);
        if (transitionEdge?.target && nodeMap.has(transitionEdge.target)) {
          context.currentNodeId = transitionEdge.target;
          context.cardIndex = 0;
          context.isWaitingForInput = false;
          const next = await this.step(nodes, edges, context, undefined, depth + 1);
          return {
            nextContext: next.nextContext,
            outputs: [...outputs, ...next.outputs],
          };
        }
      }

      context.isWaitingForInput = true;
      outputs.push({
        type: 'wait_input',
        nodeId: currentNode.id,
      });
      return { nextContext: context, outputs };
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
          const fallbackPrompt = String(context.variables['user.lastMessage'] || 'Assist the user.');
          const userPrompt = card.config?.promptMessage
            ? this.interpolateVariables(card.config.promptMessage, context.variables)
            : fallbackPrompt;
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
          const historyLines = Array.isArray(context.variables.__history)
            ? context.variables.__history
                .slice(-10, -1)
                .map((h: any) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content}`)
                .join('\n')
            : '';
          const prompt = [
            basePrompt,
            kbContext ? `Use the following Knowledge Base context when relevant:\n${kbContext}` : '',
            historyLines ? `Recent conversation:\n${historyLines}` : '',
          ]
            .filter(Boolean)
            .join('\n\n');
          const requestedModel = card.config?.model || 'gpt-4o-mini';
          const inferredProvider = this.aiService.inferProvider(requestedModel, card.config?.provider);
          const byok = context.workspaceId
            ? await this.aiKeysService.getDecryptedProviderConfig(
                context.workspaceId,
                inferredProvider,
              )
            : null;
          let response = '';
          try {
            response = await this.aiService.runPrompt({
              systemPrompt: prompt,
              userPrompt,
              provider: inferredProvider || byok?.provider,
              model: card.config?.model || byok?.selectedModel || 'gpt-4o-mini',
              providerKey: byok?.apiKey,
              baseUrl: byok?.baseUrl || undefined,
              organizationId: byok?.organizationId || undefined,
              temperature: card.config?.temperature,
            });
          } catch (err: any) {
            this.logger.warn(`AI Agent card failed: ${err?.message}`);
            response = err?.message || 'Unable to generate AI response. Please check your AI Key configuration.';
          }

          if (Array.isArray(context.variables.__history)) {
            context.variables.__history.push({ role: 'assistant', content: response });
          }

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

        case 'http_request': {
          await this.executeToolCard(card, context);
          context.cardIndex++;
          break;
        }

        case 'carousel': {
          const items = Array.isArray(card.config?.items) ? card.config.items : [];
          if (items.length > 0) {
            const summary = items
              .map((it: any) => `• ${it.title || 'Item'}${it.subtitle ? ` — ${it.subtitle}` : ''}`)
              .join('\n');
            outputs.push({
              type: 'message',
              nodeId: currentNode.id,
              cardId: card.id,
              content: summary,
            });
          }
          context.cardIndex++;
          break;
        }

        case 'integration_action': {
          await this.executeToolCard(card, context);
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

  private describeToolForPrompt(tool: Card, variables: Record<string, any>): string {
    if (tool.type !== 'http_request') {
      return `- id="${tool.id}" (${tool.title || tool.type})`;
    }
    const cfg = tool.config || {};
    const urlMode = cfg.urlMode || (cfg.url ? 'manual' : 'ai');
    const methodMode = cfg.methodMode || 'ai';
    const headersMode = cfg.headersMode || (cfg.headers ? 'manual' : 'ai');
    const bodyMode = cfg.bodyMode || (cfg.body ? 'manual' : 'ai');
    const parts: string[] = [`- id="${tool.id}" (HTTP Request: ${tool.title || 'HTTP Request'})`];
    if (cfg.instructions) {
      parts.push(`  Instructions: ${this.interpolateVariables(String(cfg.instructions), variables)}`);
    }
    parts.push(
      urlMode === 'ai'
        ? `  URL: LET AI DECIDE — pass "url" in toolArgs${cfg.url ? ` (hint: ${cfg.url})` : ''}`
        : `  URL: MANUAL (fixed: ${this.interpolateVariables(String(cfg.url || ''), variables)})`,
    );
    parts.push(
      methodMode === 'ai'
        ? `  Method: LET AI DECIDE — pass "method" in toolArgs (default: ${cfg.method || 'GET'})`
        : `  Method: MANUAL (fixed: ${cfg.method || 'GET'})`,
    );
    parts.push(
      headersMode === 'ai'
        ? `  Headers: LET AI DECIDE — optional JSON object in toolArgs.headers${cfg.headers ? ` (hint: ${cfg.headers})` : ''}`
        : `  Headers: MANUAL (fixed)`,
    );
    parts.push(
      bodyMode === 'ai'
        ? `  Body: LET AI DECIDE — optional string/object in toolArgs.body${cfg.body ? ` (hint: ${cfg.body})` : ''}`
        : `  Body: MANUAL (fixed)`,
    );
    if (cfg.forceThinking) {
      parts.push(
        `  Thinking: FORCE THINKING enabled${cfg.thinkingReason ? ` (reason: ${this.interpolateVariables(String(cfg.thinkingReason), variables)})` : ''}. Carefully verify inputs before invoking.`,
      );
    }
    return parts.join('\n');
  }

  private isPrivateOrLoopbackUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.toLowerCase();
      return (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host.startsWith('169.254.') ||
        host.startsWith('10.') ||
        host.startsWith('192.168.')
      );
    } catch {
      return true;
    }
  }

  private async resolveHttpFieldsWithAi(
    card: Card,
    context: ExecutionContext,
  ): Promise<{ url?: string; method?: string; headers?: any; body?: any }> {
    const cfg = card.config || {};
    const byok = context.workspaceId
      ? await this.aiKeysService.getDecryptedProviderConfig(context.workspaceId)
      : null;
    const resolvedModel = byok?.selectedModel || 'gpt-4o-mini';
    const resolvedProvider = this.aiService.inferProvider(resolvedModel, byok?.provider || 'openai');
    const prompt = [
      'Determine the HTTP request parameters based on the configuration and conversation context.',
      'Return ONLY valid JSON with keys: {"url": "...", "method": "GET|POST|PUT|PATCH|DELETE", "headers": {}, "body": ""}',
      cfg.instructions ? `Instructions: ${this.interpolateVariables(String(cfg.instructions), context.variables)}` : '',
      cfg.url ? `URL hint: ${cfg.url}` : '',
      cfg.method ? `Method hint: ${cfg.method}` : '',
      cfg.headers ? `Headers hint: ${cfg.headers}` : '',
      cfg.body ? `Body hint: ${cfg.body}` : '',
      cfg.forceThinking && cfg.thinkingReason ? `Thinking reason: ${cfg.thinkingReason}` : '',
      `Latest user message: ${String(context.variables['user.lastMessage'] || '')}`,
    ]
      .filter(Boolean)
      .join('\n');
    try {
      const raw = await this.aiService.runPrompt({
        systemPrompt: 'You are an HTTP parameter resolver. Respond with strict JSON only.',
        userPrompt: prompt,
        provider: resolvedProvider,
        model: resolvedModel,
        providerKey: byok?.apiKey,
        baseUrl: byok?.baseUrl || undefined,
        organizationId: byok?.organizationId || undefined,
        temperature: 0.1,
      });
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      return jsonMatch ? JSON.parse(jsonMatch[0]) : {};
    } catch {
      return {};
    }
  }

  private async executeToolCard(
    card: Card,
    context: ExecutionContext,
    toolArgs?: Record<string, any>,
  ): Promise<string | void> {
    try {
      if (card.type === 'execute_code' && card.config?.codeSnippet) {
        context.variables = this.executeJsSnippet(card.config.codeSnippet, context.variables);
        return;
      }
      if (card.type === 'set_variable') {
        const varName = card.config?.targetVariable || card.config?.variableName;
        const expr = card.config?.expression || card.config?.value;
        if (varName && expr !== undefined) {
          const val = this.interpolateVariables(String(expr), context.variables);
          context.variables[varName] = val;
          context.variables[`workflow.${varName}`] = val;
        }
        return;
      }
      if (card.type === 'http_request') {
        const cfg = card.config || {};
        // Standard node (no toolArgs passed from autonomous node): strictly manual fields
        const isAutonomousCall = toolArgs !== undefined;
        const urlMode = isAutonomousCall ? cfg.urlMode || 'ai' : 'manual';
        const methodMode = isAutonomousCall ? cfg.methodMode || 'ai' : 'manual';
        const headersMode = isAutonomousCall ? cfg.headersMode || 'ai' : 'manual';
        const bodyMode = isAutonomousCall ? cfg.bodyMode || 'ai' : 'manual';

        const resolvedArgs = isAutonomousCall ? toolArgs : undefined;

        const rawUrl =
          urlMode === 'ai' && resolvedArgs?.url
            ? String(resolvedArgs.url)
            : String(cfg.url || '');
        const url = this.interpolateVariables(rawUrl, context.variables).trim();
        if (!url || !/^https?:\/\//i.test(url)) {
          this.logger.warn(`HTTP Request tool "${card.title || card.id}" skipped: invalid or missing URL "${url}"`);
          return;
        }
        if (this.isPrivateOrLoopbackUrl(url)) {
          this.logger.warn(`HTTP Request tool "${card.title || card.id}" blocked private/loopback URL "${url}"`);
          return;
        }

        const method = String(
          methodMode === 'ai' && resolvedArgs?.method
            ? resolvedArgs.method
            : cfg.method || 'GET',
        ).toUpperCase();

        let headers: Record<string, string> = {};
        const rawHeaders =
          headersMode === 'ai' && resolvedArgs?.headers !== undefined
            ? resolvedArgs.headers
            : cfg.headers;
        if (rawHeaders) {
          if (typeof rawHeaders === 'object' && !Array.isArray(rawHeaders)) {
            for (const [k, v] of Object.entries(rawHeaders)) {
              headers[k] = this.interpolateVariables(String(v), context.variables);
            }
          } else if (typeof rawHeaders === 'string') {
            try {
              headers = JSON.parse(this.interpolateVariables(rawHeaders, context.variables));
            } catch {}
          }
        }

        const init: RequestInit = { method, headers };
        const rawBody =
          bodyMode === 'ai' && resolvedArgs?.body !== undefined
            ? resolvedArgs.body
            : cfg.body;
        if (method !== 'GET' && method !== 'HEAD' && rawBody !== undefined && rawBody !== '') {
          const bodyStr = typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody);
          init.body = this.interpolateVariables(bodyStr, context.variables);
        }

        const resp = await fetch(url, init);
        const text = await resp.text();
        const outVar = cfg.outputVariable || 'apiResponse';
        context.variables[outVar] = text;
        context.variables[`workflow.${outVar}`] = text;
        return `Status: ${resp.status} ${resp.ok ? 'OK' : 'ERROR'}\nBody: ${text.slice(0, 4000)}`;
      }
      if (card.type === 'integration_action') {
        const integrationId = card.config?.integrationId || 'zendesk';
        const action = card.config?.integrationAction || 'create_ticket';
        const rawParams = card.config?.actionParams || {};
        const resolvedParams: Record<string, any> = {};
        for (const [k, v] of Object.entries(rawParams)) {
          resolvedParams[k] =
            typeof v === 'string' ? this.interpolateVariables(v, context.variables) : v;
        }

        const outVar = card.config?.outputVariable || 'ticketId';
        if (context.botId) {
          const botRecord = await this.workspaceBotsRepo.findBotById(context.botId);
          const cfgValues = botRecord?.bot.integrationsConfig?.[integrationId]?.configValues;
          if (cfgValues && Object.keys(cfgValues).length > 0) {
            const liveRes = await executeLiveIntegrationAction(
              integrationId,
              action,
              cfgValues,
              resolvedParams,
            );
            const resultVal =
              liveRes.ticketId || liveRes.contactId || liveRes.caseId || liveRes.messageId || liveRes.ts || JSON.stringify(liveRes);
            context.variables[outVar] = resultVal;
            context.variables[`workflow.${outVar}`] = resultVal;
            if (liveRes.ticketStatus) {
              context.variables['workflow.ticketStatus'] = liveRes.ticketStatus;
            }
            return;
          }
        }

        const fallbackId = `ZD-${Math.floor(10000 + Math.random() * 90000)}`;
        context.variables[outVar] = fallbackId;
        context.variables[`workflow.${outVar}`] = fallbackId;
      }
    } catch (err: any) {
      this.logger.warn(`Tool card "${card.title || card.type}" failed: ${err?.message}`);
    }
  }
}

