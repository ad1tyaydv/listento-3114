import { useEffect, useRef, useCallback } from 'react';

export interface WebSocketMessage {
  type: 'upvote' | 'listener-joined' | 'listener-left' | 'listener-count' | 'pong';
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
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mountedRef = useRef(true);

  // Stable refs for callbacks — avoids reconnecting when parent re-renders
  const onMessageRef = useRef(onMessage);
  const onConnectedRef = useRef(onConnected);
  const onDisconnectedRef = useRef(onDisconnected);
  useEffect(() => { onMessageRef.current = onMessage; }, [onMessage]);
  useEffect(() => { onConnectedRef.current = onConnected; }, [onConnected]);
  useEffect(() => { onDisconnectedRef.current = onDisconnected; }, [onDisconnected]);

  const connect = useCallback(() => {
    // Don't connect until we have all required info
    if (!groupId || !userId || !userName) return;
    if (wsRef.current?.readyState === WebSocket.OPEN) return;
    if (wsRef.current?.readyState === WebSocket.CONNECTING) return;

    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/api/groups/${groupId}/ws?userId=${encodeURIComponent(userId)}&userName=${encodeURIComponent(userName)}`;

      const ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        if (!mountedRef.current) { ws.close(); return; }
        console.log('[WS] Connected to room:', groupId);
        onConnectedRef.current?.();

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
          onMessageRef.current(msg);
        } catch (err) {
          console.error('[WS] Error parsing message:', err);
        }
      };

      ws.onerror = (err) => {
        console.error('[WS] Error:', err);
      };

      ws.onclose = () => {
        if (!mountedRef.current) return;
        console.log('[WS] Disconnected from room:', groupId);
        onDisconnectedRef.current?.();
        if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);

        // Reconnect after 3s
        if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = setTimeout(() => {
          if (mountedRef.current) connect();
        }, 3000);
      };

      wsRef.current = ws;
    } catch (err) {
      console.error('[WS] Connection error:', err);
      if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = setTimeout(() => {
        if (mountedRef.current) connect();
      }, 3000);
    }
  // Only re-run when the actual connection params change
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, userId, userName]);

  const send = useCallback((msg: Record<string, any>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    } else {
      console.warn('[WS] Not connected, dropping message:', msg.type);
    }
  }, []);

  // Connect / reconnect when params change
  useEffect(() => {
    mountedRef.current = true;
    if (groupId && userId && userName) {
      connect();
    }
    return () => {
      mountedRef.current = false;
      if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
      if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [connect, groupId, userId, userName]);

  return { send, isConnected: wsRef.current?.readyState === WebSocket.OPEN };
}
