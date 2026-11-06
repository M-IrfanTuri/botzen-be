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
import { Server, Socket } from 'socket.io';
import { EngineService, ExecutionContext } from '../engine/engine.service';

@WebSocketGateway({
  cors: {
    origin: '*',
  },
  namespace: '/emulator',
})
export class EmulatorGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(EmulatorGateway.name);
  private sessions = new Map<string, ExecutionContext & { nodes: any[]; edges: any[] }>();

  constructor(private engineService: EngineService) {}

  handleConnection(client: Socket) {
    this.logger.log(`Emulator client connected: ${client.id}`);
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Emulator client disconnected: ${client.id}`);
    this.sessions.delete(client.id);
  }

  @SubscribeMessage('start_session')
  async handleStartSession(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { flowId: string; nodes: any[]; edges: any[]; initialVariables?: Record<string, any> },
  ) {
    const context: ExecutionContext & { nodes: any[]; edges: any[] } = {
      sessionId: client.id,
      flowId: data.flowId || 'default',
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

