'use client';

import React, { useState } from 'react';
import { Bot, X, Sparkles } from 'lucide-react';
import AiChatbot from '@/components/AiChatbot';
import { useI18n } from '@/lib/i18n';
import type { Lang } from '@/lib/ui-api';

const TRIGGER_LABELS: Record<Lang, { open: string; close: string }> = {
  en: { open: 'Open JanSahayak AI Assistant', close: 'Close AI Assistant' },
  mr: { open: 'जनसहाय्यक AI सहाय्यक उघडा', close: 'AI सहाय्यक बंद करा' },
  hi: { open: 'जनसहायक AI सहायक खोलें', close: 'AI सहायक बंद करें' },
};

export default function FloatingChatbotWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const { lang } = useI18n();
  const labels = TRIGGER_LABELS[lang] || TRIGGER_LABELS.en;

  return (
    <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 flex flex-col items-end max-w-[calc(100vw-2rem)]">
      {/* Existing AI Chatbot Interface */}
      {isOpen && (
        <div className="mb-3 w-[calc(100vw-2rem)] sm:w-auto max-w-full rounded-2xl animate-rise">
          <AiChatbot isInline={false} onClose={() => setIsOpen(false)} />
        </div>
      )}

      {/* Floating AI Assistant Icon Button */}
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
  );
}
