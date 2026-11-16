import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { EngineService, ExecutionContext } from '../engine/engine.service';
import { AuthConfigService } from '../auth/auth.config';
import { AuthService } from '../auth/auth.service';
import { JwtPayload } from '../auth/jwt.strategy';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { WorkspaceBotsRepository } from '../workspaces/workspace-bots.repository';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

@WebSocketGateway({
  cors: {
    origin: true,
    credentials: true,
  },
  namespace: '/emulator',
})
export class EmulatorGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(EmulatorGateway.name);
  private sessions = new Map<string, ExecutionContext & { nodes: any[]; edges: any[] }>();

  constructor(
    private readonly engineService: EngineService,
    private readonly jwtService: JwtService,
    private readonly authConfig: AuthConfigService,
    private readonly authService: AuthService,
    private readonly workspacesService: WorkspacesService,
    private readonly workspaceBotsRepo: WorkspaceBotsRepository,
  ) {}

  async handleConnection(client: Socket) {
    try {
      const authHeader = client.handshake.headers?.authorization;
      const rawToken =
        (typeof client.handshake.auth?.token === 'string' && client.handshake.auth.token) ||
        (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : '');

      if (!rawToken) {
        client.emit('error', { message: 'Authentication token required.' });
        client.disconnect(true);
        return;
      }

      const payload = await this.jwtService.verifyAsync<JwtPayload>(rawToken, {
        secret: this.authConfig.jwtSecret,
        issuer: this.authConfig.jwtIssuer,
        audience: this.authConfig.jwtAudience,
      });

      const user = await this.authService.validateJwtSession(payload);
      client.data.user = user;
      this.logger.log(`Emulator client connected: ${client.id} (${user.email})`);
    } catch {
      client.emit('error', { message: 'Invalid or expired authentication token.' });
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Emulator client disconnected: ${client.id}`);
    this.sessions.delete(client.id);
  }

  @SubscribeMessage('start_session')
  async handleStartSession(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { botId?: string; flowId: string; nodes: any[]; edges: any[]; initialVariables?: Record<string, any> },
  ) {
    const user = client.data.user as AuthenticatedUser | undefined;
    if (!user) {
      client.emit('error', { message: 'Unauthorized WebSocket session.' });
      client.disconnect(true);
      return;
    }

    let workspaceId = user.activeWorkspaceId;
    if (data.botId) {
      try {
        const auth = await this.workspacesService.authorizeBotAccess(user, data.botId);
        workspaceId = auth.workspace.id;
      } catch (err: any) {
        client.emit('error', { message: err?.message || 'Access denied for bot.' });
        return;
      }
    }

    const context: ExecutionContext & { nodes: any[]; edges: any[] } = {
      sessionId: client.id,
      flowId: data.flowId || 'default',
      workspaceId,
      botId: data.botId,
      currentNodeId: '',
      cardIndex: 0,
      variables: data.initialVariables || {},
      isWaitingForInput: false,
      nodes: data.nodes || [],
      edges: data.edges || [],
    };

    this.sessions.set(client.id, context);

    const result = await this.engineService.step(context.nodes, context.edges, context);
    this.sessions.set(client.id, { ...result.nextContext, nodes: context.nodes, edges: context.edges });

    client.emit('session_started', {
      sessionId: client.id,
      outputs: result.outputs,
      variables: result.nextContext.variables,
    });
  }

  @SubscribeMessage('send_message')
  async handleSendMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { text: string },
  ) {
    const session = this.sessions.get(client.id);
    if (!session) {
      client.emit('error', { message: 'No active session found. Please start a session first.' });
      return;
    }

    const result = await this.engineService.step(
      session.nodes,
      session.edges,
      session,
      data.text,
    );

    this.sessions.set(client.id, {
      ...result.nextContext,
      nodes: session.nodes,
      edges: session.edges,
    });

    if (session.botId) {
      const botMsgs = result.outputs
        .filter((o) => o.type === 'message' && o.content)
        .map((o) => o.content as string);
      this.workspaceBotsRepo
        .recordConversationTurn({
          botId: session.botId,
          sessionId: client.id,
          channel: 'emulator',
          userMessage: data.text,
          botMessages: botMsgs,
          variables: result.nextContext.variables,
        })
        .catch(() => {});
    }

    client.emit('session_step', {
      outputs: result.outputs,
      variables: result.nextContext.variables,
      isWaitingForInput: result.nextContext.isWaitingForInput,
    });
  }

  @SubscribeMessage('reset_session')
  handleResetSession(@ConnectedSocket() client: Socket) {
    this.sessions.delete(client.id);
    client.emit('session_reset', { status: 'ok' });
  }
}

