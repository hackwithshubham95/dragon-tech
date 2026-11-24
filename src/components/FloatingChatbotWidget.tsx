'use client';

import React, { useState } from 'react';
import { Bot, X, MessageSquare, Sparkles } from 'lucide-react';
import AiChatbot from '@/components/AiChatbot';

export default function FloatingChatbotWidget() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end">
      {/* Floating Chat Window */}
      {isOpen && (
        <div className="mb-3 animate-in fade-in slide-in-from-bottom-5 duration-200">
          <AiChatbot isInline={false} onClose={() => setIsOpen(false)} />
        </div>
      )}

      {/* Floating Trigger Bubble Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="group flex items-center gap-2.5 px-4 py-3 rounded-full bg-gradient-to-r from-orange-600 to-amber-600 text-white font-bold text-xs shadow-xl hover:shadow-orange-500/25 hover:scale-105 active:scale-95 transition-all border border-orange-400 cursor-pointer"
        title="Open JanSahayak AI Conversational Chatbot"
      >
        <div className="relative">
          <div className="w-7 h-7 rounded-full bg-white/20 flex items-center justify-center">
            {isOpen ? <X className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
          </div>
          <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-orange-600 animate-pulse" />
        </div>

        <div className="text-left">
          <div className="leading-tight flex items-center gap-1">
            <span>AI सहाय्यक</span>
            <Sparkles className="w-3 h-3 text-amber-200" />
          </div>
          <div className="text-[10px] text-orange-100 font-normal leading-tight">
            {isOpen ? 'Close' : 'Chat & Voice Intake'}
          </div>
        </div>
      </button>
    </div>
  );
}
