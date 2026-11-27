/**
 * @fileoverview Server-Sent Events (SSE) hub for real-time telemetry streaming.
 */

export class SseHub {
  /**
   * @param {Object} [options]
   * @param {number} [options.heartbeatMs=15000]
   */
  constructor(options = {}) {
    this.heartbeatMs = options.heartbeatMs ?? 15000;
    /** @type {Set<{ id: number, res: import('node:http').ServerResponse, sessionId: string|null }>} */
    this.clients = new Set();
    this.nextClientId = 1;
    this.heartbeatTimer = null;
  }

  startHeartbeat() {
    if (this.heartbeatTimer || this.heartbeatMs <= 0) return;
    this.heartbeatTimer = setInterval(() => {
      if (this.clients.size === 0) return;
      this.broadcast('heartbeat', { timestamp: new Date().toISOString(), sseClients: this.clients.size });
    }, this.heartbeatMs);
    this.heartbeatTimer.unref?.();
  }

  stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  /**
   * Registers an HTTP response as an SSE subscriber.
   * @param {import('node:http').ServerResponse} res
   * @param {string|null} [sessionId]
   */
  addClient(res, sessionId = null) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      'X-Accel-Buffering': 'no',
    });

    const client = {
      id: this.nextClientId++,
      res,
      sessionId: sessionId || null,
    };
    this.clients.add(client);
    this.startHeartbeat();

    this.sendToClient(client, 'connected', {
      clientId: client.id,
      sessionId: client.sessionId,
      sseClients: this.clients.size,
      timestamp: new Date().toISOString(),
    });

    const cleanup = () => {
      this.clients.delete(client);
      if (this.clients.size === 0) {
        this.stopHeartbeat();
      }
    };

    res.on('close', cleanup);
    res.on('error', cleanup);
    return client;
  }

  /**
   * @param {{ res: import('node:http').ServerResponse }} client
   * @param {string} eventName
   * @param {unknown} payload
   */
  sendToClient(client, eventName, payload) {
    if (client.res.writableEnded || client.res.destroyed) {
      this.clients.delete(client);
      return;
    }
    try {
      const data = JSON.stringify(payload);
      client.res.write(`event: ${eventName}\ndata: ${data}\n\n`);
    } catch {
      this.clients.delete(client);
    }
  }

  /**
   * Broadcasts an event to matching SSE clients.
   * @param {string} eventName
   * @param {Record<string, any>} payload
   * @param {string|null} [sessionId]
   */
  broadcast(eventName, payload, sessionId = null) {
    for (const client of this.clients) {
      if (sessionId && client.sessionId && client.sessionId !== sessionId) {
        continue;
      }
      this.sendToClient(client, eventName, payload);
    }
  }

  closeAll() {
    this.stopHeartbeat();
    for (const client of this.clients) {
      try {
        client.res.end();
      } catch {
        // Ignore socket teardown errors
      }
    }
    this.clients.clear();
  }

  get clientCount() {
    return this.clients.size;
  }
}
