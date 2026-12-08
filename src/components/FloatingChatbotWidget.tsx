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
        <div className="mb-3 animate-fadeIn">
          <AiChatbot isInline={false} onClose={() => setIsOpen(false)} />
        </div>
      )}

      {/* Floating Trigger Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="group flex items-center gap-2.5 px-4 py-3 rounded-full bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-lg hover:shadow-xl transition-all duration-200 border border-orange-500 cursor-pointer"
        title="Open JanSahayak AI Conversational Chatbot"
      >
        <div className="relative">
          <div className="w-7 h-7 rounded-full bg-orange-700 flex items-center justify-center border border-white/25">
            {isOpen ? <X className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
          </div>
          <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-orange-600" />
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
