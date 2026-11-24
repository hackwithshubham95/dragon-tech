// JanSahayak AI - Conversational Intake & Multi-Turn Citizen Chatbot API
// Handles Voice & Text input in Marathi, Hindi, and English.
// Performs intent detection: Grievance Lodging, Token Tracking, or Civic Inquiries.
// Extracts structured payload and enforces Citizen Confirmation Gate before submission.

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { CaseOrchestrator } from '@/lib/services/case-orchestrator';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      message = '',
      conversationHistory = [] as ChatMessage[],
      language = 'mr',
      location = '',
    } = body;

    const trimmed = (message || '').trim();
    if (!trimmed) {
      return NextResponse.json({ error: 'Message cannot be empty' }, { status: 400 });
    }

    const lower = trimmed.toLowerCase();

    // 1. INTENT A: Grievance Token Status Tracking
    // Checks for token patterns like MH-MC-2026-XXXXX, GRV-XXXXX, or tracking phrases
    const tokenMatch = trimmed.match(/(?:MH-MC-\d{4}-[A-Za-z0-9-]+|GRV-\d{5})/i);
    const isTrackIntent =
      tokenMatch ||
      /(?:track|status|token|तपासा|स्थिती|स्टेटस|ट्रॅक|अपडेट)\s*([A-Za-z0-9-]+)?/i.test(lower);

    if (tokenMatch || (isTrackIntent && tokenMatch)) {
      const searchToken = tokenMatch ? tokenMatch[0].toUpperCase() : '';
      let complaint = null;
      let isHistorical = false;

      if (searchToken) {
        complaint = await prisma.complaint.findFirst({
          where: {
            OR: [
              { complaint_id: searchToken },
              { id: searchToken.toLowerCase() },
            ],
          },
          include: {
            department: true,
            status_history: { orderBy: { created_at: 'desc' }, take: 3 },
            assignments: {
              include: { assigned_to: true },
              orderBy: { created_at: 'desc' },
              take: 1,
            },
          },
        });

        // Also check in historical synthetic archive if not in active table
        if (!complaint) {
          const hist = await prisma.mockGrievanceHistory.findFirst({
            where: { grievance_id: searchToken },
            include: { department_directory: true },
          });
          if (hist) {
            isHistorical = true;
            complaint = {
              id: hist.grievance_id,
              complaint_id: hist.grievance_id,
              description: hist.complaint_text,
              location: hist.broad_location_locality || 'Municipal Ward Area',
              status: hist.status || 'RESOLVED',
              urgency: hist.priority || 'MEDIUM',
              department: { name: hist.department_directory?.department_name || 'Municipal Administration' },
              created_at: hist.created_at,
            } as any;
          }
        }
      }

      if (complaint) {
        const assignedOfficer = complaint.assignments?.[0]?.assigned_to?.name || 'Municipal Engineer (नियुक्त अधिकारी)';
        const deptName = complaint.department?.name || 'Municipal Administration';

        let reply = '';
        if (language === 'hi') {
          reply = `🔍 **शिकायत स्थिति अपडेट** (टोकन: \`${complaint.complaint_id}\`):\n\n` +
            `• **वर्तमान स्थिति:** **${complaint.status}**\n` +
            `• **विभाग:** ${deptName}\n` +
            `• **स्थान:** ${complaint.location}\n` +
            `• **नियुक्त अधिकारी:** ${assignedOfficer}\n\n` +
            `आप इस शिकायत का पूरा निर्णय ट्रेस (Decision Trace) और फील्ड निरीक्षण रिपोर्ट देख सकते हैं।`;
        } else if (language === 'en') {
          reply = `🔍 **Grievance Status Update** (Token: \`${complaint.complaint_id}\`):\n\n` +
            `• **Current Status:** **${complaint.status}**\n` +
            `• **Department:** ${deptName}\n` +
            `• **Location:** ${complaint.location}\n` +
            `• **Assigned Official:** ${assignedOfficer}\n\n` +
            `You can inspect the complete timeline, field evidence, and AI decision trace for this ticket.`;
        } else {
          // Default Marathi
          reply = `🔍 **तक्रार स्थिती तपशील** (टोकन: \`${complaint.complaint_id}\`):\n\n` +
            `• **सद्यस्थिती:** **${complaint.status}**\n` +
            `• **संबंधित विभाग:** ${deptName}\n` +
            `• **स्थळ:** ${complaint.location}\n` +
            `• **नियुक्त अधिकारी:** ${assignedOfficer}\n\n` +
            `आपण या तक्रारीचा संपूर्ण टाइमलाइन आणि फील्ड पाहणी अहवाल तपासू शकता.`;
        }

        return NextResponse.json({
          reply,
          intent: 'TRACK_GRIEVANCE',
          trackedComplaint: {
            id: complaint.id,
            complaint_id: complaint.complaint_id,
            status: complaint.status,
            department: deptName,
            location: complaint.location,
            isHistorical,
          },
          quickReplies: [
            language === 'en' ? 'Lodge new grievance' : 'नवीन तक्रार नोंदवा',
            language === 'en' ? 'Check another token' : 'दुसरे टोकन तपासा',
          ],
        });
      }
    }

    // 2. INTENT B: General Greetings & FAQs
    const isGreeting = /^(?:hello|hi|hey|namaste|नमस्कार|प्रणाम|good morning|help|मदत)\b/i.test(trimmed);
    if (isGreeting && trimmed.split(/\s+/).length <= 3) {
      const greetingReply =
        language === 'hi'
          ? 'नमस्ते! मैं **जनसहाय्यक AI** हूँ। 🏛️\n\nआप अपनी नागरिक समस्या (जैसे कचरा, पानी की आपूर्ति, सड़क पर गड्ढे, स्ट्रीटलाइट) यहाँ बोलकर या लिखकर बता सकते हैं।\n\nआप नीचे दिए गए विकल्पों में से चुन सकते हैं या अपनी शिकायत विस्तार से लिख सकते हैं:'
          : language === 'en'
          ? 'Hello! I am **JanSahayak AI Assistant**. 🏛️\n\nYou can lodge any municipal civic grievance (Solid Waste, Water Supply, PWD Roads, Streetlights, Sanitation) by voice or text in Marathi, Hindi, or English.\n\nHow can I help you today?'
          : 'नमस्कार! मी **जनसहाय्यक AI** सहाय्यक आहे. 🏛️\n\nआपण आपल्या वॉर्ड किंवा प्रभागातील नागरी समस्या (घनकचरा, पाणीपुरवठा, रस्त्यावरील खड्डे, पथदिवे, गटार) मराठीत बोलून किंवा टाईप करून सांगू शकता.\n\nमी त्वरित आपले निवेदन तयार करून संबंधित विभागाकडे दाखल करण्यात मदत करेन. सांगा, काय अडचण आहे?';

      return NextResponse.json({
        reply: greetingReply,
        intent: 'GREETING',
        quickReplies: [
          language === 'en' ? 'Garbage not collected' : 'कचरा उचलला नाही',
          language === 'en' ? 'Water supply leakage' : 'पिण्याच्या पाण्याची गळती',
          language === 'en' ? 'Road pothole repair' : 'रस्त्यावर मोठा खड्डा',
          language === 'en' ? 'Track existing token' : 'माझी तक्रार तपासा',
        ],
      });
    }

    // 3. INTENT C: Conversational Civic Grievance Intake
    // Combines previous conversational context if available to resolve missing location/details
    let fullContextText = trimmed;
    if (conversationHistory.length > 0) {
      const recentUserMessages = conversationHistory
        .filter((m: ChatMessage) => m.role === 'user')
        .slice(-2)
        .map((m: ChatMessage) => m.content);
      if (recentUserMessages.length > 0 && !recentUserMessages.includes(trimmed)) {
        fullContextText = `${recentUserMessages.join('. ')}. ${trimmed}`;
      }
    }

    // Execute Master Case Orchestrator AI Intake Analysis
    const analysisPackage = await CaseOrchestrator.analyzeIntake({
      text: fullContextText,
      language,
      location,
    });

    const { intake, policy, similarHistoricalCases, duplicateAnalysis } = analysisPackage;
    const slaDays = Math.max(1, Math.ceil((policy.default_sla_hours || 48) / 24));

    // Check if the citizen's complaint has enough detail or if clarification is needed
    const hasMissingLocation =
      intake.location_text.includes('Not specified') ||
      intake.missing_details.some((m) => m.toLowerCase().includes('landmark') || m.toLowerCase().includes('ward'));

    // Construct empathetic natural response
    let botReply = '';
    if (language === 'hi') {
      botReply = `मैंने आपकी समस्या का विश्लेषण कर लिया है। ✅\n\n` +
        `• **विभाग:** ${policy.department_name}\n` +
        `• **श्रेणी:** ${intake.category} (${intake.subcategory})\n` +
        `• **स्थान:** ${intake.location_text}\n` +
        `• **प्राथमिकता:** **${intake.urgency}** (अनुमानित निवारण समय: ${slaDays} दिन)\n\n` +
        `मैंने आपके लिए नीचे **नागरिक सत्यापन ड्राफ्ट (Confirmation Draft)** तैयार किया है। कृपया विवरण जांचें और अंतिम सबमिट बटन दबाएं।`;
    } else if (language === 'en') {
      botReply = `I have analyzed your grievance and extracted the structured municipal payload. ✅\n\n` +
        `• **Department:** ${policy.department_name}\n` +
        `• **Category:** ${intake.category} (${intake.subcategory})\n` +
        `• **Location:** ${intake.location_text}\n` +
        `• **Urgency:** **${intake.urgency}** (Est. SLA: ${slaDays} days)\n\n` +
        `Please review the **Citizen Confirmation Card** below and click **"Confirm & Register"** to officially lodge your ticket.`;
    } else {
      // Marathi default
      botReply = `मी आपल्या तक्रारीचे विश्लेषण केले असून अधिकृत तपशील तयार केला आहे. ✅\n\n` +
        `• **जबाबदार विभाग:** ${policy.department_name}\n` +
        `• **तक्रार प्रकार:** ${intake.category} (${intake.subcategory})\n` +
        `• **स्थळ:** ${intake.location_text}\n` +
        `• **तातडीची पातळी:** **${intake.urgency}** (अपेक्षित निवारण: ${slaDays} दिवस)\n\n` +
        `कृपया खालील **नागरिक पुष्टीकरण कार्ड (Citizen Confirmation Card)** तपासून **"तक्रार दाखल करा"** या बटनावर क्लिक करा.`;
    }

    if (hasMissingLocation && intake.clarification_questions && intake.clarification_questions.length > 0) {
      botReply += `\n\n💡 *टीप: ${intake.clarification_questions[0]}*`;
    }

    // Structured Draft Payload ready for the interactive Citizen Confirmation Gate
    const structuredDraft = {
      category: intake.category,
      subcategory: intake.subcategory,
      description: intake.description,
      location_text: intake.location_text,
      urgency: intake.urgency,
      department_id: policy.department_id,
      department_name: policy.department_name,
      sla_days: slaDays,
      sla_hours: policy.default_sla_hours,
      sensitive: policy.sensitive_case,
      identity_hidden: policy.identity_protection_required,
      auto_resolution_permitted: !policy.sensitive_case && policy.auto_routing_allowed,
      missing_details: intake.missing_details,
      similarHistoricalCount: similarHistoricalCases.length,
      duplicateCount: (duplicateAnalysis.matched_complaints || []).length,
      raw_text: trimmed,
      language,
    };

    return NextResponse.json({
      reply: botReply,
      intent: 'LODGE_GRIEVANCE',
      structuredDraft,
      quickReplies: [
        language === 'en' ? 'Confirm and submit' : 'होय, तक्रार दाखल करा',
        language === 'en' ? 'Edit location' : 'स्थळ बदला',
        language === 'en' ? 'Add photo evidence' : 'फोटो जोडा',
      ],
    });
  } catch (error: any) {
    console.error('AI Chatbot error:', error);
    return NextResponse.json(
      {
        error: error.message || 'Chatbot service error',
        reply: 'माफ करा, सेवा तात्पुरती व्यस्त आहे. कृपया पुन्हा प्रयत्न करा किंवा पारंपारिक फॉर्मद्वारे तक्रार नोंदवा.',
      },
      { status: 500 }
    );
  }
}
