export class RoomHub {
  private state: DurableObjectState;
  private env: any;
  private clients: Set<WebSocket> = new Set();
  private groupId: string = '';
  private sessions: Map<WebSocket, { userId: string; userName: string }> = new Map();

  constructor(state: DurableObjectState, env: any) {
    this.state = state;
    this.env = env;
    this.groupId = new URL(state.id.toString()).hostname;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 400 });
    }

    const url = new URL(request.url);
    const userId = url.searchParams.get('userId') || '';
    const userName = url.searchParams.get('userName') || 'Anonymous';

    const { 0: client, 1: server } = new WebSocketPair();

    // Register client
    this.clients.add(server);
    this.sessions.set(server, { userId, userName });

    // Handle WebSocket messages
    server.accept();
    server.addEventListener('message', (event: Event) => this.handleMessage(server, event as MessageEvent));
    server.addEventListener('close', () => this.handleClose(server));

    // Notify others of new listener
    this.broadcast({
      type: 'listener-joined',
      userName,
      totalListeners: this.clients.size,
    });

    return new Response(null, { status: 101, webSocket: client });
  }

  private handleMessage(ws: WebSocket, event: MessageEvent) {
    try {
      const data = JSON.parse(event.data);
      const session = this.sessions.get(ws);

      switch (data.type) {
        case 'reaction':
          this.broadcast({
            type: 'reaction',
            emoji: data.emoji,
            userName: session?.userName || 'User',
            id: Math.random().toString(36).slice(2),
          });
          break;

        case 'upvote':
          this.broadcast({
            type: 'upvote',
            songId: data.songId,
            votes: data.votes,
          });
          break;

        case 'listener-count':
          this.broadcast({
            type: 'listener-count',
            totalListeners: this.clients.size,
          });
          break;

        case 'ping':
          ws.send(JSON.stringify({ type: 'pong' }));
          break;
      }
    } catch (err) {
      console.error('Error handling WebSocket message:', err);
    }
  }

  private handleClose(ws: WebSocket) {
    this.clients.delete(ws);
    const session = this.sessions.get(ws);
    this.sessions.delete(ws);

    if (session) {
      this.broadcast({
        type: 'listener-left',
        userName: session.userName,
        totalListeners: this.clients.size,
      });
    }
  }

  private broadcast(message: any) {
    const data = JSON.stringify(message);
    for (const client of this.clients) {
      try {
        client.send(data);
      } catch (err) {
        console.error('Error sending broadcast:', err);
      }
    }
  }
}
