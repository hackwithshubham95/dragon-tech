'use client';

import { useCallback, useEffect, useRef } from 'react';

export const AUTO_REFRESH_INTERVAL_MS = 30_000;
export const AUTO_REFRESH_IDLE_MS = 3 * 60_000;

const MIN_CATCH_UP_GAP_MS = 1_000;
const ACTIVITY_EVENTS: Array<keyof WindowEventMap> = [
  'mousemove',
  'mousedown',
  'keydown',
  'touchstart',
  'scroll',
  'click',
];

export interface UseSmartAutoRefreshOptions {
  /** Polling interval in ms. Set <= 0 to disable periodic polling. Defaults to 30,000 ms. */
  intervalMs?: number;
  /** Idle pause threshold in ms. Defaults to 180,000 ms (3 minutes). */
  idleMs?: number;
  /** Disable polling when false (for example, while an entity id is missing). Defaults to true. */
  enabled?: boolean;
  /** Temporarily pause polling (for example, while a modal or write operation is active). */
  paused?: boolean;
}

/**
 * Runs a non-destructive background refresh callback on a fixed interval (default 30s).
 * Automatically pauses when the tab is hidden or after 3 minutes of user inactivity,
 * prevents overlapping requests, and triggers a throttled catch-up refresh when the user returns.
 */
export function useSmartAutoRefresh(
  onRefresh: () => void | Promise<unknown>,
  options: UseSmartAutoRefreshOptions = {}
) {
  const {
    intervalMs = AUTO_REFRESH_INTERVAL_MS,
    idleMs = AUTO_REFRESH_IDLE_MS,
    enabled = true,
    paused = false,
  } = options;

  const onRefreshRef = useRef(onRefresh);
  const pausedRef = useRef(paused);
  const inFlightRef = useRef(false);
  const lastActivityRef = useRef<number>(Date.now());
  const lastRunRef = useRef<number>(Date.now());
  const wasHiddenRef = useRef<boolean>(
    typeof document !== 'undefined' ? document.visibilityState !== 'visible' : false
  );
  const wasIdleRef = useRef<boolean>(false);

  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const isVisible = () =>
    typeof document === 'undefined' || document.visibilityState === 'visible';

  const runRefresh = useCallback(
    (force = false) => {
      if (!enabled || pausedRef.current) return;
      if (!isVisible()) {
        wasHiddenRef.current = true;
        return;
      }

      const now = Date.now();
      if (!force && now - lastActivityRef.current >= idleMs) {
        wasIdleRef.current = true;
        return;
      }

      if (inFlightRef.current) return;
      inFlightRef.current = true;
      lastRunRef.current = now;

      Promise.resolve()
        .then(() => onRefreshRef.current())
        .catch(() => {
          // Silent background refresh never crashes the UI
        })
        .finally(() => {
          inFlightRef.current = false;
        });
    },
    [enabled, idleMs]
  );

  useEffect(() => {
    if (!enabled) return;

    const markActive = () => {
      const now = Date.now();
      const returningFromIdle = wasIdleRef.current || now - lastActivityRef.current >= idleMs;
      lastActivityRef.current = now;
      if (returningFromIdle) {
        wasIdleRef.current = false;
        if (isVisible() && now - lastRunRef.current >= MIN_CATCH_UP_GAP_MS) {
          runRefresh(true);
        }
      }
    };

    const handleVisibility = () => {
      if (!isVisible()) {
        wasHiddenRef.current = true;
        return;
      }
      const now = Date.now();
      const returning = wasHiddenRef.current || wasIdleRef.current;
      wasHiddenRef.current = false;
      wasIdleRef.current = false;
      lastActivityRef.current = now;
      if (returning && now - lastRunRef.current >= MIN_CATCH_UP_GAP_MS) {
        runRefresh(true);
      }
    };

    const handleFocus = () => {
      const now = Date.now();
      const returning = wasHiddenRef.current || wasIdleRef.current;
      lastActivityRef.current = now;
      if (returning && isVisible() && now - lastRunRef.current >= MIN_CATCH_UP_GAP_MS) {
        wasHiddenRef.current = false;
        wasIdleRef.current = false;
        runRefresh(true);
      }
    };

    const timer =
      intervalMs > 0
        ? window.setInterval(() => {
            runRefresh(false);
          }, intervalMs)
        : null;

    for (const evt of ACTIVITY_EVENTS) {
      window.addEventListener(evt, markActive, { passive: true });
    }
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);

    return () => {
      if (timer !== null) window.clearInterval(timer);
      for (const evt of ACTIVITY_EVENTS) {
        window.removeEventListener(evt, markActive);
      }
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [enabled, idleMs, intervalMs, runRefresh]);

  return { runRefresh };
}
