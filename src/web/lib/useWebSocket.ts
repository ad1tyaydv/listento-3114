import { useEffect, useRef, useCallback } from 'react';

export interface WebSocketMessage {
  type: 'reaction' | 'upvote' | 'listener-joined' | 'listener-left' | 'listener-count' | 'pong';
  [key: string]: any;
}

export function useWebSocket(
  groupId: string,
  userId: string,
  userName: string,
  onMessage: (msg: WebSocketMessage) => void,
  onConnected?: () => void,
  onDisconnected?: () => void
) {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const pingIntervalRef = useRef<NodeJS.Timeout | null>(null);

  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/api/groups/${groupId}/ws?userId=${userId}&userName=${encodeURIComponent(userName)}`;

      const ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        console.log('[WS] Connected to room:', groupId);
        onConnected?.();

        // Send ping every 30s to keep connection alive
        if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);
        pingIntervalRef.current = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 30000);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          onMessage(msg);
        } catch (err) {
          console.error('Error parsing WebSocket message:', err);
        }
      };

      ws.onerror = (err) => {
        console.error('[WS] Error:', err);
      };

      ws.onclose = () => {
        console.log('[WS] Disconnected from room:', groupId);
        onDisconnected?.();
        if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);

        // Attempt reconnect after 3s
        if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = setTimeout(() => connect(), 3000);
      };

      wsRef.current = ws;
    } catch (err) {
      console.error('[WS] Connection error:', err);
      // Retry after 3s
      if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = setTimeout(() => connect(), 3000);
    }
  }, [groupId, userId, userName, onMessage, onConnected, onDisconnected]);

  const send = useCallback((msg: WebSocketMessage) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    } else {
      console.warn('[WS] WebSocket not connected');
    }
  }, []);

  const disconnect = useCallback(() => {
    if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
    if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
  }, []);

  useEffect(() => {
    connect();
    return () => disconnect();
  }, [connect, disconnect]);

  return { send, isConnected: wsRef.current?.readyState === WebSocket.OPEN };
}
