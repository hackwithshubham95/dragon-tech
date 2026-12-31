'use client';

import { useEffect, useRef, useState } from 'react';
import type { RealtimeEventType } from './realtime-bus';

export interface ClientRealtimeEvent {
  id: string;
  type: RealtimeEventType;
  complaintId?: string;
  complaintToken?: string;
  taskId?: string;
  departmentCode?: string;
  targetDepartmentId?: string;
  targetUserId?: string;
  citizenId?: string;
  summary: string;
  timestamp: string;
}

/**
 * Connects to /api/realtime/stream via Server-Sent Events (SSE) with auto-reconnect
 * and timestamp-based catch-up sync so refreshing/reconnecting never loses updates.
 */
export function useRealtimeEvents(
  onEvent: (event: ClientRealtimeEvent) => void,
  options?: { enabled?: boolean }
) {
  const enabled = options?.enabled !== false;
  const onEventRef = useRef(onEvent);
  const lastSeenRef = useRef<string | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof EventSource === 'undefined') {
      return;
    }

    let source: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let cancelled = false;

    const connect = () => {
      if (cancelled) return;
      const since = lastSeenRef.current ? `?since=${encodeURIComponent(lastSeenRef.current)}` : '';
      source = new EventSource(`/api/realtime/stream${since}`);

      source.addEventListener('connected', () => {
        if (!cancelled) setConnected(true);
      });

      source.addEventListener('governance', (msg) => {
        try {
          const parsed = JSON.parse((msg as MessageEvent).data) as ClientRealtimeEvent;
          if (parsed?.timestamp) lastSeenRef.current = parsed.timestamp;
          onEventRef.current(parsed);
        } catch {
          // Ignore malformed frame
        }
      });

      source.onerror = () => {
        if (cancelled) return;
        setConnected(false);
        source?.close();
        if (reconnectTimer) window.clearTimeout(reconnectTimer);
        reconnectTimer = window.setTimeout(connect, 5000);
      };
    };

    connect();

    return () => {
      cancelled = true;
      setConnected(false);
      source?.close();
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
    };
  }, [enabled]);

  return { connected };
}
