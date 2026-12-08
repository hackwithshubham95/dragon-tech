'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import {
  Send,
  Mic,
  MicOff,
  Sparkles,
  Bot,
  User,
  Shield,
  MapPin,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  ChevronDown,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
  Maximize2,
  Minimize2,
  Info,
  Check,
} from 'lucide-react';

interface StructuredDraft {
  category: string;
  subcategory: string;
  description: string;
  location_text: string;
  urgency: 'LOW' | 'MEDIUM' | 'HIGH' | 'EMERGENCY';
  department_id: string;
  department_name: string;
  sla_days: number;
  sla_hours: number;
  sensitive: boolean;
  identity_hidden: boolean;
  auto_resolution_permitted: boolean;
  missing_details: string[];
  raw_text: string;
  language: string;
  confidence?: number;
  provider_mode?: 'GEMINI_LIVE' | 'MOCK_FALLBACK';
  is_mock?: boolean;
  model_used?: string;
  ai_failed?: boolean;
  fallback_reason?: string;
  mandatory_human_review?: boolean;
  human_review_reasons?: string[];
}

interface AiMeta {
  provider_mode: 'GEMINI_LIVE' | 'MOCK_FALLBACK';
  is_mock: boolean;
  model_used: string;
  ai_failed?: boolean;
  fallback_reason?: string;
}

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  aiMeta?: AiMeta;
  structuredDraft?: StructuredDraft;
  confirmedTicket?: {
    id: string;
    complaint_id: string;
    status: string;
    department: string;
    sla_hours: number;
  };
  trackedComplaint?: {
    id: string;
    complaint_id: string;
    status: string;
    department: string;
    location: string;
    isHistorical: boolean;
  };
  quickReplies?: string[];
}

const SAMPLE_QUICK_CHIPS = [
  { label: '🏛️ ही वेबसाईट काय आहे?', text: 'जनसहाय्यक AI ही वेबसाईट काय आहे आणि कशी काम करते?' },
  { label: '🤖 Agent 2 व 3 काय करतात?', text: 'Agent 2 आणि Agent 3 काय काम करतात ते सांगा.' },
  { label: '⏱️ तक्रार प्रक्रिया व SLA', text: 'तक्रार निवारण प्रक्रिया आणि निवारण कालमर्यादा (SLA) काय आहे?' },
  { label: '🗑️ कचरा उचलला नाही', text: 'आमच्या गल्लीमध्ये ३ दिवसांपासून कचरा साचला आहे, घंटागाडी आलेली नाही. प्रभाग १, शिवाजी नगर.' },
  { label: '💧 पाण्याची गळती', text: 'मुख्य रस्त्यावर पिण्याच्या पाण्याची पाइपलाइन फुटली असून हजारो लिटर पाणी वाया जात आहे. बस स्थानकासमोर.' },
  { label: '🛡️ लाचखोरी / गोपनीय तक्रार', text: 'लाचखोरी किंवा भ्रष्टाचाराची गोपनीय तक्रार कशी नोंदवायची?' },
  { label: '🔍 तक्रार स्टेटस तपासा', text: 'माझी तक्रार स्थिती तपासा' },
];

export default function AiChatbot({
  isInline = false,
  onClose,
}: {
  isInline?: boolean;
  onClose?: () => void;
}) {
  const router = useRouter();
  const { user } = useAuth();

  // Chat States
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'welcome-msg',
      role: 'assistant',
      content:
        'नमस्कार! मी **जनसहाय्यक AI सहाय्यक** आहे. 🏛️\n\nआपण आपल्या वॉर्ड किंवा परिसरातील कोणतीही नागरी समस्या (कचरा, पाणीपुरवठा, खड्डे, पथदिवे, गटार) **मराठी, हिंदी किंवा इंग्रजीत** बोलून किंवा टाईप करून सांगू शकता.\n\nमी त्वरित आपले अधिकृत निवेदन तयार करून देईन. खालील पर्यायांमधून निवडा किंवा आपली समस्या सांगा:',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      quickReplies: [
        '🏛️ ही वेबसाईट काय आहे?',
        '🤖 Agent 2 व 3 काय काम करतात?',
        '🗑️ कचरा उचलला नाही',
        '💧 पाण्याची गळती',
        '🔍 तक्रार स्टेटस तपासा',
      ],
    },
  ]);

  const [inputText, setInputText] = useState('');
  const [language, setLanguage] = useState<'mr' | 'hi' | 'en'>('mr');
  const [isRecording, setIsRecording] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [ttsEnabled, setTtsEnabled] = useState(false);

  // Edit draft states
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [editedLocation, setEditedLocation] = useState('');
  const [editedDescription, setEditedDescription] = useState('');
  const [editedUrgency, setEditedUrgency] = useState<string>('MEDIUM');
  const [isSubmittingTicket, setIsSubmittingTicket] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, editingDraftId]);

  // Web Speech API Voice Dictation
  const toggleRecording = () => {
    if (isRecording) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch (e) {}
      }
      setIsRecording(false);
      return;
    }

    const SpeechRecognition =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    if (SpeechRecognition) {
      try {
        const recognition = new SpeechRecognition();
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.lang = language === 'mr' ? 'mr-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';

        recognition.onstart = () => setIsRecording(true);
        recognition.onresult = (event: any) => {
          const transcript = Array.from(event.results)
            .map((r: any) => r[0].transcript)
            .join('');
          setInputText(transcript);
        };
        recognition.onerror = () => setIsRecording(false);
        recognition.onend = () => setIsRecording(false);

        recognitionRef.current = recognition;
        recognition.start();
        return;
      } catch (e) {
        console.warn('SpeechRecognition failed to initialize:', e);
      }
    }

    // Fallback simulation if microphone permission not granted
    setIsRecording(true);
    setTimeout(() => {
      const sample =
        language === 'hi'
          ? 'हमारे मोहल्ले में पिछले तीन दिनों से कचरा नहीं उठाया गया है। प्रभाग क्र. २, क्रांति चौक।'
          : language === 'en'
          ? 'Garbage has not been collected from our lane for 3 days. Near Shivaji Nagar, Ward 1.'
          : 'आमच्या गल्लीमध्ये ३ दिवसांपासून कचरा साचला असून घंटागाडी आलेली नाही. प्रभाग क्र. १, शिवाजी नगर.';
      setInputText(sample);
      setIsRecording(false);
    }, 2000);
  };

  // Text-to-Speech function
  const speakText = (text: string) => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    try {
      window.speechSynthesis.cancel();
      // Strip markdown asterisks
      const clean = text.replace(/[*#`_]/g, '');
      const utterance = new SpeechSynthesisUtterance(clean);
      utterance.lang = language === 'mr' ? 'mr-IN' : language === 'hi' ? 'hi-IN' : 'en-IN';
      window.speechSynthesis.speak(utterance);
    } catch (e) {
      console.warn('TTS error:', e);
    }
  };

  // Send Message to Chatbot
  const handleSendMessage = async (textToSend?: string) => {
    const raw = (textToSend || inputText).trim();
    if (!raw || isSending) return;

    const userMessage: Message = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: raw,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInputText('');
    setIsSending(true);

    try {
      const history = messages
        .filter((m) => m.id !== 'welcome-msg')
        .map((m) => ({ role: m.role, content: m.content }));

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: raw,
          conversationHistory: history,
          language,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to process message');
      }

      const botMessage: Message = {
        id: `bot-${Date.now()}`,
        role: 'assistant',
        content: data.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        aiMeta: data.aiMeta,
        structuredDraft: data.structuredDraft,
        trackedComplaint: data.trackedComplaint,
        quickReplies: data.quickReplies,
      };

      setMessages((prev) => [...prev, botMessage]);

      if (ttsEnabled) {
        speakText(data.reply);
      }
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-err-${Date.now()}`,
          role: 'assistant',
          content: 'माफ करा, तांत्रिक अडचणीमुळे संदेश पाठवता आला नाही. कृपया पुन्हा प्रयत्न करा.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  // Confirm & Register Grievance Gate (Step 5 in Conversational Intake)
  const handleConfirmRegistration = async (messageId: string, draft: StructuredDraft) => {
    setIsSubmittingTicket(true);
    try {
      const citizenId = user?.id || 'citizen-demo-1';
      const res = await fetch('/api/complaints/register-confirmed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          citizenId,
          confirmedCategory: draft.category,
          confirmedSubcategory: draft.subcategory,
          confirmedDescription: editedDescription || draft.description,
          confirmedLocation: editedLocation || draft.location_text,
          confirmedUrgency: editedUrgency || draft.urgency,
          confirmedDepartmentId: draft.department_id,
          originalText: draft.raw_text,
          language: draft.language || language,
          affectedPopulation: 'Ward residents',
          aiExtractedJson: draft,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to register grievance');
      }

      const complaint = data.complaint;

      // Update message with confirmed state
      setMessages((prev) =>
        prev.map((msg) => {
          if (msg.id === messageId) {
            return {
              ...msg,
              structuredDraft: undefined,
              confirmedTicket: {
                id: complaint.id,
                complaint_id: complaint.complaint_id,
                status: complaint.status || 'SUBMITTED',
                department: draft.department_name,
                sla_hours: draft.sla_hours || 48,
              },
            };
          }
          return msg;
        })
      );

      setEditingDraftId(null);
    } catch (e: any) {
      alert(`Submission error: ${e.message}`);
    } finally {
      setIsSubmittingTicket(false);
    }
  };

  const copyToClipboard = (token: string) => {
    navigator.clipboard.writeText(token);
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(null), 2500);
  };

  return (
    <div
      className={`flex flex-col bg-white overflow-hidden ${
        isInline
          ? 'h-[750px] rounded-xl border border-slate-200 shadow-sm'
          : 'h-[620px] w-full sm:w-[440px] rounded-xl border border-slate-200 shadow-xl'
      }`}
    >
      {/* Chatbot Header */}
      <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between shrink-0 border-b-2 border-orange-500">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-orange-600 border border-orange-500 flex items-center justify-center font-bold text-lg">
            <Bot className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-sm tracking-tight">JanSahayak AI</span>
              <span className="text-[10px] bg-orange-500 text-white px-1.5 py-0.5 rounded font-bold">
                Mitra
              </span>
            </div>
            <p className="text-[11px] text-slate-200 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              Multimodal Civic Assistant • संभाषण सहाय्यक
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Language Selector */}
          <div className="flex bg-slate-800 rounded-lg p-0.5 text-[11px] font-semibold border border-slate-700">
            <button
              onClick={() => setLanguage('mr')}
              className={`px-1.5 py-0.5 rounded transition-colors ${
                language === 'mr' ? 'bg-white text-slate-900' : 'text-slate-200 hover:text-white'
              }`}
            >
              मराठी
            </button>
            <button
              onClick={() => setLanguage('hi')}
              className={`px-1.5 py-0.5 rounded transition-colors ${
                language === 'hi' ? 'bg-white text-slate-900' : 'text-slate-200 hover:text-white'
              }`}
            >
              हिंदी
            </button>
            <button
              onClick={() => setLanguage('en')}
              className={`px-1.5 py-0.5 rounded transition-colors ${
                language === 'en' ? 'bg-white text-slate-900' : 'text-slate-200 hover:text-white'
              }`}
            >
              EN
            </button>
          </div>

          {/* TTS Audio Toggle */}
          <button
            onClick={() => setTtsEnabled(!ttsEnabled)}
            className={`p-1.5 rounded-lg border transition-colors ${
              ttsEnabled ? 'bg-white text-slate-900 border-white' : 'bg-slate-800 text-white/80 border-slate-700 hover:bg-slate-700'
            }`}
            title={ttsEnabled ? 'Mute AI voice' : 'Enable AI voice speech'}
          >
            {ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          {/* Close button if floating modal */}
          {!isInline && onClose && (
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg bg-black/20 text-white hover:bg-black/40 transition border border-white/20 ml-1"
              title="Close Chat"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50 text-xs">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[90%] sm:max-w-[85%] rounded-2xl p-3.5 shadow-2xs space-y-2.5 ${
                msg.role === 'user'
                  ? 'bg-orange-600 text-white rounded-br-xs'
                  : 'bg-white border border-slate-200 text-slate-800 rounded-bl-xs'
              }`}
            >
              {/* Message Header */}
              <div className="flex items-center justify-between gap-3 text-[10px] opacity-75 border-b border-black/10 pb-1.5">
                <span className="font-bold flex items-center gap-1">
                  {msg.role === 'user' ? (
                    <>
                      <User className="w-3 h-3" />
                      <span>नागरिक (You)</span>
                    </>
                  ) : (
                    <>
                      <Bot className="w-3 h-3 text-orange-600" />
                      <span>JanSahayak AI</span>
                      {msg.aiMeta && (
                        <span
                          className={`ml-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${
                            msg.aiMeta.is_mock
                              ? 'bg-amber-100 text-amber-900 border-amber-300'
                              : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                          }`}
                        >
                          {msg.aiMeta.is_mock ? 'Mock AI' : 'Live Gemini'}
                        </span>
                      )}
                    </>
                  )}
                </span>
                <span>{msg.timestamp}</span>
              </div>

              {/* Message Text with bold/newlines rendered cleanly */}
              <div className="whitespace-pre-wrap leading-relaxed text-xs">
                {msg.content}
              </div>

              {/* Tracked Grievance Card inside chat */}
              {msg.trackedComplaint && (
                <div className="mt-3 p-3 rounded-xl bg-orange-50 border border-orange-200 space-y-2 text-slate-900">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-orange-900">
                      टोकन: {msg.trackedComplaint.complaint_id}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded font-bold bg-amber-100 text-amber-900 border border-amber-300">
                      {msg.trackedComplaint.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 space-y-0.5">
                    <div>🏛️ विभाग: {msg.trackedComplaint.department}</div>
                    <div>📍 ठिकाण: {msg.trackedComplaint.location}</div>
                  </div>
                  <div className="pt-2 border-t border-orange-200/60 flex items-center gap-2">
                    <Link
                      href={`/citizen/complaints/${msg.trackedComplaint.complaint_id}`}
                      className="flex-1 text-center py-1.5 px-3 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold text-[11px] flex items-center justify-center gap-1 transition"
                    >
                      <span>लाइव्ह ट्रॅक करा</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  </div>
                </div>
              )}

              {/* Citizen Confirmation Gate (Interactive Draft Card) */}
              {msg.structuredDraft && (
                <div className="mt-3 p-3.5 rounded-xl bg-white border-2 border-orange-400 space-y-3 text-slate-800 shadow-sm">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                    <div className="flex items-center gap-1.5 text-slate-900 font-bold text-xs">
                      <Shield className="w-4 h-4 text-orange-600" />
                      <span>नागरिक सत्यापन कार्ड (Confirmation Gate)</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-orange-600 text-white font-bold">
                      Pending Citizen Approval
                    </span>
                  </div>

                  {/* AI Provider Telemetry & Confidence Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg bg-white/80 border border-orange-200/80 text-[10px]">
                    {msg.structuredDraft.is_mock ? (
                      <span className="inline-flex items-center gap-1 font-bold text-amber-900">
                        <Bot className="w-3 h-3 text-amber-700" />
                        <span>Mock AI Fallback</span>
                        <span className="font-mono text-[9px] text-slate-500">
                          ({msg.structuredDraft.model_used || 'mock-deterministic-v1'})
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-bold text-emerald-800">
                        <Sparkles className="w-3 h-3 text-emerald-600" />
                        <span>Live Gemini ({msg.structuredDraft.model_used || 'gemini-3.6-flash'})</span>
                      </span>
                    )}
                    {typeof msg.structuredDraft.confidence === 'number' && (
                      <span
                        className={`font-bold px-1.5 py-0.5 rounded ${
                          msg.structuredDraft.confidence < 0.75
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-emerald-50 text-emerald-800'
                        }`}
                      >
                        Confidence: {Math.round(msg.structuredDraft.confidence * 100)}%
                      </span>
                    )}
                  </div>

                  {(msg.structuredDraft.mandatory_human_review || msg.structuredDraft.ai_failed) && (
                    <div className="p-2 rounded-lg bg-amber-100/80 border border-amber-300 text-amber-950 text-[10px] flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                      <span>
                        <strong>Human Review Queued:</strong>{' '}
                        {msg.structuredDraft.ai_failed
                          ? 'Live AI fallback active — Desk Operator will verify before dispatch.'
                          : 'Policy / low-confidence gate triggered — Desk Operator will review.'}
                      </span>
                    </div>
                  )}

                  {editingDraftId !== msg.id ? (
                    /* Read-Only Summary of AI Extraction */
                    <div className="space-y-2 text-[11px]">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="p-2 rounded-lg bg-white border border-orange-200">
                          <span className="text-[10px] text-slate-500 block">जबाबदार विभाग:</span>
                          <span className="font-bold text-slate-900">
                            {msg.structuredDraft.department_name}
                          </span>
                        </div>
                        <div className="p-2 rounded-lg bg-white border border-orange-200">
                          <span className="text-[10px] text-slate-500 block">तक्रार प्रकार:</span>
                          <span className="font-bold text-slate-900">
                            {msg.structuredDraft.category}
                          </span>
                        </div>
                      </div>

                      <div className="p-2 rounded-lg bg-white border border-orange-200">
                        <span className="text-[10px] text-slate-500 block">तक्रार स्थळ / पत्ता:</span>
                        <span className="font-medium text-slate-900 flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-orange-600 shrink-0" />
                          {msg.structuredDraft.location_text}
                        </span>
                      </div>

                      <div className="flex items-center justify-between p-2 rounded-lg bg-white border border-orange-200">
                        <div>
                          <span className="text-[10px] text-slate-500 block">तातडी / Urgency:</span>
                          <span
                            className={`font-bold px-1.5 py-0.5 rounded text-[10px] ${
                              msg.structuredDraft.urgency === 'EMERGENCY'
                                ? 'bg-red-100 text-red-800'
                                : msg.structuredDraft.urgency === 'HIGH'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-blue-100 text-blue-900'
                            }`}
                          >
                            {msg.structuredDraft.urgency}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-500 block">अपेक्षित SLA:</span>
                          <span className="font-bold text-slate-900 flex items-center gap-1 justify-end">
                            <Clock className="w-3 h-3 text-slate-500" />
                            {msg.structuredDraft.sla_days} दिवस ({msg.structuredDraft.sla_hours} तास)
                          </span>
                        </div>
                      </div>

                      {msg.structuredDraft.missing_details?.length > 0 && (
                        <div className="p-2 rounded-lg bg-amber-100/70 border border-amber-300 text-amber-950 text-[10px] flex items-start gap-1.5">
                          <Info className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                          <span>सुचवलेली माहिती: {msg.structuredDraft.missing_details.join(', ')}</span>
                        </div>
                      )}

                      {/* Action buttons */}
                      <div className="pt-2 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDraftId(msg.id);
                            setEditedLocation(msg.structuredDraft?.location_text || '');
                            setEditedDescription(msg.structuredDraft?.description || '');
                            setEditedUrgency(msg.structuredDraft?.urgency || 'MEDIUM');
                          }}
                          className="py-2 px-3 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold text-[11px] transition"
                        >
                          बदला (Edit)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleConfirmRegistration(msg.id, msg.structuredDraft!)}
                          disabled={isSubmittingTicket}
                          className="flex-1 py-2 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] shadow-sm flex items-center justify-center gap-1.5 transition disabled:opacity-50 cursor-pointer"
                        >
                          {isSubmittingTicket ? (
                            'नोंदणी सुरू आहे...'
                          ) : (
                            <>
                              <CheckCircle2 className="w-4 h-4" />
                              <span>तक्रार दाखल करा • Confirm & Register</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Inline Edit Mode */
                    <div className="space-y-2 text-[11px]">
                      <div>
                        <label className="font-bold text-slate-700 block mb-0.5">स्थळ / Location:</label>
                        <input
                          type="text"
                          value={editedLocation}
                          onChange={(e) => setEditedLocation(e.target.value)}
                          className="w-full text-xs p-2 rounded-lg bg-white border border-slate-300 focus:outline-none focus:ring-1 focus:ring-orange-500"
                        />
                      </div>
                      <div>
                        <label className="font-bold text-slate-700 block mb-0.5">वर्णन / Description:</label>
                        <textarea
                          rows={2}
                          value={editedDescription}
                          onChange={(e) => setEditedDescription(e.target.value)}
                          className="w-full text-xs p-2 rounded-lg bg-white border border-slate-300 focus:outline-none focus:ring-1 focus:ring-orange-500"
                        />
                      </div>
                      <div>
                        <label className="font-bold text-slate-700 block mb-0.5">तातडी पातळी / Urgency:</label>
                        <select
                          value={editedUrgency}
                          onChange={(e) => setEditedUrgency(e.target.value)}
                          className="w-full text-xs p-2 rounded-lg bg-white border border-slate-300"
                        >
                          <option value="LOW">Low (कमी)</option>
                          <option value="MEDIUM">Medium (मध्यम)</option>
                          <option value="HIGH">High (उच्च)</option>
                          <option value="EMERGENCY">Emergency (अतितातडीचे)</option>
                        </select>
                      </div>

                      <div className="pt-2 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingDraftId(null)}
                          className="py-1.5 px-3 rounded-lg bg-slate-200 text-slate-700 font-bold text-[11px]"
                        >
                          रद्द करा
                        </button>
                        <button
                          type="button"
                          onClick={() => handleConfirmRegistration(msg.id, {
                            ...msg.structuredDraft!,
                            location_text: editedLocation,
                            description: editedDescription,
                            urgency: editedUrgency as any,
                          })}
                          disabled={isSubmittingTicket}
                          className="flex-1 py-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] shadow-sm flex items-center justify-center gap-1 transition"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>सेव्ह करा व दाखल करा</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Confirmed Official Ticket Success Card */}
              {msg.confirmedTicket && (
                <div className="mt-3 p-3.5 rounded-xl bg-emerald-50 border-2 border-emerald-300 space-y-2.5 text-slate-900 shadow-sm">
                  <div className="flex items-center gap-2 text-emerald-900 font-bold text-xs">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>तक्रार यशस्वीरित्या नोंदवली गेली! (Grievance Registered)</span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-white border border-emerald-200 flex items-center justify-between">
                    <div>
                      <span className="text-[10px] text-slate-500 block">अधिकृत ट्रॅकिंग टोकन:</span>
                      <span className="font-mono font-extrabold text-sm text-emerald-950">
                        {msg.confirmedTicket.complaint_id}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(msg.confirmedTicket!.complaint_id)}
                      className="p-1.5 rounded-lg hover:bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs flex items-center gap-1 transition"
                      title="Copy Token"
                    >
                      {copiedToken === msg.confirmedTicket.complaint_id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedToken === msg.confirmedTicket.complaint_id ? 'कॉपी झाले!' : 'कॉपी'}</span>
                    </button>
                  </div>

                  <div className="text-[11px] text-slate-600 space-y-0.5">
                    <div>🏛️ विभाग: {msg.confirmedTicket.department}</div>
                    <div>⏱️ अपेक्षित निवारण कालावधी: {msg.confirmedTicket.sla_hours} तास</div>
                  </div>

                  <div className="pt-2 border-t border-emerald-200 flex items-center gap-2">
                    <Link
                      href={`/citizen/complaints/${msg.confirmedTicket.complaint_id}`}
                      className="flex-1 text-center py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 shadow-xs transition"
                    >
                      <span>लाइव्ह ट्रॅकिंग पहा</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Link>
                    <Link
                      href={`/citizen/complaints/${msg.confirmedTicket.complaint_id}/trace`}
                      className="py-2 px-3 rounded-xl bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-900 font-bold text-[11px] flex items-center gap-1 transition"
                    >
                      <span>AI ट्रेस</span>
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {/* Quick replies chips */}
            {msg.quickReplies && msg.quickReplies.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2 ml-1 max-w-[85%]">
                {msg.quickReplies.map((qr, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSendMessage(qr)}
                    disabled={isSending}
                    className="text-[10px] px-2.5 py-1 rounded-full bg-white hover:bg-orange-50 text-slate-700 hover:text-orange-700 border border-slate-200 hover:border-orange-300 font-medium transition shadow-2xs cursor-pointer"
                  >
                    {qr}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        {isSending && (
          <div className="flex items-center gap-2 p-3 bg-white rounded-2xl border border-slate-200 text-slate-500 text-xs w-fit shadow-2xs">
            <span className="w-2 h-2 rounded-full bg-orange-600 animate-ping" />
            <span>JanSahayak AI विचार करत आहे व तपशील काढत आहे...</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Suggested Input Chips Bar */}
      <div className="px-3 py-1.5 bg-slate-100 border-t border-slate-200 overflow-x-auto flex items-center gap-1.5 text-[11px] shrink-0 no-scrollbar">
        <span className="text-[10px] font-bold text-slate-500 shrink-0">उदाहरणे:</span>
        {SAMPLE_QUICK_CHIPS.map((chip, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => handleSendMessage(chip.text)}
            disabled={isSending}
            className="shrink-0 px-2 py-1 rounded-md bg-white hover:bg-orange-50 text-slate-700 hover:text-orange-700 border border-slate-200 text-[10px] font-medium transition whitespace-nowrap cursor-pointer shadow-2xs"
          >
            {chip.label}
          </button>
        ))}
      </div>

      {/* Input Box & Mic Controls */}
      <div className="p-3 bg-white border-t border-slate-200 shrink-0 space-y-2">
        {isRecording && (
          <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs animate-pulse">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-red-600 animate-ping" />
              <span className="font-semibold">ध्वनी रेकॉर्ड होत आहे (मराठी/हिंदी/इंग्रजी)... बोला</span>
            </div>
            <button
              onClick={toggleRecording}
              className="text-[10px] font-bold underline text-red-800"
            >
              थांबवा (Stop)
            </button>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSendMessage();
          }}
          className="flex items-center gap-2"
        >
          {/* Mic Button */}
          <button
            type="button"
            onClick={toggleRecording}
            className={`p-2.5 rounded-xl border transition flex items-center justify-center cursor-pointer ${
              isRecording
                ? 'bg-red-600 text-white border-red-700 animate-bounce'
                : 'bg-slate-100 hover:bg-orange-50 text-slate-700 hover:text-orange-600 border-slate-300'
            }`}
            title="बोलून तक्रार सांगा (Voice Dictation - Marathi / Hindi / English)"
          >
            {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          {/* Text Input */}
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={
              language === 'hi'
                ? 'अपनी नागरिक समस्या यहाँ लिखें या माइक दबाएं...'
                : language === 'en'
                ? 'Type or speak your municipal grievance here...'
                : 'आपली नागरी तक्रार येथे टाईप करा किंवा माइक दाबा...'
            }
            className="flex-1 text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 font-medium focus:bg-white focus:ring-2 focus:ring-orange-500 focus:outline-none"
            disabled={isSending}
          />

          {/* Send Button */}
          <button
            type="submit"
            disabled={!inputText.trim() || isSending}
            className="p-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold transition disabled:opacity-40 disabled:cursor-not-allowed shadow-xs cursor-pointer flex items-center justify-center"
            title="Send Message"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>

        <div className="flex items-center justify-between text-[10px] text-slate-400 px-1">
          <span>आवाज + मजकूर (Voice & Text Multimodal)</span>
          <span>नागरी पुष्टीकरण (Citizen Confirmation Gate)</span>
        </div>
      </div>
    </div>
  );
}
