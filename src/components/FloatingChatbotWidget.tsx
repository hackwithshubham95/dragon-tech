'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, X, Sparkles } from 'lucide-react';
import AiChatbot from '@/components/AiChatbot';
import { useI18n } from '@/lib/i18n';
import type { Lang } from '@/lib/ui-api';

const TRIGGER_LABELS: Record<Lang, { open: string; close: string }> = {
  en: { open: 'Open JanSahayak AI Assistant', close: 'Close AI Assistant' },
  mr: { open: 'जनसहाय्यक AI सहाय्यक उघडा', close: 'AI सहाय्यक बंद करा' },
  hi: { open: 'जनसहायक AI सहायक खोलें', close: 'AI सहायक बंद करें' },
};

const MIN_WIDTH = 320;
const MIN_HEIGHT = 400;
const DEFAULT_WIDTH = 430;
const DEFAULT_HEIGHT = 580;
const MARGIN = 8;

type ResizeDir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

interface WindowRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function getDefaultRect(): WindowRect {
  if (typeof window === 'undefined') {
    return { left: 24, top: 80, width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT };
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(DEFAULT_WIDTH, Math.max(MIN_WIDTH, vw - 24));
  const height = Math.min(DEFAULT_HEIGHT, Math.max(MIN_HEIGHT, vh - 110));
  const rightGap = vw >= 640 ? 24 : 12;
  const bottomGap = vw >= 640 ? 96 : 84;
  return {
    left: Math.max(MARGIN, vw - width - rightGap),
    top: Math.max(MARGIN, vh - height - bottomGap),
    width,
    height,
  };
}

function clampRect(rect: WindowRect): WindowRect {
  if (typeof window === 'undefined') return rect;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const maxW = Math.max(MIN_WIDTH, vw - MARGIN * 2);
  const maxH = Math.max(MIN_HEIGHT, vh - MARGIN * 2);
  const width = Math.min(maxW, Math.max(Math.min(MIN_WIDTH, vw - MARGIN * 2), rect.width));
  const height = Math.min(maxH, Math.max(Math.min(MIN_HEIGHT, vh - MARGIN * 2), rect.height));
  const left = Math.min(Math.max(MARGIN, rect.left), Math.max(MARGIN, vw - width - MARGIN));
  const top = Math.min(Math.max(MARGIN, rect.top), Math.max(MARGIN, vh - 64));
  return { left, top, width, height };
}

export default function FloatingChatbotWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [rect, setRect] = useState<WindowRect | null>(null);
  const interactionRef = useRef<{
    kind: 'drag' | 'resize';
    dir?: ResizeDir;
    startX: number;
    startY: number;
    startRect: WindowRect;
  } | null>(null);

  const { lang } = useI18n();
  const labels = TRIGGER_LABELS[lang] || TRIGGER_LABELS.en;

  // Initialize default bottom-right position on first open and clamp on viewport resize
  useEffect(() => {
    if (isOpen && !rect) {
      setRect(getDefaultRect());
    }
  }, [isOpen, rect]);

  useEffect(() => {
    const handleResize = () => {
      setRect((prev) => (prev ? clampRect(prev) : prev));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const active = interactionRef.current;
      if (!active) return;
      const dx = e.clientX - active.startX;
      const dy = e.clientY - active.startY;
      const sr = active.startRect;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const minW = Math.min(MIN_WIDTH, vw - MARGIN * 2);
      const minH = Math.min(MIN_HEIGHT, vh - MARGIN * 2);

      if (active.kind === 'drag') {
        setRect(
          clampRect({
            left: sr.left + dx,
            top: sr.top + dy,
            width: sr.width,
            height: sr.height,
          })
        );
        return;
      }

      const dir = active.dir || 'se';
      let left = sr.left;
      let top = sr.top;
      let width = sr.width;
      let height = sr.height;

      if (dir.includes('e')) {
        width = Math.min(vw - sr.left - MARGIN, Math.max(minW, sr.width + dx));
      }
      if (dir.includes('s')) {
        height = Math.min(vh - sr.top - MARGIN, Math.max(minH, sr.height + dy));
      }
      if (dir.includes('w')) {
        const nextWidth = Math.min(sr.left + sr.width - MARGIN, Math.max(minW, sr.width - dx));
        left = sr.left + (sr.width - nextWidth);
        width = nextWidth;
      }
      if (dir.includes('n')) {
        const nextHeight = Math.min(sr.top + sr.height - MARGIN, Math.max(minH, sr.height - dy));
        top = sr.top + (sr.height - nextHeight);
        height = nextHeight;
      }

      setRect({ left, top, width, height });
    };

    const onPointerUp = () => {
      interactionRef.current = null;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  const handleHeaderPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // Do not start dragging when pressing interactive header controls (mute, close, links)
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, select, textarea')) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const current = rect || getDefaultRect();
      interactionRef.current = {
        kind: 'drag',
        startX: e.clientX,
        startY: e.clientY,
        startRect: current,
      };
    },
    [rect]
  );

  const handleResizePointerDown = useCallback(
    (dir: ResizeDir) => (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const current = rect || getDefaultRect();
      interactionRef.current = {
        kind: 'resize',
        dir,
        startX: e.clientX,
        startY: e.clientY,
        startRect: current,
      };
    },
    [rect]
  );

  const handleResetRect = useCallback(() => {
    setRect(getDefaultRect());
  }, []);

  const activeRect = rect || getDefaultRect();
  // Smoothly scale text, icons, cards, and inputs proportionally when the user resizes the chatbot
  const widthScale = activeRect.width / DEFAULT_WIDTH;
  const heightScale = activeRect.height / DEFAULT_HEIGHT;
  const blendedScale = Math.sqrt(Math.max(0.25, widthScale * heightScale));
  const uiScale = Number(Math.min(1.5, Math.max(0.86, 1 + (blendedScale - 1) * 0.6)).toFixed(3));

  return (
    <>
      {/* Movable & Resizable AI Chatbot Window */}
      {isOpen && (
        <div
          style={{
            left: `${activeRect.left}px`,
            top: `${activeRect.top}px`,
            width: `${activeRect.width}px`,
            height: `${activeRect.height}px`,
          }}
          className="fixed z-50 rounded-2xl animate-rise"
        >
          <div
            style={{
              width: `${activeRect.width / uiScale}px`,
              height: `${activeRect.height / uiScale}px`,
              zoom: uiScale,
            }}
            className="overflow-hidden rounded-2xl"
          >
            <AiChatbot
              isInline={false}
              onClose={() => setIsOpen(false)}
              onHeaderPointerDown={handleHeaderPointerDown}
              onHeaderDoubleClick={handleResetRect}
            />
          </div>

          {/* Edge & Corner Resize Handles (mouse + touch) */}
          <div
            onPointerDown={handleResizePointerDown('n')}
            className="absolute -top-1 left-3 right-3 h-2 cursor-ns-resize touch-none"
            aria-hidden="true"
          />
          <div
            onPointerDown={handleResizePointerDown('s')}
            className="absolute -bottom-1 left-3 right-3 h-2 cursor-ns-resize touch-none"
            aria-hidden="true"
          />
          <div
            onPointerDown={handleResizePointerDown('w')}
            className="absolute top-3 bottom-3 -left-1 w-2 cursor-ew-resize touch-none"
            aria-hidden="true"
          />
          <div
            onPointerDown={handleResizePointerDown('e')}
            className="absolute top-3 bottom-3 -right-1 w-2 cursor-ew-resize touch-none"
            aria-hidden="true"
          />
          <div
            onPointerDown={handleResizePointerDown('nw')}
            title="Drag to resize"
            className="absolute -top-1 -left-1 h-4 w-4 cursor-nwse-resize touch-none flex items-start justify-start p-0.5"
            aria-hidden="true"
          >
            <span className="h-2.5 w-2.5 border-t-2 border-l-2 border-accent/70 rounded-tl-sm" />
          </div>
          <div
            onPointerDown={handleResizePointerDown('ne')}
            className="absolute -top-1 -right-1 h-4 w-4 cursor-nesw-resize touch-none"
            aria-hidden="true"
          />
          <div
            onPointerDown={handleResizePointerDown('sw')}
            className="absolute -bottom-1 -left-1 h-4 w-4 cursor-nesw-resize touch-none"
            aria-hidden="true"
          />
          <div
            onPointerDown={handleResizePointerDown('se')}
            title="Drag to resize"
            className="absolute -bottom-1 -right-1 h-4 w-4 cursor-nwse-resize touch-none flex items-end justify-end p-0.5"
            aria-hidden="true"
          >
            <span className="h-2.5 w-2.5 border-b-2 border-r-2 border-brand/70 rounded-br-sm" />
          </div>
        </div>
      )}

      {/* Floating AI Assistant Launcher Button */}
      <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 flex flex-col items-end">
        <div className="relative flex items-center justify-end">
          {!isOpen && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-1.5 rounded-full bg-accent/30 blur-md animate-pulse"
            />
          )}

          <button
            type="button"
            onClick={() => setIsOpen((prev) => !prev)}
            aria-label={isOpen ? labels.close : labels.open}
            aria-expanded={isOpen}
            title={isOpen ? labels.close : labels.open}
            className="group relative flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full bg-brand hover:bg-brand-600 text-white border-2 border-accent shadow-[0_6px_22px_rgba(13,92,86,0.38),0_0_16px_rgba(223,138,28,0.28)] hover:shadow-[0_8px_28px_rgba(13,92,86,0.48),0_0_22px_rgba(223,138,28,0.45)] hover:scale-105 active:scale-95 transition-all duration-200 cursor-pointer focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2"
          >
            {isOpen ? (
              <X className="w-5 h-5 sm:w-6 sm:h-6 text-white transition-transform duration-200" />
            ) : (
              <div className="relative flex items-center justify-center">
                <Bot className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
                <Sparkles className="w-3 h-3 text-accent-50 fill-accent animate-pulse absolute -top-1.5 -right-2" />
              </div>
            )}

            {!isOpen && (
              <span
                aria-hidden="true"
                className="absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full bg-ok ring-2 ring-paper-2"
              />
            )}
          </button>
        </div>
      </div>
    </>
  );
}
