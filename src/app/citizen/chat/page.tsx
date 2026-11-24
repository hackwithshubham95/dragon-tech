'use client';

import React from 'react';
import Link from 'next/link';
import {
  Bot,
  Mic,
  MessageSquare,
  Shield,
  CheckCircle2,
  Sparkles,
  ArrowRight,
  FileText,
  Search,
  Layers,
  ChevronRight,
  Info,
} from 'lucide-react';
import AiChatbot from '@/components/AiChatbot';

export default function CitizenChatPage() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-xs font-bold border border-emerald-300">
            <span className="w-2 h-2 rounded-full bg-emerald-600 animate-ping" />
            VOICE + TEXT 01 • CONVERSATIONAL INTAKE
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-1">
            JanSahayak AI • Conversational Chatbot
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Multimodal & Multilingual AI Interface for Informal Civic Complaints (Marathi, Hindi & English)
          </p>
        </div>

        {/* Quick Mode Switcher */}
        <div className="flex items-center gap-2">
          <Link
            href="/citizen/new"
            className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition border border-slate-200"
          >
            <FileText className="w-3.5 h-3.5 text-slate-600" />
            <span>पारंपारिक फॉर्म (Standard Form)</span>
          </Link>
          <Link
            href="/citizen/complaints"
            className="px-3 py-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold flex items-center gap-1.5 transition shadow-xs"
          >
            <span>माझ्या तक्रारी (My Complaints)</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Main Grid: Hackathon Spec Card (Left) + Interactive AI Chatbot (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Hackathon Specification & Behaviors Card */}
        <div className="lg:col-span-4 space-y-4">
          {/* Spec Card Matching User's Image */}
          <div className="bg-slate-900 text-white rounded-2xl p-5 sm:p-6 border border-slate-800 shadow-lg space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-400 font-bold font-mono">
                  01
                </div>
                <div>
                  <span className="text-[10px] font-bold tracking-widest text-emerald-400 uppercase bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-800">
                    VOICE + TEXT
                  </span>
                  <h2 className="text-base font-bold text-white tracking-tight mt-0.5 font-mono">
                    Conversational Intake
                  </h2>
                </div>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed font-sans">
              A natural interface (text-based and voice-based) that accepts messy, human-like complaints in
              <strong> Marathi, Hindi or English</strong> and converts them into a structured draft
              (category, description, location, urgency, missing details) for the citizen to confirm before
              submission.
            </p>

            <div className="pt-2 border-t border-slate-800 space-y-2.5">
              <div className="text-[11px] font-bold text-amber-400 uppercase tracking-wider font-mono">
                KEY SPECS & BEHAVIORS:
              </div>

              <div className="space-y-2 text-xs text-slate-300">
                <div className="flex items-start gap-2">
                  <span className="text-emerald-400 font-bold shrink-0">▶</span>
                  <span>Voice & text intake handling informal, colloquial complaints</span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="text-emerald-400 font-bold shrink-0">▶</span>
                  <span>Fluent support for Marathi, Hindi, and English</span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="text-emerald-400 font-bold shrink-0">▶</span>
                  <span>Extracts structured payload: Category, Description, Location, Urgency, & Missing Details</span>
                </div>
                <div className="flex items-start gap-2">
                  <span className="text-emerald-400 font-bold shrink-0">▶</span>
                  <span>Citizen confirmation gate before final ticket submission</span>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Guidance Box */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3 text-xs">
            <div className="flex items-center gap-2 text-slate-900 font-bold">
              <Sparkles className="w-4 h-4 text-orange-600" />
              <span>कसे वापरावे (How to test):</span>
            </div>
            <ul className="space-y-2 text-slate-600 text-[11px]">
              <li className="flex items-start gap-2">
                <span className="w-4 h-4 rounded-full bg-orange-100 text-orange-700 font-bold flex items-center justify-center shrink-0 text-[10px]">
                  1
                </span>
                <span>
                  <strong>माइक किंवा चॅट:</strong> माइक बटण दाबून आवाजात बोला किंवा खालील उदाहरणांमधून एक निवडा.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="w-4 h-4 rounded-full bg-orange-100 text-orange-700 font-bold flex items-center justify-center shrink-0 text-[10px]">
                  2
                </span>
                <span>
                  <strong>AI विश्लेषण:</strong> AI तुमच्या तक्रारीमधून विभाग, प्रकार, स्थळ आणि तातडी शोधून काढेल.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="w-4 h-4 rounded-full bg-orange-100 text-orange-700 font-bold flex items-center justify-center shrink-0 text-[10px]">
                  3
                </span>
                <span>
                  <strong>नागरिक पुष्टीकरण:</strong> ड्राफ्ट तपासा आणि थेट चॅटमध्ये <em>"तक्रार दाखल करा"</em> दाबा.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="w-4 h-4 rounded-full bg-orange-100 text-orange-700 font-bold flex items-center justify-center shrink-0 text-[10px]">
                  4
                </span>
                <span>
                  <strong>टोकन ट्रॅकिंग:</strong> चॅटमध्येच <code>MH-MC-2026-XXXXX</code> टोकन टाकून थेट स्टेटस तपासा!
                </span>
              </li>
            </ul>
          </div>
        </div>

        {/* Right Column: Interactive Conversational Chatbot */}
        <div className="lg:col-span-8">
          <AiChatbot isInline={true} />
        </div>
      </div>
    </div>
  );
}
