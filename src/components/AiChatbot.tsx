'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { useMeta } from '@/context/MetaContext';
import { useI18n } from '@/lib/i18n';
import { uploadEvidence, type Lang } from '@/lib/ui-api';
import SmartEvidenceUpload, {
  SeverityPill,
  type ClientImageVerification,
  type SmartSeverityAnalysis,
} from '@/components/SmartEvidenceUpload';
import {
  broadcastChatHistorySync,
  clearAccountChatHistory,
  getChatHistoryStorageKey,
  isChatSessionExpired,
  loadAccountChatHistory,
  normalizeChatAccountEmail,
  saveAccountChatHistory,
  subscribeChatHistorySync,
} from '@/lib/chat-history';
import {
  createSubmissionKey,
  enqueuePendingSubmission,
  flushDuePendingSubmissions,
  isLikelyNetworkError,
} from '@/lib/offline-submissions';
import {
  Send,
  Mic,
  MicOff,
  Loader2,
  Bot,
  User,
  Shield,
  MapPin,
  Clock,
  CheckCircle2,
  Copy,
  ExternalLink,
  Volume2,
  VolumeX,
  X,
  Info,
  Check,
  Camera,
  ImagePlus,
  Trash2,
  Globe,
} from 'lucide-react';

interface AiProviderTelemetry {
  provider_mode: 'GEMINI_LIVE' | 'MOCK_FALLBACK';
  is_mock: boolean;
  model_used: string;
  ai_failed?: boolean;
  model_invalid?: boolean;
  fallback_reason?: string;
}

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
  allow_submit?: boolean;
  missing_details: string[];
  raw_text: string;
  language: string;
  title?: string;
  ward_id?: string;
  address?: string;
  landmark?: string;
  photo_url?: string;
  is_public?: boolean;
  provider_mode?: 'GEMINI_LIVE' | 'MOCK_FALLBACK';
  is_mock?: boolean;
  model_used?: string;
  ai_failed?: boolean;
  model_invalid?: boolean;
  fallback_reason?: string;
  smart_severity?: SmartSeverityAnalysis;
  evidence_required?: boolean;
}

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  aiMeta?: AiProviderTelemetry;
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

interface ChatLocaleCopy {
  langBadge: string;
  subtitle: string;
  muteTitle: string;
  unmuteTitle: string;
  closeTitle: string;
  welcomeContent: string;
  welcomeQuickReplies: string[];
  senderUser: string;
  senderAi: string;
  tokenPrefix: string;
  departmentLabel: string;
  locationLabel: string;
  liveTrackBtn: string;
  confirmationTitle: string;
  pendingApproval: string;
  responsibleDept: string;
  categoryLabel: string;
  locationAddressLabel: string;
  urgencyLabel: string;
  expectedSlaLabel: string;
  daysUnit: string;
  hoursUnit: string;
  suggestedInfoLabel: string;
  editBtn: string;
  confirmBtn: string;
  submittingBtn: string;
  editLocationLabel: string;
  editDepartmentLabel: string;
  editCategoryLabel: string;
  editDescriptionLabel: string;
  editUrgencyLabel: string;
  urgencyOptions: Record<'LOW' | 'MEDIUM' | 'HIGH' | 'EMERGENCY', string>;
  cancelBtn: string;
  saveAndSubmitBtn: string;
  registeredTitle: string;
  officialTokenLabel: string;
  copiedLabel: string;
  copyLabel: string;
  deptRowPrefix: string;
  slaRowPrefix: string;
  liveTrackingBtn: string;
  aiTraceBtn: string;
  thinkingText: string;
  examplesLabel: string;
  chips: Array<{ label: string; text: string }>;
  recordingText: string;
  stopBtn: string;
  micTitle: string;
  placeholder: string;
  sendTitle: string;
  footerLeft: string;
  footerRight: string;
  sendErrorText: string;
  submitErrorPrefix: string;
  voiceUnsupportedText: string;
  voiceErrorText: string;
  defaultAffectedPopulation: string;
  liveProviderLabel: string;
  mockProviderLabel: string;
  humanReviewWarningLabel: string;
}

const CHAT_COPY: Record<Lang, ChatLocaleCopy> = {
  en: {
    langBadge: 'EN',
    subtitle: 'Official Civic Grievance Assistant',
    muteTitle: 'Mute AI voice',
    unmuteTitle: 'Enable AI voice speech',
    closeTitle: 'Close Assistant',
    welcomeContent:
      'Hello! I am **JanSahayak AI Mitra**. 🏛️\n\nDescribe any municipal issue in your ward (garbage, water supply, potholes, streetlights, drainage, or vigilance) by typing or speaking.\n\nI will structure an official draft for your confirmation or check live status for an existing token.',
    welcomeQuickReplies: [
      'What does this portal do?',
      'What do Agent 2 & 3 do?',
      'Garbage not collected',
      'Water pipeline leakage',
      'Check complaint status',
    ],
    senderUser: 'Citizen (You)',
    senderAi: 'JanSahayak AI',
    tokenPrefix: 'Token',
    departmentLabel: 'Department',
    locationLabel: 'Location',
    liveTrackBtn: 'Track Live Status',
    confirmationTitle: 'Citizen Confirmation Card',
    pendingApproval: 'Pending Confirmation',
    responsibleDept: 'Responsible Department',
    categoryLabel: 'Category',
    locationAddressLabel: 'Location / Address',
    urgencyLabel: 'Urgency',
    expectedSlaLabel: 'Expected SLA',
    daysUnit: 'days',
    hoursUnit: 'hrs',
    suggestedInfoLabel: 'Recommended details',
    editBtn: 'Edit',
    confirmBtn: 'Confirm & Submit',
    submittingBtn: 'Submitting...',
    editLocationLabel: 'Location / Landmark',
    editDepartmentLabel: 'Responsible Department',
    editCategoryLabel: 'Category',
    editDescriptionLabel: 'Description',
    editUrgencyLabel: 'Urgency Level',
    urgencyOptions: {
      LOW: 'Low',
      MEDIUM: 'Medium',
      HIGH: 'High',
      EMERGENCY: 'Emergency',
    },
    cancelBtn: 'Cancel',
    saveAndSubmitBtn: 'Save & Submit',
    registeredTitle: 'Grievance Registered Successfully',
    officialTokenLabel: 'Official Tracking Token',
    copiedLabel: 'Copied',
    copyLabel: 'Copy',
    deptRowPrefix: 'Department',
    slaRowPrefix: 'Expected SLA',
    liveTrackingBtn: 'View Live Tracking',
    aiTraceBtn: 'AI Trace',
    thinkingText: 'JanSahayak AI is analyzing your message...',
    examplesLabel: 'Quick Prompts:',
    chips: [
      { label: '🏛️ Portal Overview', text: 'What is JanSahayak AI portal and how does it work?' },
      { label: '🤖 Policy & RAG Agents', text: 'What do Agent 2 and Agent 3 do?' },
      { label: '⏱️ Charter SLAs', text: 'What are the resolution SLA deadlines?' },
      {
        label: '🗑️ Missed Garbage',
        text: 'Garbage has not been collected in our lane for 3 days near Shivaji Nagar, Ward 1.',
      },
      {
        label: '💧 Water Leakage',
        text: 'Main drinking water pipeline is leaking heavily opposite Central Bus Stand, Ward 4.',
      },
      { label: '🛡️ Vigilance / Bribery', text: 'How do I report bribery or sensitive corruption confidentially?' },
      { label: '🔍 Track Status', text: 'Check my complaint status' },
    ],
    recordingText: 'Listening (Marathi / Hindi / English)... Speak now',
    stopBtn: 'Stop',
    micTitle: 'Voice input (English / Marathi / Hindi)',
    placeholder: 'Describe your municipal grievance or paste token (MH-MC-...)...',
    sendTitle: 'Send message',
    footerLeft: 'Voice & Text Assistant',
    footerRight: 'Citizen Confirmation Gate',
    sendErrorText: 'Sorry, a technical error prevented sending your message. Please try again.',
    submitErrorPrefix: 'Submission error',
    voiceUnsupportedText: 'Speech recognition is not supported in this browser. Please type your grievance directly.',
    voiceErrorText: 'Speech recognition failed or microphone permission was denied. Please check your microphone or type your message.',
    defaultAffectedPopulation: 'Ward residents',
    liveProviderLabel: 'Live Gemini',
    mockProviderLabel: 'MockAiProvider',
    humanReviewWarningLabel: 'AI fallback active — flagged for human review',
  },
  mr: {
    langBadge: 'मराठी',
    subtitle: 'अधिकृत नागरी तक्रार सहाय्यक',
    muteTitle: 'AI आवाज बंद करा',
    unmuteTitle: 'AI आवाज सुरू करा',
    closeTitle: 'सहाय्यक बंद करा',
    welcomeContent:
      'नमस्कार! मी **जनसहाय्यक AI मित्र** आहे. 🏛️\n\nआपल्या वॉर्ड किंवा परिसरातील कोणतीही नागरी समस्या (कचरा, पाणीपुरवठा, खड्डे, पथदिवे, गटार किंवा गोपनीय तक्रार) बोलून किंवा लिहून सांगा.\n\nमी त्वरित आपले अधिकृत तक्रार निवेदन तयार करीन किंवा जुन्या टोकनची स्थिती दाखवीन.',
    welcomeQuickReplies: [
      'ही वेबसाईट काय आहे?',
      'Agent 2 व 3 काय काम करतात?',
      'आमच्या गल्लीत कचरा साचला आहे',
      'पाण्याची पाईपलाईन फुटली आहे',
      'माझी तक्रार स्थिती तपासा',
    ],
    senderUser: 'नागरिक (तुम्ही)',
    senderAi: 'जनसहाय्यक AI',
    tokenPrefix: 'टोकन',
    departmentLabel: 'विभाग',
    locationLabel: 'ठिकाण',
    liveTrackBtn: 'लाइव्ह ट्रॅक करा',
    confirmationTitle: 'नागरिक सत्यापन कार्ड',
    pendingApproval: 'पुष्टी प्रलंबित',
    responsibleDept: 'जबाबदार विभाग',
    categoryLabel: 'तक्रार प्रकार',
    locationAddressLabel: 'तक्रार स्थळ / पत्ता',
    urgencyLabel: 'तातडी',
    expectedSlaLabel: 'अपेक्षित SLA',
    daysUnit: 'दिवस',
    hoursUnit: 'तास',
    suggestedInfoLabel: 'सुचवलेली माहिती',
    editBtn: 'बदला',
    confirmBtn: 'तक्रार दाखल करा',
    submittingBtn: 'नोंदणी सुरू आहे...',
    editLocationLabel: 'स्थळ / खूण',
    editDepartmentLabel: 'जबाबदार विभाग',
    editCategoryLabel: 'तक्रार प्रकार',
    editDescriptionLabel: 'वर्णन',
    editUrgencyLabel: 'तातडीची पातळी',
    urgencyOptions: {
      LOW: 'कमी (Low)',
      MEDIUM: 'मध्यम (Medium)',
      HIGH: 'उच्च (High)',
      EMERGENCY: 'अतितातडीचे (Emergency)',
    },
    cancelBtn: 'रद्द करा',
    saveAndSubmitBtn: 'सेव्ह करा व दाखल करा',
    registeredTitle: 'तक्रार यशस्वीरित्या नोंदवली गेली!',
    officialTokenLabel: 'अधिकृत ट्रॅकिंग टोकन',
    copiedLabel: 'कॉपी झाले',
    copyLabel: 'कॉपी',
    deptRowPrefix: 'विभाग',
    slaRowPrefix: 'अपेक्षित निवारण कालावधी',
    liveTrackingBtn: 'लाइव्ह ट्रॅकिंग पहा',
    aiTraceBtn: 'AI ट्रेस',
    thinkingText: 'जनसहाय्यक AI आपल्या संदेशाचे विश्लेषण करत आहे...',
    examplesLabel: 'उदाहरणे:',
    chips: [
      { label: '🏛️ पोर्टल माहिती', text: 'जनसहाय्यक AI ही वेबसाईट काय आहे आणि कशी काम करते?' },
      { label: '🤖 Agent 2 व 3 माहिती', text: 'Agent 2 आणि Agent 3 काय काम करतात ते सांगा.' },
      { label: '⏱️ निवारण कालमर्यादा', text: 'तक्रार निवारण प्रक्रिया आणि निवारण कालमर्यादा (SLA) काय आहे?' },
      {
        label: '🗑️ कचरा उचलला नाही',
        text: 'आमच्या गल्लीमध्ये ३ दिवसांपासून कचरा साचला आहे, घंटागाडी आलेली नाही. प्रभाग १, शिवाजी नगर.',
      },
      {
        label: '💧 पाण्याची गळती',
        text: 'मुख्य रस्त्यावर पिण्याच्या पाण्याची पाइपलाइन फुटली असून हजारो लिटर पाणी वाया जात आहे. बस स्थानकासमोर, प्रभाग ४.',
      },
      { label: '🛡️ लाचखोरी तक्रार', text: 'लाचखोरी किंवा भ्रष्टाचाराची गोपनीय तक्रार कशी नोंदवायची?' },
      { label: '🔍 स्थिती तपासा', text: 'माझी तक्रार स्थिती तपासा' },
    ],
    recordingText: 'ऐकत आहे (मराठी / हिंदी / इंग्रजी)... आता बोला',
    stopBtn: 'थांबवा',
    micTitle: 'बोलून तक्रार सांगा (Voice Input)',
    placeholder: 'आपली नागरी समस्या येथे लिहा किंवा टोकन टाका (MH-MC-...)...',
    sendTitle: 'संदेश पाठवा',
    footerLeft: 'आवाज + मजकूर सहाय्यक',
    footerRight: 'नागरिक पुष्टीकरण द्वार',
    sendErrorText: 'माफ करा, तांत्रिक अडचणीमुळे संदेश पाठवता आला नाही. कृपया पुन्हा प्रयत्न करा.',
    submitErrorPrefix: 'नोंदणी त्रुटी',
    voiceUnsupportedText: 'या ब्राउझरमध्ये व्हॉइस ओळख (Speech Recognition) उपलब्ध नाही. कृपया आपली तक्रार येथे टाइप करा.',
    voiceErrorText: 'व्हॉइस ओळख अयशस्वी झाली किंवा मायक्रोफोनची परवानगी नाही. कृपया मायक्रोफोन तपासा किंवा टाइप करा.',
    defaultAffectedPopulation: 'प्रभागातील नागरिक',
    liveProviderLabel: 'लाइव्ह Gemini',
    mockProviderLabel: 'MockAiProvider',
    humanReviewWarningLabel: 'AI फॉलबॅक सक्रिय — मानवी पुनरावलोकनासाठी राखीव',
  },
  hi: {
    langBadge: 'हिंदी',
    subtitle: 'आधिकारिक नागरिक शिकायत सहायक',
    muteTitle: 'AI आवाज़ बंद करें',
    unmuteTitle: 'AI आवाज़ चालू करें',
    closeTitle: 'सहायक बंद करें',
    welcomeContent:
      'नमस्ते! मैं **जनसहायक AI मित्र** हूँ। 🏛️\n\nआप अपने वार्ड या क्षेत्र की कोई भी नगर पालिका समस्या (कचरा, पानी, सड़क के गड्ढे, स्ट्रीटलाइट, नाली या गोपनीय शिकायत) बोलकर या लिखकर बता सकते हैं।\n\nमैं तुरंत आपका आधिकारिक शिकायत ड्राफ्ट तैयार करूँगा या पुराने टोकन की स्थिति दिखाऊँगा।',
    welcomeQuickReplies: [
      'यह पोर्टल क्या करता है?',
      'Agent 2 और 3 क्या करते हैं?',
      'हमारे मोहल्ले में कचरा नहीं उठा',
      'पानी की पाइपलाइन फूट गई है',
      'मेरी शिकायत का स्टेटस देखें',
    ],
    senderUser: 'नागरिक (आप)',
    senderAi: 'जनसहायक AI',
    tokenPrefix: 'टोकन',
    departmentLabel: 'विभाग',
    locationLabel: 'स्थान',
    liveTrackBtn: 'लाइव ट्रैक करें',
    confirmationTitle: 'नागरिक सत्यापन कार्ड',
    pendingApproval: 'पुष्टि लंबित',
    responsibleDept: 'जिम्मेदार विभाग',
    categoryLabel: 'शिकायत श्रेणी',
    locationAddressLabel: 'स्थान / पता',
    urgencyLabel: 'प्राथमिकता',
    expectedSlaLabel: 'अपेक्षित SLA',
    daysUnit: 'दिन',
    hoursUnit: 'घंटे',
    suggestedInfoLabel: 'सुझावित जानकारी',
    editBtn: 'बदलें',
    confirmBtn: 'शिकायत दर्ज करें',
    submittingBtn: 'पंजीकरण हो रहा है...',
    editLocationLabel: 'स्थान / पहचान',
    editDepartmentLabel: 'जिम्मेदार विभाग',
    editCategoryLabel: 'शिकायत श्रेणी',
    editDescriptionLabel: 'विवरण',
    editUrgencyLabel: 'प्राथमिकता स्तर',
    urgencyOptions: {
      LOW: 'कम (Low)',
      MEDIUM: 'मध्यम (Medium)',
      HIGH: 'उच्च (High)',
      EMERGENCY: 'आपातकालीन (Emergency)',
    },
    cancelBtn: 'रद्द करें',
    saveAndSubmitBtn: 'सहेजें व दर्ज करें',
    registeredTitle: 'शिकायत सफलतापूर्वक दर्ज हो गई!',
    officialTokenLabel: 'आधिकारिक ट्रैकिंग टोकन',
    copiedLabel: 'कॉपी हो गया',
    copyLabel: 'कॉपी',
    deptRowPrefix: 'विभाग',
    slaRowPrefix: 'अपेक्षित निवारण समय',
    liveTrackingBtn: 'लाइव ट्रैकिंग देखें',
    aiTraceBtn: 'AI ट्रेस',
    thinkingText: 'जनसहायक AI आपके संदेश का विश्लेषण कर रहा है...',
    examplesLabel: 'उदाहरण:',
    chips: [
      { label: '🏛️ पोर्टल जानकारी', text: 'जनसहायक AI वेबसाइट क्या है और यह कैसे काम करती है?' },
      { label: '🤖 Agent 2 और 3 जानकारी', text: 'Agent 2 और Agent 3 क्या काम करते हैं?' },
      { label: '⏱️ निवारण समय सीमा', text: 'शिकायत निवारण प्रक्रिया और SLA समय सीमा क्या है?' },
      {
        label: '🗑️ कचरा नहीं उठा',
        text: 'हमारे मोहल्ले में 3 दिनों से कचरा गाड़ी नहीं आई है, गली में कचरा जमा है। वार्ड 1, शिवाजी नगर।',
      },
      {
        label: '💧 पानी का रिसाव',
        text: 'मुख्य सड़क पर पीने के पानी की पाइपलाइन फूट गई है और पानी बह रहा है। बस स्टैंड के सामने, वार्ड 4।',
      },
      { label: '🛡️ रिश्वत / गोपनीय शिकायत', text: 'रिश्वत या भ्रष्टाचार की गोपनीय शिकायत कैसे दर्ज करें?' },
      { label: '🔍 स्टेटस जांचें', text: 'मेरी शिकायत का स्टेटस जांचें' },
    ],
    recordingText: 'सुन रहा हूँ (हिंदी / मराठी / अंग्रेज़ी)... बोलिए',
    stopBtn: 'रोकें',
    micTitle: 'बोलकर शिकायत दर्ज करें (Voice Input)',
    placeholder: 'अपनी नागरिक समस्या यहाँ लिखें या टोकन डालें (MH-MC-...)...',
    sendTitle: 'संदेश भेजें',
    footerLeft: 'आवाज़ + टेक्स्ट सहायक',
    footerRight: 'नागरिक पुष्टिकरण गेट',
    sendErrorText: 'क्षमा करें, तकनीकी समस्या के कारण संदेश नहीं भेजा जा सका। कृपया पुनः प्रयास करें।',
    submitErrorPrefix: 'पंजीकरण त्रुटि',
    voiceUnsupportedText: 'इस ब्राउज़र में वॉइस पहचान (Speech Recognition) समर्थित नहीं है। कृपया अपनी शिकायत टाइप करें।',
    voiceErrorText: 'आवाज़ पहचान विफल रही या माइक्रोफ़ोन अनुमति अस्वीकृत हुई। कृपया माइक अनुमति जांचें या टाइप करें।',
    defaultAffectedPopulation: 'क्षेत्र के निवासी',
    liveProviderLabel: 'लाइव Gemini',
    mockProviderLabel: 'MockAiProvider',
    humanReviewWarningLabel: 'AI फ़ॉलबैक सक्रिय — मानव समीक्षा के लिए चिह्नित',
  },
};

function isDraftSubmittable(draft?: StructuredDraft): boolean {
  if (!draft) return false;
  if (draft.allow_submit === false) return false;
  return !/(?:non[- ]?civic|out[- ]?of[- ]?scope|not a civic|irrelevant|invalid request)/i.test(
    `${draft.category || ''} ${draft.subcategory || ''}`
  );
}

function isDraftReadyForSubmit(locationText?: string, description?: string): boolean {
  const loc = (locationText || '').trim();
  const desc = (description || '').trim();
  if (desc.length < 8 || loc.length < 3) return false;
  if (/(?:not specified|unspecified|नमूद नाही)/i.test(loc)) return false;
  return true;
}

function deriveTitleFromDraft(description?: string, category?: string): string {
  const clean = (description || '').replace(/\s+/g, ' ').trim();
  if (clean.length >= 6) {
    return clean.length > 90 ? `${clean.slice(0, 87)}...` : clean;
  }
  return `${category || 'Civic'} Grievance`;
}

function parseDraftLocation(
  locationText: string,
  wards: Array<{ id: string; code: string; name_en: string; name_mr: string; name_hi: string }>
): { wardId: string; address: string; landmark: string } {
  const loc = (locationText || '').trim();
  const wardNumMatch = loc.match(
    /(?:ward|prabhag|प्रभाग|प्र\.?\s*क्र\.?|वार्ड|वॉर्ड)\s*(?:number|num|no\.?|क्र\.?|नं\.?|क्रमांक)?\s*(?:is|=|:|-|#)?\s*([0-9०-९]{1,3})/i
  );
  let matchedWardId = '';
  if (wardNumMatch?.[1]) {
    const numStr = wardNumMatch[1].replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));
    const found = wards.find((w) => {
      const codeDigits = (w.code || '').replace(/\D+/g, '');
      const nameDigits = (w.name_en || '').replace(/\D+/g, '');
      return codeDigits === numStr || nameDigits === numStr;
    });
    if (found) matchedWardId = found.id;
  }
  if (!matchedWardId && wards.length > 0) {
    matchedWardId = wards[0].id;
  }
  const addressOnly = loc
    .replace(
      /(?:ward|prabhag|प्रभाग|प्र\.?\s*क्र\.?|वार्ड|वॉर्ड)\s*(?:number|num|no\.?|क्र\.?|नं\.?|क्रमांक)?\s*(?:is|=|:|-|#)?\s*[0-9०-९]{1,3}/gi,
      ''
    )
    .replace(/^[\s,.\-:/]+|[\s,.\-:/]+$/g, '')
    .trim();
  return {
    wardId: matchedWardId,
    address: addressOnly || loc,
    landmark: '',
  };
}

export default function AiChatbot({
  isInline = false,
  onClose,
  onHeaderPointerDown,
  onHeaderDoubleClick,
}: {
  isInline?: boolean;
  onClose?: () => void;
  onHeaderPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onHeaderDoubleClick?: () => void;
}) {
  const { user, loading: authLoading } = useAuth();
  const meta = useMeta();
  const { lang, t } = useI18n();
  const copy = CHAT_COPY[lang] || CHAT_COPY.en;
  const accountEmail = normalizeChatAccountEmail(user?.email);
  const accountKey = getChatHistoryStorageKey(user?.id, accountEmail);

  const [messages, setMessages] = useState<Message[]>(() => [
    {
      id: 'welcome-msg',
      role: 'assistant',
      content: (CHAT_COPY[lang] || CHAT_COPY.en).welcomeContent,
      timestamp: '',
      quickReplies: (CHAT_COPY[lang] || CHAT_COPY.en).welcomeQuickReplies,
    },
  ]);

  const loadedAccountKeyRef = useRef<string | null>(null);
  const sessionCreatedAtRef = useRef<number | null>(null);
  const sessionUpdatedAtRef = useRef<number | null>(null);
  const applyingRemoteRef = useRef(false);
  const serverSyncAvailableRef = useRef<boolean | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const instanceIdRef = useRef<string>(`chat-${Math.random().toString(36).slice(2, 10)}`);
  const draftSubmissionKeysRef = useRef<Record<string, string>>({});
  const resumedDraftParamRef = useRef<string | null>(null);
  const [serverSynced, setServerSynced] = useState(false);

  const [inputText, setInputText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [micLang, setMicLang] = useState<'auto' | 'mr' | 'hi' | 'en'>('auto');
  const [lastVoiceProvider, setLastVoiceProvider] = useState<string>('');
  const [voiceError, setVoiceError] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [ttsEnabled, setTtsEnabled] = useState(false);

  // Edit draft states
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [editedDepartmentId, setEditedDepartmentId] = useState('');
  const [editedDepartmentName, setEditedDepartmentName] = useState('');
  const [editedCategory, setEditedCategory] = useState('');
  const [editedSubcategory, setEditedSubcategory] = useState('');
  const [editedTitle, setEditedTitle] = useState('');
  const [editedWardId, setEditedWardId] = useState('');
  const [editedAddress, setEditedAddress] = useState('');
  const [editedLandmark, setEditedLandmark] = useState('');
  const [editedLocation, setEditedLocation] = useState('');
  const [editedDescription, setEditedDescription] = useState('');
  const [editedUrgency, setEditedUrgency] = useState<string>('MEDIUM');
  const [editedPhoto, setEditedPhoto] = useState('');
  const [editedIsPublic, setEditedIsPublic] = useState(true);
  const [draftPhotos, setDraftPhotos] = useState<Record<string, string>>({});
  const [draftVerifications, setDraftVerifications] = useState<Record<string, ClientImageVerification | null>>({});
  const [draftManualBypass, setDraftManualBypass] = useState<Record<string, boolean>>({});
  const [draftManualBypassReason, setDraftManualBypassReason] = useState<Record<string, string>>({});
  const [draftSeverityOverrides, setDraftSeverityOverrides] = useState<Record<string, SmartSeverityAnalysis>>({});
  const [draftPublicMap, setDraftPublicMap] = useState<Record<string, boolean>>({});
  const [uploadingDraftId, setUploadingDraftId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [deptOptions, setDeptOptions] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [categoryOptions, setCategoryOptions] = useState<
    Array<{
      category_id: string;
      category: string;
      subcategory: string;
      responsible_department_id: string;
      responsible_department: string;
      sla_days: number;
    }>
  >([]);
  const [isSubmittingTicket, setIsSubmittingTicket] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/api/departments').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/categories').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([deptData, catData]) => {
      if (!active) return;
      if (Array.isArray(deptData?.departments)) {
        setDeptOptions(
          deptData.departments.map((d: any) => ({
            id: String(d.id),
            code: String(d.code || ''),
            name: String(d.name || ''),
          }))
        );
      }
      if (Array.isArray(catData?.categories)) {
        setCategoryOptions(catData.categories);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const resolveMunicipalDeptForMaster = (masterDeptId?: string, categoryId?: string) => {
    const codeMap: Record<string, string> = {
      D001: 'PWD', D002: 'WTR', D003: 'SWM', D004: 'SAN', D005: 'ELE',
      D006: 'GENERAL', D007: 'GENERAL', D008: 'PWD', D009: 'GENERAL', D010: 'GENERAL',
      D011: 'GENERAL', D012: 'PWD', D013: 'GENERAL', D014: 'SWM', D015: 'GENERAL',
      D016: 'GENERAL', D017: 'GENERAL', D018: 'GENERAL', D019: 'PWD', D020: 'GENERAL',
    };
    const catOverride: Record<string, string> = { C006: 'SWM', C007: 'SWM', C008: 'SAN' };
    const code = (categoryId && catOverride[categoryId]) || (masterDeptId && codeMap[masterDeptId]) || '';
    return deptOptions.find((d) => d.code.toUpperCase() === code) || null;
  };

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const cloudVoiceAvailableRef = useRef<boolean | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioContextRef = useRef<AudioContext | null>(null);
  const peakRmsRef = useRef<number>(0);
  const volumePollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finalSpeechChunksRef = useRef<string>('');
  const userStoppedVoiceRef = useRef(true);
  const voiceBaseTextRef = useRef('');
  const latestInputTextRef = useRef('');
  const voiceRestartTimestampsRef = useRef<number[]>([]);
  const micLangRef = useRef<'auto' | 'mr' | 'hi' | 'en'>('auto');

  useEffect(() => {
    micLangRef.current = micLang;
  }, [micLang]);

  const mergeTranscriptText = (base: string, chunk: string) => {
    const cleanBase = base.trimEnd();
    const cleanChunk = chunk.replace(/\s+/g, ' ').trim();
    if (!cleanChunk) return cleanBase;
    if (!cleanBase) return cleanChunk;
    return `${cleanBase} ${cleanChunk}`;
  };

  const clearRecordingTimer = () => {
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    setRecordingSeconds(0);
  };

  const releaseMediaStream = () => {
    if (volumePollRef.current) {
      clearInterval(volumePollRef.current);
      volumePollRef.current = null;
    }
    if (audioContextRef.current) {
      try {
        void audioContextRef.current.close();
      } catch {}
      audioContextRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      mediaStreamRef.current = null;
    }
  };

  useEffect(() => {
    latestInputTextRef.current = inputText;
    const el = textareaRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
    }
  }, [inputText]);

  const stopVoiceRecognition = () => {
    userStoppedVoiceRef.current = true;
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
      return;
    }
    clearRecordingTimer();
    releaseMediaStream();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
    setIsRecording(false);
  };

  useEffect(() => {
    return () => {
      userStoppedVoiceRef.current = true;
      if (restartTimerRef.current) {
        clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
      clearRecordingTimer();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.onstop = null;
          mediaRecorderRef.current.stop();
        } catch {}
      }
      releaseMediaStream();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {}
        recognitionRef.current = null;
      }
    };
  }, []);

  // Helper to construct localized welcome message
  const makeWelcomeMessage = (targetLang: Lang): Message => {
    const activeCopy = CHAT_COPY[targetLang] || CHAT_COPY.en;
    return {
      id: 'welcome-msg',
      role: 'assistant',
      content: activeCopy.welcomeContent,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      quickReplies: activeCopy.welcomeQuickReplies,
    };
  };

  // Restore per-account-email 48h chat history locally, then pull canonical server history
  useEffect(() => {
    if (authLoading || typeof window === 'undefined') return;
    if (loadedAccountKeyRef.current === accountKey) return;

    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }

    const welcomeMsg = makeWelcomeMessage(lang);
    const restored = loadAccountChatHistory(
      window.localStorage,
      user?.id,
      welcomeMsg,
      Date.now(),
      accountEmail
    );
    applyingRemoteRef.current = true;
    sessionCreatedAtRef.current = restored.createdAt;
    sessionUpdatedAtRef.current = restored.updatedAt;
    loadedAccountKeyRef.current = accountKey;
    serverSyncAvailableRef.current = null;
    setServerSynced(false);
    setEditingDraftId(null);
    setVoiceError('');
    setInputText('');
    setMessages(restored.messages);

    if (!accountEmail) return;

    let cancelled = false;
    fetch('/api/ai/chat/history', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data || loadedAccountKeyRef.current !== accountKey) return;
        if (data.synced === false && data.reason === 'TABLE_NOT_MIGRATED') {
          serverSyncAvailableRef.current = false;
          setServerSynced(false);
          return;
        }
        if (data.synced !== true) return;
        serverSyncAvailableRef.current = true;
        setServerSynced(true);

        const serverMsgs: Message[] = Array.isArray(data.messages)
          ? data.messages.filter((m: any) => m && typeof m.id === 'string' && m.id !== 'welcome-msg')
          : [];
        const serverUpdatedAt = typeof data.updatedAt === 'number' ? data.updatedAt : 0;
        const localUpdatedAt = sessionUpdatedAtRef.current || 0;
        const localHasMsgs = restored.messages.some((m) => m.id !== 'welcome-msg');

        if (serverMsgs.length > 0 && serverUpdatedAt >= localUpdatedAt) {
          const merged = [makeWelcomeMessage(lang), ...serverMsgs];
          applyingRemoteRef.current = true;
          sessionCreatedAtRef.current =
            typeof data.createdAt === 'number' ? data.createdAt : sessionCreatedAtRef.current;
          sessionUpdatedAtRef.current = serverUpdatedAt;
          saveAccountChatHistory(
            window.localStorage,
            user?.id,
            merged,
            sessionCreatedAtRef.current,
            Date.now(),
            accountEmail,
            serverUpdatedAt
          );
          setMessages(merged);
        } else if (localHasMsgs && serverMsgs.length === 0) {
          // Promote existing local email history to Neon once
          fetch('/api/ai/chat/history', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              messages: restored.messages.filter((m) => m.id !== 'welcome-msg'),
              createdAt: sessionCreatedAtRef.current,
              updatedAt: sessionUpdatedAtRef.current || Date.now(),
            }),
          })
            .then((res) => (res.ok ? res.json() : null))
            .then((saved) => {
              if (!cancelled && saved?.synced && typeof saved.updatedAt === 'number') {
                sessionUpdatedAtRef.current = saved.updatedAt;
              }
            })
            .catch(() => {});
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [authLoading, accountKey, accountEmail, user?.id, lang]);

  // Extension 05: Auto-save unfinished chatbot drafts to PostgreSQL (unique session_key per draft)
  useEffect(() => {
    if (authLoading || !user?.id || typeof window === 'undefined') return;
    const latestDraftMsg = [...messages]
      .reverse()
      .find((m) => m.structuredDraft && !m.confirmedTicket && isDraftSubmittable(m.structuredDraft));
    if (!latestDraftMsg?.structuredDraft) return;
    const d = latestDraftMsg.structuredDraft;
    const saveTimer = window.setTimeout(() => {
      if (!navigator.onLine) return;
      const sessionKey = `chat-draft-${user.id}-${latestDraftMsg.id}`;
      const chatContext = messages.slice(-8).map((m) => ({
        id: m.id,
        role: m.role,
        content: String(m.content || '').slice(0, 600),
        timestamp: m.timestamp || '',
      }));
      const photoRef = d.photo_url || draftPhotos[latestDraftMsg.id];
      void fetch('/api/ext05/drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionKey,
          source: 'CHATBOT',
          description: d.description || d.title || '',
          category: d.category || null,
          departmentId: d.department_id || null,
          departmentName: d.department_name || null,
          location: d.location_text || null,
          landmark: d.subcategory || null,
          additionalInfo: {
            urgency: d.urgency,
            sla_hours: d.sla_hours,
            sla_days: d.sla_days,
            title: d.title,
            raw_text: d.raw_text,
            sensitive: d.sensitive,
            identity_hidden: d.identity_hidden,
          },
          attachmentRefs: photoRef ? [photoRef] : [],
          chatContext: { messages: chatContext, draft: d },
        }),
      }).catch(() => {});
    }, 1500);
    return () => window.clearTimeout(saveTimer);
  }, [authLoading, user?.id, messages, draftPhotos]);

  // Extension 05: Resume saved chatbot draft from ?draft=<id> + auto-flush pending queue on reconnect
  useEffect(() => {
    if (authLoading || !user?.id || typeof window === 'undefined') return;
    const onOnline = () => {
      void flushDuePendingSubmissions(user.id);
    };
    window.addEventListener('online', onOnline);

    const params = new URLSearchParams(window.location.search);
    const resumeId = params.get('draft');
    if (resumeId && resumedDraftParamRef.current !== resumeId) {
      resumedDraftParamRef.current = resumeId;
      fetch(`/api/ext05/drafts/${encodeURIComponent(resumeId)}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const d = data?.draft;
          if (!d) return;
          let ctx: any = null;
          try {
            if (d.chat_context_json) ctx = JSON.parse(d.chat_context_json);
          } catch {}
          const restoredDraft: StructuredDraft = ctx?.draft || {
            category: d.category || 'other',
            subcategory: d.landmark || '',
            description: d.description || '',
            location_text: d.location || '',
            urgency: 'MEDIUM',
            department_id: d.department_id || '',
            department_name: d.department_name || 'General Municipal Administration',
            sla_hours: 48,
            sla_days: 2,
            missing_details: [],
            raw_text: d.description || '',
            allow_submit: true,
          };
          const draftMsgId = d.session_key?.startsWith(`chat-draft-${user.id}-`)
            ? d.session_key.replace(`chat-draft-${user.id}-`, '')
            : `resumed-${d.id}`;
          const prevMsgs: Message[] = Array.isArray(ctx?.messages)
            ? ctx.messages
                .filter((m: any) => m && m.id && m.id !== 'welcome-msg' && m.content)
                .map((m: any) => ({
                  id: String(m.id),
                  role: m.role === 'user' ? 'user' : 'assistant',
                  content: String(m.content),
                  timestamp: String(m.timestamp || ''),
                }))
            : [];
          const restoredCardMsg: Message = {
            id: draftMsgId,
            role: 'assistant',
            content: `Resumed saved draft **${d.draft_code}**. Review or edit below and confirm to submit.`,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            structuredDraft: restoredDraft,
          };
          applyingRemoteRef.current = true;
          setMessages([makeWelcomeMessage(lang), ...prevMsgs.slice(-6), restoredCardMsg]);
        })
        .catch(() => {});
    }

    return () => window.removeEventListener('online', onOnline);
  }, [authLoading, user?.id, lang]);

  // Persist account chat history locally, broadcast across open tabs/widgets (0ms),
  // and sync to Neon PostgreSQL for cross-device real-time updates by account email.
  useEffect(() => {
    if (authLoading || typeof window === 'undefined') return;
    if (loadedAccountKeyRef.current !== accountKey) return;

    if (applyingRemoteRef.current) {
      applyingRemoteRef.current = false;
      return;
    }

    const nonWelcome = messages.filter((m) => m && m.id !== 'welcome-msg');
    if (nonWelcome.length === 0) return;

    const nowMs = Math.max(Date.now(), (sessionUpdatedAtRef.current || 0) + 1);
    const createdAt = saveAccountChatHistory(
      window.localStorage,
      user?.id,
      messages,
      sessionCreatedAtRef.current,
      nowMs,
      accountEmail,
      nowMs
    );
    sessionCreatedAtRef.current = createdAt;
    sessionUpdatedAtRef.current = nowMs;

    broadcastChatHistorySync({
      storageKey: accountKey,
      accountEmail,
      createdAt,
      updatedAt: nowMs,
      messages,
      sourceId: instanceIdRef.current,
    });

    if (accountEmail && serverSyncAvailableRef.current !== false) {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      syncTimerRef.current = setTimeout(() => {
        fetch('/api/ai/chat/history', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: nonWelcome,
            createdAt,
            updatedAt: nowMs,
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((saved) => {
            if (!saved || loadedAccountKeyRef.current !== accountKey) return;
            if (saved.synced === false && saved.reason === 'TABLE_NOT_MIGRATED') {
              serverSyncAvailableRef.current = false;
              setServerSynced(false);
              return;
            }
            if (saved.synced !== true) return;
            serverSyncAvailableRef.current = true;
            setServerSynced(true);
            if (saved.conflict && Array.isArray(saved.messages)) {
              const serverMsgs = saved.messages.filter(
                (m: any) => m && typeof m.id === 'string' && m.id !== 'welcome-msg'
              );
              const merged = [makeWelcomeMessage(lang), ...serverMsgs];
              applyingRemoteRef.current = true;
              sessionCreatedAtRef.current = saved.createdAt ?? sessionCreatedAtRef.current;
              sessionUpdatedAtRef.current = saved.updatedAt ?? sessionUpdatedAtRef.current;
              saveAccountChatHistory(
                window.localStorage,
                user?.id,
                merged,
                sessionCreatedAtRef.current,
                Date.now(),
                accountEmail,
                sessionUpdatedAtRef.current
              );
              setMessages(merged);
            } else if (typeof saved.updatedAt === 'number') {
              sessionUpdatedAtRef.current = saved.updatedAt;
            }
          })
          .catch(() => {});
      }, 200);
    }
  }, [messages, authLoading, accountKey, accountEmail, user?.id, lang]);

  // Real-time sync listeners: BroadcastChannel + same-tab custom event + storage event (0ms)
  // plus lightweight server polling every 5s while tab is visible (cross-device sync by email).
  useEffect(() => {
    if (authLoading || typeof window === 'undefined') return;
    if (loadedAccountKeyRef.current !== accountKey) return;

    const applyLocalReload = () => {
      const restored = loadAccountChatHistory(
        window.localStorage,
        user?.id,
        makeWelcomeMessage(lang),
        Date.now(),
        accountEmail
      );
      if ((restored.updatedAt || 0) === (sessionUpdatedAtRef.current || 0) && restored.messages.length === messages.length) {
        return;
      }
      applyingRemoteRef.current = true;
      sessionCreatedAtRef.current = restored.createdAt;
      sessionUpdatedAtRef.current = restored.updatedAt;
      setMessages(restored.messages);
    };

    const unsubscribe = subscribeChatHistorySync<Message>(
      accountKey,
      instanceIdRef.current,
      (payload) => {
        if (payload.cleared) {
          applyingRemoteRef.current = true;
          sessionCreatedAtRef.current = null;
          sessionUpdatedAtRef.current = payload.updatedAt;
          setMessages([makeWelcomeMessage(lang)]);
          return;
        }
        if ((payload.updatedAt || 0) <= (sessionUpdatedAtRef.current || 0)) return;
        const incoming = payload.messages.filter((m) => m && m.id !== 'welcome-msg');
        if (incoming.length === 0) return;
        applyingRemoteRef.current = true;
        sessionCreatedAtRef.current = payload.createdAt;
        sessionUpdatedAtRef.current = payload.updatedAt;
        setMessages([makeWelcomeMessage(lang), ...incoming]);
      },
      applyLocalReload
    );

    const pullServer = () => {
      if (!accountEmail || serverSyncAvailableRef.current === false) return;
      if (document.visibilityState !== 'visible') return;
      const since = sessionUpdatedAtRef.current || 0;
      fetch(`/api/ai/chat/history?since=${since}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data || loadedAccountKeyRef.current !== accountKey) return;
          if (data.synced === false && data.reason === 'TABLE_NOT_MIGRATED') {
            serverSyncAvailableRef.current = false;
            setServerSynced(false);
            return;
          }
          if (data.synced !== true || data.unchanged) return;
          serverSyncAvailableRef.current = true;
          setServerSynced(true);

          const serverMsgs: Message[] = Array.isArray(data.messages)
            ? data.messages.filter((m: any) => m && typeof m.id === 'string' && m.id !== 'welcome-msg')
            : [];
          const serverUpdatedAt = typeof data.updatedAt === 'number' ? data.updatedAt : 0;

          if (serverMsgs.length === 0 && data.updatedAt === null) {
            // Remote cleared history on another device
            if (sessionUpdatedAtRef.current) {
              clearAccountChatHistory(window.localStorage, user?.id, accountEmail);
              applyingRemoteRef.current = true;
              sessionCreatedAtRef.current = null;
              sessionUpdatedAtRef.current = null;
              setMessages([makeWelcomeMessage(lang)]);
            }
            return;
          }
          if (serverMsgs.length > 0 && serverUpdatedAt > (sessionUpdatedAtRef.current || 0)) {
            const merged = [makeWelcomeMessage(lang), ...serverMsgs];
            applyingRemoteRef.current = true;
            sessionCreatedAtRef.current =
              typeof data.createdAt === 'number' ? data.createdAt : sessionCreatedAtRef.current;
            sessionUpdatedAtRef.current = serverUpdatedAt;
            saveAccountChatHistory(
              window.localStorage,
              user?.id,
              merged,
              sessionCreatedAtRef.current,
              Date.now(),
              accountEmail,
              serverUpdatedAt
            );
            setMessages(merged);
          }
        })
        .catch(() => {});
    };

    const timer = accountEmail ? setInterval(pullServer, 5000) : null;
    const onVisible = () => {
      if (document.visibilityState === 'visible') pullServer();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', pullServer);

    return () => {
      unsubscribe();
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', pullServer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, accountKey, accountEmail, user?.id, lang]);

  // Keep welcome message synchronized with website language without wiping conversation history
  useEffect(() => {
    const activeCopy = CHAT_COPY[lang] || CHAT_COPY.en;
    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    applyingRemoteRef.current = true;
    setMessages((prev) =>
      prev.map((m) =>
        m.id === 'welcome-msg'
          ? {
              ...m,
              content: activeCopy.welcomeContent,
              quickReplies: activeCopy.welcomeQuickReplies,
              timestamp: m.timestamp || nowTime,
            }
          : m
      )
    );
  }, [lang]);

  const handleClearChat = () => {
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    if (typeof window !== 'undefined') {
      clearAccountChatHistory(window.localStorage, user?.id, accountEmail);
    }
    const clearedAt = Date.now();
    applyingRemoteRef.current = true;
    sessionCreatedAtRef.current = null;
    sessionUpdatedAtRef.current = clearedAt;
    setMessages([makeWelcomeMessage(lang)]);
    setEditingDraftId(null);
    broadcastChatHistorySync({
      storageKey: accountKey,
      accountEmail,
      createdAt: null,
      updatedAt: clearedAt,
      messages: [],
      cleared: true,
      sourceId: instanceIdRef.current,
    });
    if (accountEmail) {
      fetch('/api/ai/chat/history', { method: 'DELETE' }).catch(() => {});
    }
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, editingDraftId, isSending]);

  const startBrowserSpeechFallback = (preserveCurrentAsBase: boolean) => {
    const SpeechRecognition =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    if (!SpeechRecognition) {
      userStoppedVoiceRef.current = true;
      setIsRecording(false);
      setVoiceError(t('voiceUnsupportedMsg') || copy.voiceUnsupportedText);
      return;
    }

    if (preserveCurrentAsBase) {
      voiceBaseTextRef.current = latestInputTextRef.current.trimEnd();
      finalSpeechChunksRef.current = '';
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      const targetLang = micLangRef.current === 'auto' ? lang : micLangRef.current;
      recognition.lang = targetLang === 'mr' ? 'mr-IN' : targetLang === 'hi' ? 'hi-IN' : 'en-IN';

      recognition.onstart = () => {
        setVoiceError('');
        setIsRecording(true);
        setLastVoiceProvider('browser');
      };
      recognition.onresult = (event: any) => {
        let finalizedInSession = '';
        let interimInSession = '';
        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i];
          const text = String(res?.[0]?.transcript || '').trim();
          if (!text) continue;
          if (res.isFinal) {
            finalizedInSession = finalizedInSession ? `${finalizedInSession} ${text}` : text;
          } else {
            interimInSession = interimInSession ? `${interimInSession} ${text}` : text;
          }
        }
        const combinedFinal = mergeTranscriptText(finalSpeechChunksRef.current, finalizedInSession);
        const merged = mergeTranscriptText(
          mergeTranscriptText(voiceBaseTextRef.current, combinedFinal),
          interimInSession
        );
        latestInputTextRef.current = merged;
        setInputText(merged);
        setVoiceError('');
      };
      recognition.onerror = (event: any) => {
        const errCode = event?.error || '';
        if ((errCode === 'no-speech' || errCode === 'aborted') && !userStoppedVoiceRef.current) {
          return;
        }
        userStoppedVoiceRef.current = true;
        recognitionRef.current = null;
        setIsRecording(false);
        setVoiceError(t('voiceFailedMsg') || copy.voiceErrorText);
      };
      recognition.onend = () => {
        if (userStoppedVoiceRef.current) {
          recognitionRef.current = null;
          setIsRecording(false);
          return;
        }
        const now = Date.now();
        voiceRestartTimestampsRef.current = voiceRestartTimestampsRef.current.filter((ts) => now - ts < 5000);
        if (voiceRestartTimestampsRef.current.length >= 4) {
          userStoppedVoiceRef.current = true;
          recognitionRef.current = null;
          setIsRecording(false);
          return;
        }
        voiceRestartTimestampsRef.current.push(now);
        // Lock only current text once and delay slightly so syllables don't duplicate
        voiceBaseTextRef.current = latestInputTextRef.current.trimEnd();
        finalSpeechChunksRef.current = '';
        restartTimerRef.current = setTimeout(() => {
          if (!userStoppedVoiceRef.current) {
            startBrowserSpeechFallback(false);
          }
        }, 250);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (e) {
      console.warn('SpeechRecognition failed to initialize:', e);
      userStoppedVoiceRef.current = true;
      recognitionRef.current = null;
      setIsRecording(false);
      setVoiceError(t('voiceFailedMsg') || copy.voiceErrorText);
    }
  };

  const transcribeRecordedBlob = async (blob: Blob, baseText: string, mimeType: string) => {
    setIsTranscribing(true);
    setVoiceError('');
    try {
      const ext = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('ogg') ? 'ogg' : 'webm';
      const formData = new FormData();
      formData.append('audio', blob, `voice-complaint.${ext}`);
      formData.append('language', micLangRef.current);

      const res = await fetch('/api/ai/transcribe', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) {
        const transcript = String(data.transcript || '').trim();
        if (!transcript) {
          setVoiceError(
            lang === 'mr'
              ? 'स्पष्ट आवाज ऐकू आला नाही. कृपया पुन्हा बोलून प्रयत्न करा.'
              : lang === 'hi'
                ? 'स्पष्ट आवाज़ सुनाई नहीं दी। कृपया फिर से बोलकर प्रयास करें।'
                : 'No clear speech detected. Please speak closer to the mic and try again.'
          );
          return;
        }
        const merged = mergeTranscriptText(baseText, transcript);
        latestInputTextRef.current = merged;
        setInputText(merged);
        setLastVoiceProvider(String(data.provider || 'ai'));
        return;
      }

      if (data?.fallback) {
        cloudVoiceAvailableRef.current = false;
        setVoiceError(
          lang === 'mr'
            ? 'लाइव्ह ब्राउझर मायक सुरू केला आहे — कृपया पुन्हा मायक दाबून बोला.'
            : lang === 'hi'
              ? 'लाइव ब्राउज़र माइक चालू किया गया है — कृपया दोबारा माइक दबाकर बोलें।'
              : 'Switched to live browser mic. Tap the mic button again and speak.'
        );
        return;
      }

      setVoiceError(
        data?.error ||
          (lang === 'mr'
            ? 'आवाज रूपांतरित करता आले नाही. कृपया पुन्हा प्रयत्न करा.'
            : 'Voice transcription failed. Please try again.')
      );
    } catch {
      setVoiceError(
        lang === 'mr'
          ? 'नेटवर्कमुळे आवाज रूपांतरित करता आले नाही.'
          : 'Network error while transcribing voice. Please try again.'
      );
    } finally {
      setIsTranscribing(false);
    }
  };

  const startAiAudioRecording = async (): Promise<boolean> => {
    if (
      typeof window === 'undefined' ||
      typeof MediaRecorder === 'undefined' ||
      !navigator?.mediaDevices?.getUserMedia
    ) {
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;
      voiceBaseTextRef.current = latestInputTextRef.current.trimEnd();
      audioChunksRef.current = [];
      peakRmsRef.current = 0;

      // Track peak microphone loudness so pure silence clips never trigger hallucinated transcripts
      try {
        const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx() as AudioContext;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          audioContextRef.current = ctx;
          volumePollRef.current = setInterval(() => {
            analyser.getByteTimeDomainData(data);
            let sumSq = 0;
            for (let i = 0; i < data.length; i++) {
              const norm = (data[i] - 128) / 128;
              sumSq += norm * norm;
            }
            const rms = Math.sqrt(sumSq / data.length);
            if (rms > peakRmsRef.current) peakRmsRef.current = rms;
          }, 100);
        }
      } catch {
        // If AudioContext is blocked, skip client silence gate safely
        peakRmsRef.current = 1;
      }

      const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
      const chosenMime = mimeCandidates.find((m) => {
        try {
          return typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m);
        } catch {
          return false;
        }
      });

      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const mimeType = recorder.mimeType || chosenMime || 'audio/webm';
        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        mediaRecorderRef.current = null;
        clearRecordingTimer();
        releaseMediaStream();
        setIsRecording(false);

        if (chunks.length === 0) return;
        const blob = new Blob(chunks, { type: mimeType });
        if (blob.size < 300) {
          setVoiceError('Recording was too short. Tap the mic, speak clearly, then tap Stop.');
          return;
        }
        if (peakRmsRef.current < 0.008) {
          setVoiceError(
            micLangRef.current === 'mr'
              ? 'आवाज ऐकू आला नाही. कृपया मायक्रोफोनजवळ स्पष्ट बोला आणि पुन्हा प्रयत्न करा.'
              : micLangRef.current === 'hi'
                ? 'आवाज़ सुनाई नहीं दी। कृपया माइक्रोफ़ोन के पास स्पष्ट बोलें।'
                : 'No clear speech detected (mic stayed silent). Please speak closer to the mic and try again.'
          );
          return;
        }
        void transcribeRecordedBlob(blob, voiceBaseTextRef.current, mimeType);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setVoiceError('');
      setIsRecording(true);
      setRecordingSeconds(0);
      clearRecordingTimer();
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => {
          const next = prev + 1;
          if (next >= 60) {
            stopVoiceRecognition();
          }
          return next;
        });
      }, 1000);
      return true;
    } catch (e: any) {
      releaseMediaStream();
      if (e?.name === 'NotAllowedError' || e?.name === 'PermissionDeniedError') {
        setVoiceError(t('voiceFailedMsg') || copy.voiceErrorText);
        return true; // Do not silently retry fallback if permission denied
      }
      return false;
    }
  };

  const toggleRecording = () => {
    setVoiceError('');
    if (isTranscribing) return;
    if (isRecording) {
      stopVoiceRecognition();
      return;
    }
    voiceRestartTimestampsRef.current = [];
    userStoppedVoiceRef.current = false;
    void (async () => {
      // Probe cloud STT once; if invalid/exhausted (401/402), jump straight to live browser speech
      if (cloudVoiceAvailableRef.current === null) {
        try {
          const probe = await fetch('/api/ai/transcribe', { cache: 'no-store' });
          const info = await probe.json().catch(() => ({}));
          cloudVoiceAvailableRef.current = Boolean(info?.cloudAvailable);
        } catch {
          cloudVoiceAvailableRef.current = false;
        }
      }

      if (cloudVoiceAvailableRef.current === false) {
        startBrowserSpeechFallback(true);
        return;
      }

      const started = await startAiAudioRecording();
      if (!started && !userStoppedVoiceRef.current) {
        startBrowserSpeechFallback(true);
      }
    })();
  };

  const speakText = (text: string) => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    try {
      window.speechSynthesis.cancel();
      const clean = text.replace(/[*#`_]/g, '');
      const utterance = new SpeechSynthesisUtterance(clean);
      utterance.lang = lang === 'mr' ? 'mr-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN';
      window.speechSynthesis.speak(utterance);
    } catch (e) {
      console.warn('TTS error:', e);
    }
  };

  const handleSendMessage = async (textToSend?: string) => {
    const raw = (textToSend || inputText).trim();
    if (!raw || isSending) return;

    const nowMs = Date.now();
    const expiredOpenSession =
      sessionCreatedAtRef.current !== null && isChatSessionExpired(sessionCreatedAtRef.current, nowMs);
    if (expiredOpenSession && typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(accountKey);
      } catch {}
      sessionCreatedAtRef.current = null;
    }

    const userMessage: Message = {
      id: `user-${nowMs}`,
      role: 'user',
      content: raw,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const activeBaseMessages = expiredOpenSession
      ? messages.filter((m) => m.id === 'welcome-msg')
      : messages;

    stopVoiceRecognition();
    voiceBaseTextRef.current = '';
    latestInputTextRef.current = '';
    setMessages([...activeBaseMessages, userMessage]);
    setInputText('');
    setIsSending(true);

    try {
      const history = activeBaseMessages
        .filter((m) => m.id !== 'welcome-msg')
        .map((m) => {
          let content = m.content || '';
          if (m.confirmedTicket?.complaint_id) {
            content = `Grievance Registered Successfully: ${m.confirmedTicket.complaint_id}`;
          } else if (m.structuredDraft && !/(?:Confirmation Card|Confirmation Draft|सत्यापन कार्ड|सत्यापन ड्राफ्ट)/i.test(content)) {
            content = `${content}\nConfirmation Card`.trim();
          }
          return { role: m.role, content };
        });

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: raw,
          conversationHistory: history,
          language: lang,
          strictLanguage: true,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || copy.sendErrorText);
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
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-err-${Date.now()}`,
          role: 'assistant',
          content: copy.sendErrorText,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const handleDraftPhotoUpload = async (messageId: string, file: File, inEditMode = false) => {
    setUploadError('');
    setUploadingDraftId(messageId);
    try {
      const url = await uploadEvidence(file);
      if (inEditMode) {
        setEditedPhoto(url);
      } else {
        setDraftPhotos((prev) => ({ ...prev, [messageId]: url }));
      }
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setUploadingDraftId(null);
    }
  };

  const handleConfirmRegistration = async (messageId: string, draft: StructuredDraft) => {
    const activeSeverity = draftSeverityOverrides[messageId] || draft.smart_severity || null;
    const photoUrl = draft.photo_url || draftPhotos[messageId] || undefined;
    const manualBypass = Boolean(draftManualBypass[messageId]);
    const manualBypassReason = (draftManualBypassReason[messageId] || '').trim();

    if (activeSeverity?.severity === 'CRITICAL' && !photoUrl && !manualBypass) {
      setUploadError(
        'Photo evidence is mandatory for CRITICAL safety complaints. Upload a valid photo (JPG/JPEG/PNG/WEBP) or tick Emergency Manual Verification.'
      );
      return;
    }

    setUploadError('');
    setIsSubmittingTicket(true);
    try {
      const citizenId = user?.id || 'citizen-demo-1';
      const isPublic = draft.is_public ?? draftPublicMap[messageId] ?? true;
      const enrichedDraft: StructuredDraft = {
        ...draft,
        title: draft.title || deriveTitleFromDraft(draft.description, draft.category),
        photo_url: photoUrl,
        is_public: isPublic,
      };
      if (!draftSubmissionKeysRef.current[messageId]) {
        draftSubmissionKeysRef.current[messageId] = createSubmissionKey();
      }
      const submissionKey = draftSubmissionKeysRef.current[messageId];
      const draftSessionKey = `chat-draft-${user?.id || 'guest'}-${messageId}`;
      const chatPayload = {
          citizenId,
          confirmedCategory: enrichedDraft.category,
          confirmedSubcategory: enrichedDraft.subcategory,
          confirmedDescription: enrichedDraft.description,
          confirmedLocation: enrichedDraft.location_text,
          confirmedUrgency: enrichedDraft.urgency,
          confirmedDepartmentId: enrichedDraft.department_id,
          originalText: enrichedDraft.raw_text,
          language: lang,
          evidenceUrl: photoUrl,
          manualVerificationBypass: manualBypass,
          manualVerificationReason: manualBypass ? manualBypassReason : undefined,
          affectedPopulation: copy.defaultAffectedPopulation,
          aiExtractedJson: enrichedDraft,
          clientRequestId: submissionKey,
          draftSessionKey,
      };
      const res = await fetch('/api/complaints/register-confirmed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(chatPayload),
      });

      const data = await res.json();
      if (!res.ok) {
        if (data?.code === 'EVIDENCE_REQUIRED' && data?.analysis) {
          setDraftSeverityOverrides((prev) => ({ ...prev, [messageId]: data.analysis }));
          setUploadError(data.error || 'Photo evidence is mandatory for CRITICAL complaints.');
          return;
        }
        throw new Error(data.error || copy.sendErrorText);
      }

      const complaint = data.complaint;

      setMessages((prev) =>
        prev.map((msg) => {
          if (msg.id === messageId) {
            return {
              ...msg,
              content: '',
              structuredDraft: undefined,
              confirmedTicket: {
                id: complaint.id,
                complaint_id: complaint.complaint_id,
                status: complaint.status || 'SUBMITTED',
                department: complaint.department?.name || draft.department_name,
                sla_hours: draft.sla_hours || 48,
              },
            };
          }
          return msg;
        })
      );

      setEditingDraftId(null);
    } catch (e: any) {
      if (isLikelyNetworkError(e)) {
        const submissionKey =
          draftSubmissionKeysRef.current[messageId] || createSubmissionKey();
        draftSubmissionKeysRef.current[messageId] = submissionKey;
        const draftSessionKey = `chat-draft-${user?.id || 'guest'}-${messageId}`;
        enqueuePendingSubmission(user?.id, {
          submissionKey,
          source: 'CHATBOT',
          endpoint: '/api/complaints/register-confirmed',
          summaryLabel: draft.title || draft.description || draft.category || 'Chatbot grievance',
          departmentName: draft.department_name || null,
          sensitive: Boolean(draft.sensitive),
          draftId: draftSessionKey,
          payload: {
            citizenId: user?.id || 'citizen-demo-1',
            confirmedCategory: draft.category,
            confirmedSubcategory: draft.subcategory,
            confirmedDescription: draft.description,
            confirmedLocation: draft.location_text,
            confirmedUrgency: draft.urgency,
            confirmedDepartmentId: draft.department_id,
            originalText: draft.raw_text,
            language: lang,
            evidenceUrl: draft.photo_url || draftPhotos[messageId] || undefined,
            affectedPopulation: copy.defaultAffectedPopulation,
            aiExtractedJson: draft,
          },
        });
        setUploadError(
          'Your internet connection was interrupted. Your complaint has been saved and will be submitted automatically when the connection is restored.'
        );
      } else {
        setUploadError(`${copy.submitErrorPrefix}: ${e.message}`);
      }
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
      className={`flex flex-col bg-surface overflow-hidden ${
        isInline
          ? 'h-[720px] rounded-2xl border border-line shadow-sm'
          : 'h-full w-full rounded-2xl border border-line shadow-2xl ring-1 ring-ink/10'
      }`}
    >
      {/* Institutional Chatbot Header */}
      <div
        onPointerDown={!isInline ? onHeaderPointerDown : undefined}
        onDoubleClick={!isInline ? onHeaderDoubleClick : undefined}
        title={!isInline ? 'Drag to move · Double-click to reset position & size' : undefined}
        className={`bg-night text-white px-4 py-3 flex items-center justify-between shrink-0 border-b-2 border-accent select-none ${
          !isInline ? 'cursor-move touch-none' : ''
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-brand border border-accent/60 flex items-center justify-center shrink-0">
            <Bot className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-display font-bold text-sm tracking-tight text-white truncate">
                JanSahayak AI
              </span>
              <span className="text-[10px] bg-brand text-white border border-brand-400/50 px-1.5 py-0.5 rounded font-semibold">
                Mitra
              </span>
            </div>
            <p className="text-[11px] text-white/75 flex items-center gap-1.5 truncate">
              <span className="w-1.5 h-1.5 rounded-full bg-ok shrink-0" />
              <span className="truncate">{copy.subtitle}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Read-only indicator synced to active website language */}
          <span
            className="px-2 py-1 rounded-lg bg-white/10 border border-white/15 text-[11px] font-semibold text-accent-50"
            title="Synced with website language"
          >
            {copy.langBadge}
          </span>

          {/* TTS Audio Toggle */}
          <button
            type="button"
            onClick={() => setTtsEnabled(!ttsEnabled)}
            className={`p-1.5 rounded-lg border transition cursor-pointer ${
              ttsEnabled
                ? 'bg-accent text-[#2B1B03] border-accent'
                : 'bg-white/10 text-white/80 border-white/15 hover:bg-white/20'
            }`}
            title={ttsEnabled ? copy.muteTitle : copy.unmuteTitle}
          >
            {ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          {/* Clear active account chat history */}
          {messages.some((m) => m.id !== 'welcome-msg') && (
            <button
              type="button"
              onClick={handleClearChat}
              className="p-1.5 rounded-lg bg-white/10 text-white/80 hover:bg-white/20 transition border border-white/15 cursor-pointer"
              title="Clear chat history for this account"
              aria-label="Clear chat history"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}

          {/* Close button for floating drawer */}
          {!isInline && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-white/10 text-white hover:bg-white/20 transition border border-white/15 cursor-pointer"
              title={copy.closeTitle}
              aria-label={copy.closeTitle}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Account-Email History Sync Status Bar */}
      {accountEmail && (
        <div className="px-3.5 py-1.5 bg-brand-50/70 border-b border-[#DCE8E4] flex items-center justify-between gap-2 text-[10.5px] text-slate-700 shrink-0">
          <span className="inline-flex items-center gap-1.5 truncate">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                serverSynced ? 'bg-emerald-600' : 'bg-amber-500'
              }`}
            />
            <span className="truncate font-medium">{accountEmail}</span>
          </span>
          <span className="text-[10px] font-semibold text-slate-500 shrink-0">
            {serverSynced ? 'Real-time cloud sync' : 'Live tab sync'}
          </span>
        </div>
      )}

      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-paper/55 text-xs">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[90%] sm:max-w-[85%] rounded-2xl p-3.5 space-y-2.5 shadow-sm ${
                msg.role === 'user'
                  ? 'bg-brand text-white rounded-br-sm'
                  : 'bg-surface border border-line text-ink rounded-bl-sm'
              }`}
            >
              {/* Message Header */}
              <div
                className={`flex items-center justify-between gap-3 text-[10px] pb-1.5 border-b ${
                  msg.role === 'user'
                    ? 'text-white/80 border-white/15'
                    : 'text-muted border-line'
                }`}
              >
                <span className="font-semibold flex items-center gap-1.5">
                  {msg.role === 'user' ? (
                    <>
                      <User className="w-3 h-3" />
                      <span>{copy.senderUser}</span>
                    </>
                  ) : (
                    <>
                      <Bot className="w-3 h-3 text-brand" />
                      <span className="text-ink">{copy.senderAi}</span>
                    </>
                  )}
                </span>
                {msg.timestamp && <span>{msg.timestamp}</span>}
              </div>

              {/* Message Body (hidden when showing Confirmation Card or Confirmed Ticket Card) */}
              {!msg.structuredDraft && !msg.confirmedTicket && msg.content && (
                <div className="whitespace-pre-wrap leading-relaxed text-[12.5px]">
                  {msg.content}
                </div>
              )}

              {/* Tracked Grievance Card */}
              {msg.trackedComplaint && (
                <div className="mt-3 p-3 rounded-xl bg-accent-50 border border-accent/30 space-y-2 text-ink">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-xs text-ink">
                      {copy.tokenPrefix}: {msg.trackedComplaint.complaint_id}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded font-bold bg-surface text-accent-600 border border-accent/30">
                      {msg.trackedComplaint.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-muted space-y-0.5">
                    <div>
                      {copy.departmentLabel}: <span className="text-ink font-medium">{msg.trackedComplaint.department}</span>
                    </div>
                    <div>
                      {copy.locationLabel}: <span className="text-ink font-medium">{msg.trackedComplaint.location}</span>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-accent/20 flex items-center gap-2">
                    <Link
                      href={`/citizen/complaints/${msg.trackedComplaint.complaint_id}`}
                      className="flex-1 text-center py-1.5 px-3 rounded-lg bg-brand hover:bg-brand-600 text-white font-semibold text-[11px] flex items-center justify-center gap-1 transition"
                    >
                      <span>{copy.liveTrackBtn}</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  </div>
                </div>
              )}

              {/* Citizen Confirmation Gate Card */}
              {msg.structuredDraft && (() => {
                const canSubmitDraft = isDraftSubmittable(msg.structuredDraft);
                return (
                <div className="mt-3 p-3.5 rounded-xl bg-paper-2 border border-line space-y-3 text-ink shadow-xs">
                  <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
                    <div className="flex items-center gap-1.5 text-ink font-bold text-xs">
                      <Shield className="w-4 h-4 text-brand shrink-0" />
                      <span>{copy.confirmationTitle}</span>
                    </div>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold shrink-0 ${
                        canSubmitDraft
                          ? 'bg-accent-50 text-accent-600 border-accent/30'
                          : 'bg-danger-50 text-danger border-danger/30'
                      }`}
                    >
                      {canSubmitDraft
                        ? copy.pendingApproval
                        : lang === 'mr'
                        ? 'सबमिट बंद (असंबंधित)'
                        : lang === 'hi'
                        ? 'सबमिट बंद (अप्रासंगिक)'
                        : 'Out of Scope'}
                    </span>
                  </div>

                  {canSubmitDraft && (msg.structuredDraft.sensitive || msg.structuredDraft.identity_hidden) && (
                    <div
                      className={`p-2.5 rounded-xl border text-[11px] flex items-start gap-2 ${
                        msg.structuredDraft.sensitive
                          ? 'bg-danger-50 border-danger/35 text-danger'
                          : 'bg-accent-50 border-accent/40 text-accent-600'
                      }`}
                    >
                      <Shield className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <strong className="block">
                          {msg.structuredDraft.sensitive
                            ? lang === 'mr'
                              ? 'संवेदनशील तक्रार (Sensitive Case)'
                              : lang === 'hi'
                              ? 'संवेदनशील शिकायत (Sensitive Case)'
                              : 'Sensitive Case — Protected Handling'
                            : lang === 'mr'
                            ? 'ओळख सुरक्षित (Identity Protected)'
                            : lang === 'hi'
                            ? 'पहचान सुरक्षित (Identity Protected)'
                            : 'Identity Protected — Human Review'}
                        </strong>
                        <span className="text-[10.5px] opacity-90">
                          {msg.structuredDraft.sensitive
                            ? lang === 'mr'
                              ? 'तुमची ओळख गोपनीय राहील · ऑटो-क्लोज बंद · वरिष्ठ अधिकारी तपासणी आवश्यक'
                              : lang === 'hi'
                              ? 'आपकी पहचान छिपी रहेगी · ऑटो-क्लोज़ बंद · वरिष्ठ अधिकारी समीक्षा अनिवार्य'
                              : 'Identity masked · Auto-close disabled · Authorized senior human review required'
                            : lang === 'mr'
                            ? 'तुमची वैयक्तिक माहिती सुरक्षित राहील · ऑटो-क्लोज बंद'
                            : lang === 'hi'
                            ? 'आपकी व्यक्तिगत जानकारी सुरक्षित रहेगी · ऑटो-क्लोज़ बंद'
                            : 'Personal details masked · Auto-close disabled · Officer review required'}
                        </span>
                      </div>
                    </div>
                  )}

                  {!canSubmitDraft || editingDraftId !== msg.id ? (
                    <div className="space-y-2 text-[11px]">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="p-2 rounded-lg bg-surface border border-line">
                          <span className="text-[10px] text-muted block">{copy.responsibleDept}</span>
                          <span className="font-semibold text-ink">
                            {msg.structuredDraft.department_name}
                          </span>
                        </div>
                        <div className="p-2 rounded-lg bg-surface border border-line">
                          <span className="text-[10px] text-muted block">{copy.categoryLabel}</span>
                          <span className="font-semibold text-ink">
                            {msg.structuredDraft.category}
                          </span>
                        </div>
                      </div>

                      <div className="p-2 rounded-lg bg-surface border border-line space-y-1">
                        <div>
                          <span className="text-[10px] text-muted block">{t('titleLabel')}</span>
                          <span className="font-semibold text-ink">
                            {msg.structuredDraft.title || deriveTitleFromDraft(msg.structuredDraft.description, msg.structuredDraft.category)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted block">{copy.editDescriptionLabel}</span>
                          <span className="text-ink leading-snug block">{msg.structuredDraft.description}</span>
                        </div>
                      </div>

                      <div className="p-2 rounded-lg bg-surface border border-line">
                        <span className="text-[10px] text-muted block">{copy.locationAddressLabel}</span>
                        <span className="font-medium text-ink flex items-center gap-1 mt-0.5">
                          <MapPin className="w-3 h-3 text-brand shrink-0" />
                          {msg.structuredDraft.location_text}
                        </span>
                      </div>

                      {/* Conditional AI Severity & Mandatory/Optional Photo Evidence */}
                      {canSubmitDraft && (() => {
                        const activeSev = draftSeverityOverrides[msg.id] || msg.structuredDraft.smart_severity || null;
                        return (
                        <>
                          <SmartEvidenceUpload
                            compact
                            severityAnalysis={activeSev}
                            analyzingSeverity={false}
                            photoUrl={draftPhotos[msg.id] || ''}
                            onPhotoChange={(url) =>
                              setDraftPhotos((prev) => {
                                if (!url) {
                                  const next = { ...prev };
                                  delete next[msg.id];
                                  return next;
                                }
                                return { ...prev, [msg.id]: url };
                              })
                            }
                            verification={draftVerifications[msg.id] || null}
                            onVerificationChange={(v) =>
                              setDraftVerifications((prev) => ({ ...prev, [msg.id]: v }))
                            }
                            complaintText={`${msg.structuredDraft.raw_text || ''} ${msg.structuredDraft.description || ''}`.trim()}
                            category={msg.structuredDraft.category}
                            manualBypass={Boolean(draftManualBypass[msg.id])}
                            onManualBypassChange={(checked) =>
                              setDraftManualBypass((prev) => ({ ...prev, [msg.id]: checked }))
                            }
                            manualBypassReason={draftManualBypassReason[msg.id] || ''}
                            onManualBypassReasonChange={(reason) =>
                              setDraftManualBypassReason((prev) => ({ ...prev, [msg.id]: reason }))
                            }
                          />
                          {uploadError && (
                            <p role="alert" className="text-[10.5px] font-semibold text-danger bg-danger-50 border border-danger/30 rounded-lg px-2.5 py-1.5">
                              {uploadError}
                            </p>
                          )}

                      {/* Public Visibility Toggle (same as 5-step form) */}
                      <label className="flex items-start gap-2 rounded-lg border border-line bg-surface p-2 cursor-pointer hover:border-brand-400 transition">
                        <input
                          type="checkbox"
                          checked={draftPublicMap[msg.id] ?? true}
                          onChange={(e) =>
                            setDraftPublicMap((prev) => ({ ...prev, [msg.id]: e.target.checked }))
                          }
                          className="mt-0.5 w-3.5 h-3.5 accent-[#0D5C56]"
                        />
                        <span className="text-[10.5px] leading-snug">
                          <span className="font-semibold text-ink inline-flex items-center gap-1">
                            <Globe className="w-3 h-3 text-brand" /> {t('makePublic')}
                          </span>
                        </span>
                      </label>
                        </>
                        );
                      })()}

                      <div className="flex items-center justify-between p-2 rounded-lg bg-surface border border-line">
                        <div>
                          <span className="text-[10px] text-muted block">{copy.urgencyLabel}</span>
                          <span
                            className={`font-bold px-1.5 py-0.5 rounded text-[10px] inline-block mt-0.5 ${
                              msg.structuredDraft.urgency === 'EMERGENCY'
                                ? 'bg-danger-50 text-danger'
                                : msg.structuredDraft.urgency === 'HIGH'
                                ? 'bg-accent-50 text-accent-600'
                                : 'bg-brand-50 text-brand'
                            }`}
                          >
                            {copy.urgencyOptions[msg.structuredDraft.urgency] || msg.structuredDraft.urgency}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-muted block">{copy.expectedSlaLabel}</span>
                          <span className="font-semibold text-ink flex items-center gap-1 justify-end mt-0.5">
                            <Clock className="w-3 h-3 text-muted" />
                            {msg.structuredDraft.sla_days} {copy.daysUnit} ({msg.structuredDraft.sla_hours} {copy.hoursUnit})
                          </span>
                        </div>
                      </div>

                      {msg.structuredDraft.missing_details?.length > 0 && (
                        <div className="p-2 rounded-lg bg-accent-50 border border-accent/30 text-ink text-[10px] flex items-start gap-1.5">
                          <Info className="w-3.5 h-3.5 text-accent-600 shrink-0 mt-0.5" />
                          <span>
                            {copy.suggestedInfoLabel}: {msg.structuredDraft.missing_details.join(', ')}
                          </span>
                        </div>
                      )}

                      {canSubmitDraft ? (
                        <div className="pt-1 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const parsed = parseDraftLocation(
                                msg.structuredDraft?.location_text || '',
                                meta.wards
                              );
                              setEditingDraftId(msg.id);
                              setEditedDepartmentId(msg.structuredDraft?.department_id || '');
                              setEditedDepartmentName(msg.structuredDraft?.department_name || '');
                              setEditedCategory(msg.structuredDraft?.category || '');
                              setEditedSubcategory(msg.structuredDraft?.subcategory || '');
                              setEditedTitle(
                                msg.structuredDraft?.title ||
                                  deriveTitleFromDraft(
                                    msg.structuredDraft?.description,
                                    msg.structuredDraft?.category
                                  )
                              );
                              setEditedWardId(msg.structuredDraft?.ward_id || parsed.wardId);
                              setEditedAddress(msg.structuredDraft?.address || parsed.address);
                              setEditedLandmark(msg.structuredDraft?.landmark || parsed.landmark);
                              setEditedLocation(msg.structuredDraft?.location_text || '');
                              setEditedDescription(msg.structuredDraft?.description || '');
                              setEditedUrgency(msg.structuredDraft?.urgency || 'MEDIUM');
                              setEditedPhoto(
                                msg.structuredDraft?.photo_url || draftPhotos[msg.id] || ''
                              );
                              setEditedIsPublic(
                                msg.structuredDraft?.is_public ?? draftPublicMap[msg.id] ?? true
                              );
                            }}
                            className="py-2 px-3 rounded-xl bg-surface hover:bg-paper border border-line text-ink font-semibold text-[11px] transition cursor-pointer"
                          >
                            {copy.editBtn}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleConfirmRegistration(msg.id, msg.structuredDraft!)}
                            disabled={
                              isSubmittingTicket ||
                              !isDraftReadyForSubmit(
                                msg.structuredDraft.location_text,
                                msg.structuredDraft.description
                              ) ||
                              ((draftSeverityOverrides[msg.id] || msg.structuredDraft.smart_severity)?.severity === 'CRITICAL' &&
                                !draftPhotos[msg.id] &&
                                !draftManualBypass[msg.id])
                            }
                            className="flex-1 py-2 px-4 rounded-xl bg-ok hover:bg-brand text-white font-semibold text-[11px] shadow-xs flex items-center justify-center gap-1.5 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                          >
                            {isSubmittingTicket ? (
                              copy.submittingBtn
                            ) : (
                              <>
                                <CheckCircle2 className="w-4 h-4" />
                                <span>{copy.confirmBtn}</span>
                              </>
                            )}
                          </button>
                        </div>
                      ) : (
                        <div className="p-2.5 rounded-xl bg-danger-50 border border-danger/30 text-danger text-[11px] font-medium flex items-start gap-2">
                          <Info className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>
                            {lang === 'mr'
                              ? 'हा प्रश्न नागरी तक्रारीशी संबंधित नाही, त्यामुळे सबमिट पर्याय बंद ठेवला आहे.'
                              : lang === 'hi'
                              ? 'यह प्रश्न नागरिक शिकायत से संबंधित नहीं है, इसलिए सबमिट विकल्प बंद है।'
                              : 'This is not a civic grievance, so the Submit button is disabled.'}
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2 text-[11px]">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="font-semibold text-ink block mb-0.5">{copy.editDepartmentLabel}</label>
                          <select
                            data-testid="edit-department-select"
                            value={editedDepartmentId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              const matched = deptOptions.find((d) => d.id === nextId);
                              setEditedDepartmentId(nextId);
                              if (matched) setEditedDepartmentName(matched.name);
                            }}
                            className="w-full text-xs p-2 rounded-lg bg-surface border border-line focus:outline-none focus:ring-2 focus:ring-brand"
                          >
                            {!deptOptions.some((d) => d.id === msg.structuredDraft?.department_id) &&
                              msg.structuredDraft?.department_id && (
                                <option value={msg.structuredDraft.department_id}>
                                  {msg.structuredDraft.department_name}
                                </option>
                              )}
                            {deptOptions.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name} ({d.code})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="font-semibold text-ink block mb-0.5">{copy.editCategoryLabel}</label>
                          <select
                            data-testid="edit-category-select"
                            value={
                              categoryOptions.find(
                                (c) =>
                                  c.category === editedCategory &&
                                  (!editedSubcategory || c.subcategory === editedSubcategory)
                              )?.category_id || '__current__'
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__current__') return;
                              const cat = categoryOptions.find((c) => c.category_id === val);
                              if (!cat) return;
                              setEditedCategory(cat.category);
                              setEditedSubcategory(cat.subcategory);
                              const mappedDept = resolveMunicipalDeptForMaster(
                                cat.responsible_department_id,
                                cat.category_id
                              );
                              if (mappedDept) {
                                setEditedDepartmentId(mappedDept.id);
                                setEditedDepartmentName(mappedDept.name);
                              }
                            }}
                            className="w-full text-xs p-2 rounded-lg bg-surface border border-line focus:outline-none focus:ring-2 focus:ring-brand"
                          >
                            {!categoryOptions.some(
                              (c) =>
                                c.category === editedCategory &&
                                (!editedSubcategory || c.subcategory === editedSubcategory)
                            ) && (
                              <option value="__current__">
                                {editedCategory || msg.structuredDraft?.category}
                                {editedSubcategory ? ` — ${editedSubcategory}` : ''}
                              </option>
                            )}
                            {categoryOptions.map((c) => (
                              <option key={c.category_id} value={c.category_id}>
                                {c.category_id}: {c.category} — {c.subcategory}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="font-semibold text-ink block mb-0.5">{t('titleLabel')} *</label>
                        <input
                          type="text"
                          value={editedTitle}
                          onChange={(e) => setEditedTitle(e.target.value)}
                          placeholder="Overflowing drain near bus stand"
                          maxLength={110}
                          className="w-full text-xs p-2 rounded-lg bg-surface border border-line focus:outline-none focus:ring-2 focus:ring-brand"
                        />
                      </div>
                      <div>
                        <label className="font-semibold text-ink block mb-0.5">{copy.editDescriptionLabel} *</label>
                        <textarea
                          rows={2}
                          value={editedDescription}
                          onChange={(e) => setEditedDescription(e.target.value)}
                          className="w-full text-xs p-2 rounded-lg bg-surface border border-line focus:outline-none focus:ring-2 focus:ring-brand"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="font-semibold text-ink block mb-0.5">{t('ward')} *</label>
                          <select
                            value={editedWardId}
                            onChange={(e) => setEditedWardId(e.target.value)}
                            className="w-full text-xs p-2 rounded-lg bg-surface border border-line focus:outline-none focus:ring-2 focus:ring-brand"
                          >
                            <option value="">{t('selectWard')}</option>
                            {meta.wards.map((w) => (
                              <option key={w.id} value={w.id}>
                                {w.code} · {w[`name_${lang}` as 'name_en']}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="font-semibold text-ink block mb-0.5">{copy.editUrgencyLabel}</label>
                          <select
                            value={editedUrgency}
                            onChange={(e) => setEditedUrgency(e.target.value)}
                            className="w-full text-xs p-2 rounded-lg bg-surface border border-line focus:outline-none focus:ring-2 focus:ring-brand"
                          >
                            <option value="LOW">Low / कमी / कम</option>
                            <option value="MEDIUM">Medium / मध्यम</option>
                            <option value="HIGH">High / जास्त / उच्च</option>
                            <option value="EMERGENCY">Critical / अतितात्काळ</option>
                          </select>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="font-semibold text-ink block mb-0.5">{t('addressLabel')} *</label>
                          <input
                            type="text"
                            value={editedAddress}
                            onChange={(e) => setEditedAddress(e.target.value)}
                            placeholder="Shivaji Chowk to Market Road"
                            className="w-full text-xs p-2 rounded-lg bg-surface border border-line focus:outline-none focus:ring-2 focus:ring-brand"
                          />
                        </div>
                        <div>
                          <label className="font-semibold text-ink block mb-0.5">
                            {t('landmarkLabel')} ({t('optional')})
                          </label>
                          <input
                            type="text"
                            value={editedLandmark}
                            onChange={(e) => setEditedLandmark(e.target.value)}
                            placeholder="Opposite Zilla Parishad school"
                            className="w-full text-xs p-2 rounded-lg bg-surface border border-line focus:outline-none focus:ring-2 focus:ring-brand"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="font-semibold text-ink block mb-0.5">
                          {t('photoLabel')} ({t('optional')})
                        </label>
                        {editedPhoto ? (
                          <div className="relative inline-block">
                            <img src={editedPhoto} alt="evidence" className="h-24 rounded-lg border border-line object-cover" />
                            <button
                              type="button"
                              onClick={() => setEditedPhoto('')}
                              className="absolute top-1 right-1 w-6 h-6 rounded bg-white/90 grid place-items-center text-danger hover:bg-white cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <label className="flex items-center justify-center gap-2 border border-dashed border-line rounded-lg py-2 px-3 cursor-pointer hover:border-brand-400 hover:bg-brand-50/40 transition">
                            <ImagePlus className="w-4 h-4 text-muted" />
                            <span className="text-[11px] font-semibold text-muted">{t('uploadPhoto')}</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) handleDraftPhotoUpload(msg.id, f, true);
                              }}
                            />
                          </label>
                        )}
                      </div>
                      <label className="flex items-start gap-2 rounded-lg border border-line bg-surface p-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editedIsPublic}
                          onChange={(e) => setEditedIsPublic(e.target.checked)}
                          className="mt-0.5 w-3.5 h-3.5 accent-[#0D5C56]"
                        />
                        <span className="text-[10.5px] font-semibold text-ink flex items-center gap-1">
                          <Globe className="w-3 h-3 text-brand" /> {t('makePublic')}
                        </span>
                      </label>

                      <div className="pt-2 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingDraftId(null)}
                          className="py-1.5 px-3 rounded-lg bg-paper border border-line text-ink font-semibold text-[11px] cursor-pointer"
                        >
                          {copy.cancelBtn}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const selectedWard = meta.wards.find((w) => w.id === editedWardId);
                            const wardLabel = selectedWard
                              ? `${selectedWard.code} (${selectedWard[`name_${lang}` as 'name_en']})`
                              : '';
                            const combinedLocation = [
                              wardLabel,
                              editedAddress.trim(),
                              editedLandmark.trim(),
                            ]
                              .filter(Boolean)
                              .join(', ');
                            handleConfirmRegistration(msg.id, {
                              ...msg.structuredDraft!,
                              department_id: editedDepartmentId || msg.structuredDraft!.department_id,
                              department_name: editedDepartmentName || msg.structuredDraft!.department_name,
                              category: editedCategory || msg.structuredDraft!.category,
                              subcategory: editedSubcategory || msg.structuredDraft!.subcategory,
                              title: editedTitle.trim(),
                              ward_id: editedWardId,
                              address: editedAddress.trim(),
                              landmark: editedLandmark.trim(),
                              photo_url: editedPhoto || undefined,
                              is_public: editedIsPublic,
                              location_text: combinedLocation || editedLocation,
                              description: editedDescription.trim(),
                              urgency: editedUrgency as any,
                            });
                          }}
                          disabled={
                            isSubmittingTicket ||
                            editedTitle.trim().length < 6 ||
                            editedDescription.trim().length < 10 ||
                            editedAddress.trim().length < 3 ||
                            (!editedWardId && !editedLocation.trim())
                          }
                          className="flex-1 py-1.5 px-3 rounded-lg bg-ok hover:bg-brand text-white font-semibold text-[11px] shadow-xs flex items-center justify-center gap-1 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{copy.saveAndSubmitBtn}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                );
              })()}

              {/* Confirmed Official Ticket Success Card */}
              {msg.confirmedTicket && (
                <div className="mt-3 p-3.5 rounded-xl bg-ok-50 border border-ok/40 space-y-2.5 text-ink shadow-xs">
                  <div className="flex items-center gap-2 text-ok font-bold text-xs">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{copy.registeredTitle}</span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-surface border border-ok/30 flex items-center justify-between gap-2">
                    <div>
                      <span className="text-[10px] text-muted block">{copy.officialTokenLabel}</span>
                      <span className="font-mono font-bold text-sm text-ink">
                        {msg.confirmedTicket.complaint_id}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(msg.confirmedTicket!.complaint_id)}
                      className="p-1.5 rounded-lg hover:bg-ok-50 text-ok border border-ok/30 text-xs flex items-center gap-1 transition cursor-pointer"
                      title={copy.copyLabel}
                    >
                      {copiedToken === msg.confirmedTicket.complaint_id ? (
                        <Check className="w-3.5 h-3.5 text-ok" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {copiedToken === msg.confirmedTicket.complaint_id ? copy.copiedLabel : copy.copyLabel}
                      </span>
                    </button>
                  </div>

                  <div className="text-[11px] text-muted space-y-0.5">
                    <div>
                      {copy.deptRowPrefix}: <span className="text-ink font-medium">{msg.confirmedTicket.department}</span>
                    </div>
                    <div>
                      {copy.slaRowPrefix}:{' '}
                      <span className="text-ink font-medium">
                        {msg.confirmedTicket.sla_hours} {copy.hoursUnit}
                      </span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-ok/20 flex items-center gap-2">
                    <Link
                      href={`/citizen/complaints/${msg.confirmedTicket.complaint_id}`}
                      className="flex-1 text-center py-2 px-3 rounded-xl bg-ok hover:bg-brand text-white font-semibold text-[11px] flex items-center justify-center gap-1.5 shadow-xs transition"
                    >
                      <span>{copy.liveTrackingBtn}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Link>
                    <Link
                      href={`/citizen/complaints/${msg.confirmedTicket.complaint_id}/trace`}
                      className="py-2 px-3 rounded-xl bg-surface hover:bg-paper border border-ok/40 text-ink font-semibold text-[11px] flex items-center gap-1 transition"
                    >
                      <span>{copy.aiTraceBtn}</span>
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {/* Quick Reply Chips */}
            {msg.quickReplies && msg.quickReplies.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2 ml-1 max-w-[90%]">
                {msg.quickReplies
                  .filter(
                    (qr) =>
                      !msg.structuredDraft ||
                      isDraftSubmittable(msg.structuredDraft) ||
                      !/(?:confirm and submit|edit location|add photo|होय,\s*तक्रार दाखल करा|हाँ,\s*शिकायत दर्ज करें)/i.test(qr)
                  )
                  .map((qr, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSendMessage(qr)}
                    disabled={isSending}
                    className="text-[11px] px-2.5 py-1 rounded-full bg-surface hover:bg-brand-50 text-ink hover:text-brand border border-line hover:border-brand-400 font-medium transition shadow-2xs cursor-pointer"
                  >
                    {qr}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        {/* Clean Typing Indicator */}
        {isSending && (
          <div className="flex items-center gap-2.5 px-3.5 py-2.5 bg-surface rounded-2xl rounded-bl-sm border border-line text-muted text-xs w-fit shadow-xs">
            <span className="inline-flex items-center gap-1" aria-hidden="true">
              <span className="w-1.5 h-1.5 rounded-full bg-brand animate-bounce [animation-delay:-0.2s]" />
              <span className="w-1.5 h-1.5 rounded-full bg-brand animate-bounce [animation-delay:-0.1s]" />
              <span className="w-1.5 h-1.5 rounded-full bg-brand animate-bounce" />
            </span>
            <span>{copy.thinkingText}</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Suggested Input Chips Bar */}
      <div className="px-3 py-2 bg-paper-2 border-t border-line overflow-x-auto flex items-center gap-1.5 text-[11px] shrink-0">
        <span className="text-[10px] font-bold text-muted shrink-0">{copy.examplesLabel}</span>
        {copy.chips.map((chip, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => handleSendMessage(chip.text)}
            disabled={isSending}
            className="shrink-0 px-2.5 py-1 rounded-lg bg-surface hover:bg-brand-50 text-ink hover:text-brand border border-line text-[10.5px] font-medium transition whitespace-nowrap cursor-pointer"
          >
            {chip.label}
          </button>
        ))}
      </div>

      {/* Input Box & Voice Controls */}
      <div className="p-3 bg-surface border-t border-line shrink-0 space-y-2">
        {voiceError && (
          <div
            role="alert"
            data-testid="voice-error-banner"
            className="flex items-start justify-between gap-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-xs"
          >
            <span className="leading-snug">{voiceError}</span>
            <button
              type="button"
              onClick={() => setVoiceError('')}
              aria-label="Dismiss voice notice"
              className="text-[11px] font-bold underline shrink-0 cursor-pointer"
            >
              ×
            </button>
          </div>
        )}
        {isRecording && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-danger-50 border border-danger/30 text-danger text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-danger animate-pulse shrink-0" />
              <span className="font-semibold truncate">
                {mediaRecorderRef.current
                  ? `Listening (${Math.floor(recordingSeconds / 60)}:${String(recordingSeconds % 60).padStart(2, '0')}) · ${micLang === 'mr' ? 'मराठी' : micLang === 'hi' ? 'हिंदी' : micLang === 'en' ? 'EN' : 'Auto'}`
                  : copy.recordingText}
              </span>
            </div>
            <button
              type="button"
              onClick={toggleRecording}
              className="text-[10.5px] font-bold underline text-danger cursor-pointer shrink-0"
            >
              {mediaRecorderRef.current ? 'Stop & Transcribe' : copy.stopBtn}
            </button>
          </div>
        )}
        {isTranscribing && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-brand-50 border border-brand/20 text-brand text-xs font-semibold">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>
              {micLang === 'mr'
                ? 'मराठी आवाज अचूक रूपांतरित होत आहे...'
                : micLang === 'hi'
                  ? 'आवाज़ को सटीक टेक्स्ट में बदला जा रहा है...'
                  : 'Transcribing your voice accurately with AI...'}
            </span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-1 flex-wrap">
            <span className="text-[10px] font-bold text-muted uppercase tracking-wider mr-0.5">Mic:</span>
            {([
              { id: 'auto', label: 'Auto' },
              { id: 'mr', label: 'मराठी' },
              { id: 'hi', label: 'हिंदी' },
              { id: 'en', label: 'EN' },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={isRecording || isTranscribing}
                onClick={() => setMicLang(opt.id)}
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold border transition cursor-pointer disabled:opacity-50 ${
                  micLang === opt.id
                    ? 'bg-brand text-white border-brand'
                    : 'bg-paper-2 text-muted border-line hover:text-ink hover:border-brand/40'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {lastVoiceProvider && !isRecording && !isTranscribing && (
            <span className="text-[9.5px] font-semibold text-muted capitalize shrink-0">
              AI Voice ({lastVoiceProvider})
            </span>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSendMessage();
          }}
          className="flex items-end gap-2"
        >
          <button
            type="button"
            onClick={toggleRecording}
            disabled={isTranscribing || isSending}
            className={`p-2.5 rounded-xl border transition flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50 ${
              isRecording
                ? 'bg-danger text-white border-danger'
                : 'bg-paper-2 hover:bg-brand-50 text-ink hover:text-brand border-line'
            }`}
            title={copy.micTitle}
            aria-label={copy.micTitle}
          >
            {isTranscribing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isRecording ? (
              <MicOff className="w-4 h-4" />
            ) : (
              <Mic className="w-4 h-4" />
            )}
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (inputText.trim() && !isSending && !isTranscribing) {
                  handleSendMessage();
                }
              }
            }}
            placeholder={copy.placeholder}
            className="flex-1 min-h-[38px] max-h-[132px] resize-none overflow-y-auto text-xs leading-relaxed bg-paper-2 border border-line rounded-xl px-3 py-2.5 text-ink placeholder:text-muted font-medium break-words focus:bg-surface focus:ring-2 focus:ring-brand focus:border-brand focus:outline-none transition"
            disabled={isSending || isTranscribing}
          />

          <button
            type="submit"
            disabled={!inputText.trim() || isSending || isTranscribing}
            className="p-2.5 rounded-xl bg-brand hover:bg-brand-600 text-white font-semibold transition shrink-0 disabled:opacity-40 disabled:cursor-not-allowed shadow-xs cursor-pointer flex items-center justify-center"
            title={copy.sendTitle}
            aria-label={copy.sendTitle}
          >
            <Send className="w-4 h-4" />
          </button>
        </form>

        <div className="flex items-center justify-between text-[10px] text-muted px-1">
          <span>{copy.footerLeft}</span>
          <span>{copy.footerRight}</span>
        </div>
      </div>
    </div>
  );
}
