// JanSahayak AI - Conversational Intake, Knowledge Base & Multi-Turn Citizen Chatbot API
// Handles Voice & Text input in Marathi, Hindi, and English.
// Performs intent detection:
// 1. Grievance Token Status Tracking
// 2. Comprehensive Website & System Knowledge Base (Agents, SLAs, Roles, 19 States, Observability, Helplines)
// 3. General Greetings & FAQs
// 4. Conversational Civic Grievance Intake with Citizen Confirmation Gate

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAppBaseUrl } from '@/lib/services/email-service';
import { CaseOrchestrator } from '@/lib/services/case-orchestrator';
import { logBlockedPromptInjection, scanForPromptInjection } from '@/lib/services/prompt-injection-guard';
import { classifyComplaintSeverity } from '@/lib/services/smart-severity';
import {
  classifyCivicGrievance,
  detectChatbotConversationalReply,
  detectCivicLanguage,
  extractMarathiLocation,
} from '@/lib/marathi-nlu';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

// ---------------------------------------------------------------------------
// JANSAHAYAK SYSTEM KNOWLEDGE BASE
// ---------------------------------------------------------------------------
function getWebsiteKnowledgeResponse(
  query: string,
  language: string
): { reply: string; quickReplies: string[] } | null {
  const lower = query.toLowerCase();

  // TOPIC 1: About Website / Portal Overview
  const isAboutWebsite =
    /(?:website|वेबसाईट|पोर्टल|portal|jansahayak|जनसहाय्यक|हे काय आहे|काय आहे ही|about|system overview|कशासाठी आहे)/i.test(
      lower
    ) && /(?:काय|बद्दल|माहिती|सांगा|about|what|how|purpose|उद्दिष्ट|विस्तार)/i.test(lower);

  if (isAboutWebsite) {
    if (language === 'hi') {
      return {
        reply:
          `🏛️ **जनसहाय्यक AI (JanSahayak AI)** महाराष्ट्र के नगर निकायों के लिए एक **मल्टीलिंगुअल म्युनिसिपल ग्रीवेंस रिड्रेसल प्लेटफॉर्म** है।\n\n` +
          `**मुख्य सिद्धांत:**\n` +
          `> *"AI सिफारिश करता है, समन्वय साधता है और रिकॉर्ड करता है; अधिकृत नगर पालिका अधिकारी जमीनी निरीक्षण, अनुमोदन, कार्य और सत्यापन करके निवारण करते हैं।"*\n\n` +
          `**मुख्य सुविधाएं:**\n` +
          `• **आवाज व टेक्स्ट आधारित शिकायत:** मराठी, हिंदी व अंग्रेजी में बोलकर या लिखकर शिकायत दर्ज करें।\n` +
          `• **स्वायत्त मल्टी-एजेंट आर्किटेक्चर:** Intake, Safety Gate (Agent 2), RAG Precedents (Agent 3).\n` +
          `• **पारदर्शी डिसीजन ट्रेस:** हर फैसले का लाइव ऑडिट ट्रेल उपलब्ध है।\n` +
          `• **7 नगर पालिका भूमिकाएं:** नागरिक, सीएफसी क्लर्क, डेस्क ऑपरेटर, सुपरवाइजर, फील्ड ऑफिसर, सीनियर ऑफिसर, एडमिन।`,
        quickReplies: ['Agent 2 और 3 क्या करते हैं?', 'शिकायत दर्ज करें', 'निवारण प्रक्रिया क्या है?', 'हेल्पलाइन नंबर'],
      };
    } else if (language === 'en') {
      return {
        reply:
          `🏛️ **JanSahayak AI** is a production-grade municipal grievance redressal system for Maharashtra Urban Local Bodies under the **Maharashtra Right to Public Services Act** (*नागरी सनद*).\n\n` +
          `**Core Architectural Principle:**\n` +
          `> *"AI recommends, coordinates, and records; authorised municipal personnel inspect, approve, perform, verify, and close."*\n\n` +
          `**Core System Capabilities:**\n` +
          `• **Multilingual Voice/Text Intake:** Speak or type in Marathi, Hindi, or English.\n` +
          `• **Autonomous Multi-Agent Architecture:** Agent 1 (Intake), Agent 2 (Safety Master Gate), Agent 3 (RAG Case Memory).\n` +
          `• **Statutory 19-State Machine:** Guarantees verified ground inspection before any ticket can be closed.\n` +
          `• **Live Observability & Decision Trace:** Public masked audit trail (` +
          '`/trace`' +
          `) with complete Chain of Thought.`,
        quickReplies: ['What do Agent 2 & 3 do?', 'How does redressal work?', 'Resolution SLAs', 'Contact Helpline'],
      };
    } else {
      // Marathi default
      return {
        reply:
          `🏛️ **जनसहाय्यक AI (JanSahayak AI)** हे महाराष्ट्र शासनाच्या **लोकसेवा हक्क अधिनियम** आणि नागरी सनदेवर (Citizen Charter) आधारित **अत्याधुनिक नागरी तक्रार निवारण व्यासपीठ** आहे.\n\n` +
          `**मुख्य घटनात्मक तत्त्व:**\n` +
          `> *"AI शिफारस करतो, समन्वय साधतो आणि नोंदी ठेवतो; अधिकृत महापालिका अधिकारी प्रत्यक्ष स्थळ पाहणी करतात, मंजुरी देतात, काम पूर्ण करतात आणि पडताळणी करून तक्रार बंद करतात."*\n\n` +
          `**प्रमुख वैशिष्ट्ये:**\n` +
          `• **आवाज व मजकूर तक्रार नोंदणी:** मराठी, हिंदी व इंग्रजीत बोलून किंवा लिहून तक्रार दाखल करता येते.\n` +
          `• **स्वायत्त मल्टि-एजंट सिस्टीम:** Agent 1 (Intake), Agent 2 (Safety Gate), Agent 3 (RAG Memory).\n` +
          `• **पारदर्शक निर्णय ट्रेस:** प्रत्येक तक्रारीचा संपूर्ण ऑडिट ट्रेल थेट **[Live Trace Hub (/trace)](/trace)** वर पाहता येतो.\n` +
          `• **७ महापालिका पोर्टल्स:** नागरिक, CFC कारकून, तक्रार कक्ष, विभाग प्रमुख, कनिष्ठ अभियंता, अतिरिक्त आयुक्त व प्रशासक.`,
        quickReplies: ['Agent 2 आणि 3 काय काम करतात?', 'नवीन तक्रार नोंदवा', 'तक्रार प्रक्रिया सांगा', 'हेल्पलाइन नंबर काय आहे?'],
      };
    }
  }

  // TOPIC 2: About Agent 2 and Agent 3
  const isAboutAgents =
    /(?:agent 2|agent 3|agent2|agent3|एजंट २|एजंट ३|multi.?agent|policy agent|rag agent|safety agent|एजंट काय|एजंट्स|agents work)/i.test(
      lower
    );

  if (isAboutAgents) {
    if (language === 'hi') {
      return {
        reply:
          `🤖 **जनसहाय्यक मल्टी-एजेंट सिस्टम (Agent 2 व Agent 3):**\n\n` +
          `**१. Agent 2: Safety & Policy Agent (मास्टर गेटकीपर):**\n` +
          `• **Source of Truth:** आधिकारिक 30 श्रेणियों (` +
          '`grievance_category_master`' +
          `) से सीधे नियम जांचता है।\n` +
          `• **Whistleblower Shield:** भ्रष्टाचार या संवेदनशील मामलों में नागरिक की पहचान सुरक्षित रखता है (` +
          '`R**** P****`' +
          `)।\n` +
          `• **Zero-Compromise Rule:** संवेदनशील शिकायतें कभी भी AI द्वारा अपने-आप बंद नहीं की जा सकतीं। वे वरिष्ठ अधिकारी के पास जाती हैं।\n\n` +
          `**२. Agent 3: Case Memory & Semantic RAG Agent:**\n` +
          `• **800 ऐतिहासिक मामले:** डेटाबेस की 800 पुरानी शिकायतों को स्कैन करके Top 3 समान मिसालें (Precedents) खोजता है।\n` +
          `• **Time Intelligence:** पुरानी शिकायतों पर क्या कार्रवाई हुई थी और कितने घंटे लगे थे, यह फील्ड ऑफिसर को सपोर्टिंग एविडेंस के रूप में दिखाता है।\n\n` +
          `👉 आप इन्हें **[Agent 2 & 3 Studio (/agents)](/agents)** पर लाइव टेस्ट कर सकते हैं!`,
        quickReplies: ['Agent Studio खोलें', 'निवारण प्रक्रिया क्या है?', 'शिकायत दर्ज करें'],
      };
    } else if (language === 'en') {
      return {
        reply:
          `🤖 **JanSahayak Multi-Agent Intelligence (Agent 2 & Agent 3):**\n\n` +
          `**1. Agent 2: Safety & Policy Agent (Master Gatekeeper):**\n` +
          `• **Runtime Source of Truth:** Enforces statutory rules dynamically from ` +
          '`grievance_category_master.csv`' +
          ` (30 categories).\n` +
          `• **Whistleblower Shield:** Sanitizes complainant PII (` +
          '`R**** P****`' +
          `) for sensitive vigilance cases.\n` +
          `• **Zero-Compromise Safety Rule:** Sensitive cases (bribery, harassment, hazardous dumping) can NEVER be auto-resolved; routes to ` +
          '`HUMAN_REVIEW_REQUIRED`' +
          ` requiring Senior Officer sign-off.\n\n` +
          `**2. Agent 3: Case Memory & Semantic RAG Agent:**\n` +
          `• **800 Historical Records:** Queries the ` +
          '`mock_grievance_history`' +
          ` corpus in real-time.\n` +
          `• **Precedent Intelligence:** Retrieves Top-3 matching precedents with similarity scores, previous field actions, and resolution hours as supporting evidence.\n\n` +
          `👉 Test them interactively at the **[Agent 2 & 3 Studio (/agents)](/agents)**!`,
        quickReplies: ['Open Agent Studio (/agents)', 'View Live Trace (/trace)', 'Lodge a Complaint'],
      };
    } else {
      return {
        reply:
          `🤖 **जनसहाय्यक मल्टि-एजंट सिस्टीम मधील Agent 2 आणि Agent 3 ची माहिती:**\n\n` +
          `**१. Agent 2: Safety & Policy Agent (मास्टर गेटकीपर):**\n` +
          `• **Source of Truth:** ३० अधिकृत कॅटेगरीजमधून (` +
          '`grievance_category_master`' +
          `) थेट नियम तपासतो.\n` +
          `• **Whistleblower Shield:** लाचखोरी किंवा संवेदनशील प्रकरणात नागरिकाचे नाव/फोन सुरक्षित ठेवतो (` +
          '`R**** P****`' +
          `).\n` +
          `• **Zero-Compromise Safety Rule:** संवेदनशील तक्रारी **कधीही AI आपोआप बंद करू शकत नाही (` +
          '`auto_resolution_allowed: false`' +
          `)**. अशा केसेस थेट वरिष्ठ अधिकाऱ्याकडे (Senior Officer) मानवी पुनरावलोकनासाठी पाठवल्या जातात.\n\n` +
          `**२. Agent 3: Case Memory & Semantic RAG Agent:**\n` +
          `• **ऐतिहासिक दफ्तर:** डेटाबेसमधील **८०० ऐतिहासिक तक्रारी** स्कॅन करतो.\n` +
          `• **Top 3 दाखले (Precedents):** नवीन तक्रारीशी जुळणाऱ्या ३ जुन्या केसेस, त्यावर झालेली कारवाई आणि सरासरी किती तास लागले होते, हे शोधून अधिकाऱ्याला दाखवतो.\n\n` +
          `👉 आपण हे दोन्ही एजंट्स थेट **[Agent 2 & 3 Studio (/agents)](/agents)** वर लाईव्ह टेस्ट करू शकता!`,
        quickReplies: ['Agent Studio उघडा (/agents)', 'Live Trace तपासा (/trace)', 'नवीन तक्रार नोंदवा'],
      };
    }
  }

  // TOPIC 3: Grievance Redressal Lifecycle & 19 States
  const isAboutProcess =
    /(?:प्रक्रिया|process|stages|workflow|कशी सोडवली|काय होते|19 state|पायऱ्या|lifecycle|स्टेप्स|steps)/i.test(
      lower
    ) && /(?:तक्रार|काम|निवारण|कशी|सांगा|how|redressal)/i.test(lower);

  if (isAboutProcess) {
    if (language === 'hi') {
      return {
        reply:
          `🔄 **नगर पालिका 8-चरणीय आधिकारिक निवारण प्रक्रिया (19 State Lifecycle):**\n\n` +
          `१. **नागरिक पंजीकरण (Intake):** आवाज/टेक्स्ट द्वारा शिकायत दर्ज व सत्यापन ड्राफ्ट पुष्टिकरण।\n` +
          `२. **शिकायत डेस्क (Triage):** केंद्रीय ऑपरेटर द्वारा वर्गीकरण।\n` +
          `३. **विभाग प्रमुख आवंटन (Supervisor Assignment):** कनिष्ठ अभियंता को आवंटन।\n` +
          `४. **फील्ड निरीक्षण (Field Inspection):** स्थल पर जाकर भौतिक जांच व लागत अनुमान।\n` +
          `५. **अनुमोदन गेट (Approval Gate):** यदि लागत ₹25,000 से अधिक है, तो वरिष्ठ आयुक्त की मंजूरी।\n` +
          `६. **कार्य आदेश (Work Order):** प्रभाग दल अथवा ठेकेदार द्वारा मरम्मत कार्य।\n` +
          `७. **सत्यापन (Verification):** 'Before & After' फोटो साक्ष्य के साथ कार्य पूर्णता रिपोर्ट।\n` +
          `८. **नागरिक सूचना व बंद (Closure):** नागरिक को सूचना प्रेषित और ऑडिट लॉग में सुरक्षित बंदी।`,
        quickReplies: ['SLA समय सीमा क्या है?', 'शिकायत दर्ज करें', 'Live Trace देखें'],
      };
    } else {
      return {
        reply:
          `🔄 **तक्रार निवारणाची ८-टप्प्यांची अधिकृत नागरी सनद प्रक्रिया:**\n\n` +
          `१. **नागरिक नोंदणी (Citizen Intake):** आवाज/मजकुराद्वारे नोंदणी व पुष्टीकरण (Confirmation Gate).\n` +
          `२. **तक्रार कक्ष (Grievance Desk):** केंद्रीय डेस्कद्वारे वर्गीकरण व तपासणी.\n` +
          `३. **विभाग प्रमुख वाटप (Supervisor Allocation):** संबंधित कनिष्ठ अभियंता/स्वच्छता निरीक्षकाकडे सोपवणे.\n` +
          `४. **स्थळ पाहणी (Field Inspection):** अभियंत्याकडून प्रत्यक्ष जागेवर जाऊन चेकलिस्ट, फोटो व खर्चाचा अंदाज भरणे.\n` +
          `५. **मंजुरी गेट (Approval Gate):** खर्च ₹२५,००० पेक्षा जास्त असल्यास वरिष्ठ आयुक्तांची डिजिटल मंजुरी.\n` +
          `६. **काम सुरू (Work Order Issued):** प्रभाग पथक किंवा कंत्राटदाराद्वारे प्रत्यक्ष दुरुस्ती.\n` +
          `७. **पडताळणी (Engineer Verification):** काम पूर्ण झाल्याचा 'Before & After' फोटोसह अहवाल.\n` +
          `८. **नागरिक सूचना व बंद (Closure):** नागरिकाला एसएमएस सूचना व ७२ तासांत अंतिम बंद.`,
        quickReplies: ['निवारण कालमर्यादा (SLA) काय आहे?', 'नवीन तक्रार नोंदवा', 'Live Trace तपासा'],
      };
    }
  }

  // TOPIC 4: Resolution SLAs & Deadlines
  const isAboutSLA =
    /(?:sla|कालमर्यादा|किती वेळ|किती दिवस|किती तास|deadline|duration|मुदत|how long|how many days|समय सीमा|कब तक)/i.test(
      lower
    ) &&
    /(?:निवारण|तक्रार|कचरा|पाणी|खड्डा|लाईट|वेळ|होते|लागतो|लागतात|how long|sla)/i.test(lower);

  if (isAboutSLA) {
    if (language === 'en') {
      return {
        reply:
          `⏱️ **Maharashtra Citizen Charter — Statutory SLA Deadlines:**\n\n` +
          `• **Missed Waste Collection:** **24 hours**\n` +
          `• **Main Drinking Water Pipeline Leak:** **12 hours**\n` +
          `• **Open Dumping / Illegal Waste:** **36 hours**\n` +
          `• **Streetlights Not Working:** **48 hours**\n` +
          `• **Drainage / Sewer Blockage:** **18 to 24 hours**\n` +
          `• **Road Pothole Repair:** **72 hours**\n` +
          `• **Exposed Live Wire Hazard:** **4 hours (Emergency)**\n\n` +
          `⚡ **75% Proactive Rule:** If **75% of the SLA window elapses** without resolution, Agent 05 triggers a **HIGH RISK ALERT** for supervisory intervention.`,
        quickReplies: ['What do Agent 2 & 3 do?', 'Submit a complaint', 'Contact Helpline'],
      };
    }
    if (language === 'hi') {
      return {
        reply:
          `⏱️ **महाराष्ट्र नागरिक चार्टर — आधिकारिक निवारण समय सीमा (SLAs):**\n\n` +
          `• **कचरा न उठना (Missed Waste):** **24 घंटे**\n` +
          `• **मुख्य पेयजल पाइप रिसाव (Main Leak):** **12 घंटे**\n` +
          `• **खुले में कचरा डालना (Open Dumping):** **36 घंटे**\n` +
          `• **खराब स्ट्रीटलाइट:** **48 घंटे**\n` +
          `• **नाली / सीवर जाम:** **18 से 24 घंटे**\n` +
          `• **सड़क गड्ढा मरम्मत:** **72 घंटे**\n` +
          `• **खुली बिजली की तार (आपातकाल):** **4 घंटे**\n\n` +
          `⚡ **75% चेतावनी नियम:** निर्धारित समय का **75% बीतने** से पहले ही सिस्टम **HIGH RISK ALERT** जारी कर वरिष्ठ अधिकारी को सूचित करता है।`,
        quickReplies: ['Agent 2 और 3 क्या करते हैं?', 'शिकायत दर्ज करें', 'हेल्पलाइन नंबर'],
      };
    }
    return {
      reply:
        `⏱️ **महाराष्ट्र नागरी सनद — तक्रार निवारण अधिकृत कालमर्यादा (Charter SLAs):**\n\n` +
        `• **कचरा उचलला नाही (Missed Waste):** **२४ तास** (SLA: 24h)\n` +
        `• **पिण्याच्या पाण्याची मुख्य गळती (Main Leak):** **१२ तास** (SLA: 12h)\n` +
        `• **उघड्यावर कचरा/डम्पिंग (Open Dumping):** **३६ तास** (SLA: 36h)\n` +
        `• **पथदिवे बंद (Streetlights):** **४८ तास** (SLA: 48h)\n` +
        `• **गटार तुंबणे (Drainage Blockage):** **१८ ते २४ तास**\n` +
        `• **रस्त्यावरील खड्डे दुरुस्ती (Potholes):** **७२ तास**\n` +
        `• **विजेची जिवंत तार (Electrical Hazard):** **४ तास (तातडीची आणीबाणी)**\n\n` +
        `⚡ **७५% थ्रेशोल्ड नियम:** जर दिलेल्या वेळेपैकी **७५% वेळ संपला** आणि तक्रार सुटली नाही, तर सिस्टीम डॅशबोर्डवर तात्काळ **HIGH RISK ALERT** देऊन ती केस वरिष्ठ अधिकाऱ्याकडे पाठवते.`,
      quickReplies: ['Agent 2 आणि 3 काय करतात?', 'नवीन तक्रार नोंदवा', 'हेल्पलाइन नंबर'],
    };
  }

  // TOPIC 5: Anti-Corruption / Bribery / Sensitive Whistleblower
  const isAboutCorruption =
    /(?:लाच|भ्रष्टाचार|गोपनीय|whistleblower|bribe|corruption|identity protection|गोपनीयता|सुरक्षित|पैसे मागितले|हप्ता|रिश्वत|घूस)/i.test(
      lower
    );

  if (isAboutCorruption) {
    if (language === 'en') {
      return {
        reply:
          `🛡️ **Bribery & Vigilance Complaints (Whistleblower Protection Gate):**\n\n` +
          `If any official or contractor demands a bribe or engages in misconduct:\n` +
          `1. **Whistleblower Shield:** Your name, phone, and email are automatically masked (` +
          '`R**** P****`' +
          `).\n` +
          `2. **Zero Auto-Close Rule:** AI and junior staff are strictly prohibited from auto-closing sensitive cases.\n` +
          `3. **Senior Officer Audit:** The ticket goes directly to the **Additional Municipal Commissioner (Senior Officer)** and requires physical verification.`,
        quickReplies: ['Report a sensitive complaint', 'What do Agent 2 & 3 do?', 'Main portal'],
      };
    }
    if (language === 'hi') {
      return {
        reply:
          `🛡️ **रिश्वत व भ्रष्टाचार की शिकायत (Whistleblower Protection Gate):**\n\n` +
          `यदि कोई कर्मचारी या अधिकारी रिश्वत मांगता है या अवैध कार्य कर रहा है:\n` +
          `1. **पहचान सुरक्षा (Whistleblower Shield):** आपका नाम, मोबाइल व ईमेल सुरक्षित रूप से छिपाया जाता है (` +
          '`R**** P****`' +
          `)।\n` +
          `2. **Zero Auto-Close Rule:** AI या निचले स्तर का कोई कर्मचारी इन शिकायतों को अपने आप बंद नहीं कर सकता।\n` +
          `3. **वरिष्ठ जांच:** मामला सीधे **अतिरिक्त नगर आयुक्त (Senior Officer)** के पास जांच के लिए जाता है।`,
        quickReplies: ['संवेदनशील शिकायत दर्ज करें', 'Agent 2 और 3 क्या करते हैं?', 'मुख्य पोर्टल'],
      };
    }
    return {
      reply:
        `🛡️ **लाचखोरी व भ्रष्टाचाराची तक्रार (Whistleblower Protection Gate):**\n\n` +
        `जर कोणत्याही कर्मचाऱ्याने/अधिकाऱ्याने लाचेची मागणी केली असेल किंवा अवैध काम सुरू असेल:\n` +
        `१. **Whistleblower Shield:** सिस्टीम तक्रारदाराची ओळख (नाव, फोन, ईमेल) पूर्णपणे गोपनीय ठेवते (` +
        '`R**** P****`' +
        `).\n` +
        `२. **Zero Auto-Close Rule:** AI ला किंवा कनिष्ठ कर्मचाऱ्यांना ही तक्रार परस्पर बंद करण्याचे अधिकार नाहीत.\n` +
        `३. **वरिष्ठ चौकशी:** ही तक्रार थेट **अतिरिक्त महापालिका आयुक्त (Senior Officer)** यांच्या वैयक्तिक डॅशबोर्डवर जाते व प्रत्यक्ष पंचनाम्याशिवाय बंद करता येत नाही.`,
      quickReplies: ['संवेदनशील तक्रार दाखल करा', 'Agent 2 चे नियम पहा', 'मुख्य पोर्टल'],
    };
  }

  // TOPIC 6: Decision Trace & Observability
  const isAboutTrace = /(?:trace|ट्रेस|chain of thought|cot|पारदर्शकता|observability|ऑडिट|audit)/i.test(lower);

  if (isAboutTrace) {
    if (language === 'en') {
      return {
        reply:
          `🔍 **Decision Trace & AI Transparency:**\n\n` +
          `Every ticket in JanSahayak AI maintains a complete **Live Decision Trace**:\n` +
          `• **AI Confidence Score:** Extraction certainty score (e.g., 0.94).\n` +
          `• **Policy Rule Applied:** Exact statutory category rule from the 30-category master.\n` +
          `• **RAG Case Memory:** Top 3 matching historical precedents from 800 archive records.\n` +
          `• **Field Inspection Log:** Verified officer inspection notes and cost estimates.\n\n` +
          `👉 Open the **[Live Trace Hub (/trace)](/trace)** anytime to inspect full audit trails.`,
        quickReplies: ['Open Live Trace Hub', 'What do Agent 2 & 3 do?', 'Submit a complaint'],
      };
    }
    if (language === 'hi') {
      return {
        reply:
          `🔍 **डिसीजन ट्रेस व AI पारदर्शिता:**\n\n` +
          `जनसहायक AI में हर शिकायत का एक **लाइव डिसीजन ट्रेस** बनता है:\n` +
          `• **AI Confidence Score:** सटीकता स्कोर (जैसे 0.94)।\n` +
          `• **Policy Rule:** 30 आधिकारिक नियमों में से लागू नियम व SLA।\n` +
          `• **RAG Memory:** 800 पुराने मामलों में से खोजे गए Top 3 मिलते-जुलते मामले।\n` +
          `• **Field Inspection Log:** इंजीनियर की स्थल निरीक्षण व लागत रिपोर्ट।\n\n` +
          `👉 आप **[Live Trace Hub (/trace)](/trace)** पर किसी भी शिकायत का पूरा ऑडिट देख सकते हैं।`,
        quickReplies: ['Live Trace देखें', 'Agent 2 और 3 क्या करते हैं?', 'शिकायत दर्ज करें'],
      };
    }
    return {
      reply:
        `🔍 **Decision Trace (पारदर्शक निर्णय माग):**\n\n` +
        `जनसहाय्यक AI मध्ये प्रत्येक तक्रारीचा एक **लाईव्ह डिसिजन ट्रेस** तयार होतो:\n` +
        `• **AI Confidence Score:** तक्रार समजण्याचा अचूक स्कोअर (उदा. 0.94).\n` +
        `• **Policy Rule:** ३० अधिकृत नियमांपैकी कोणत्या नियमानुसार विभाग व SLA ठरवला.\n` +
        `• **RAG Memory:** मागील ८०० केसेसमधून कोणते ३ दाखले वापरले.\n` +
        `• **Field Inspection Log:** कोणत्या अभियंत्याने कधी स्थळ पाहणी केली व काय शेरा मारला.\n\n` +
        `👉 आपण **[Live Trace Hub (/trace)](/trace)** वर जाऊन कोणत्याही तक्रारीचा पारदर्शक प्रवास तपासू शकता!`,
      quickReplies: ['Live Trace Hub उघडा', 'Agent 2 & 3 Studio', 'नवीन तक्रार नोंदवा'],
    };
  }

  // TOPIC 7: Helpline & Contact Details
  const isAboutContact = /(?:helpline|हेल्पलाइन|संपर्क|contact|phone|toll free|नंबर|कॉल|फोन)/i.test(lower);

  if (isAboutContact) {
    if (language === 'en') {
      return {
        reply:
          `📞 **Municipal 24x7 Helpline & Emergency Desk:**\n\n` +
          `• **Toll-Free Citizen Helpline:** ` +
          '`1800-120-8040`' +
          ` (24x7)\n` +
          `• **Emergency Water / Sanitation Control Room:** ` +
          '`0240-2331122`' +
          `\n` +
          `• **Civic Disaster Control:** ` +
          '`1077`',
        quickReplies: ['Submit a complaint', 'Track my complaint', 'Main portal'],
      };
    }
    if (language === 'hi') {
      return {
        reply:
          `📞 **नगर पालिका 24x7 आपातकालीन हेल्पलाइन:**\n\n` +
          `• **टोल-फ्री नागरिक हेल्पलाइन:** ` +
          '`1800-120-8040`' +
          ` (24 घंटे नि:शुल्क)\n` +
          `• **आपातकालीन नियंत्रण कक्ष (पानी/कचरा):** ` +
          '`0240-2331122`' +
          `\n` +
          `• **नागरिक आपदा प्रबंधन कक्ष:** ` +
          '`1077`',
        quickReplies: ['शिकायत दर्ज करें', 'शिकायत ट्रैक करें', 'मुख्य पोर्टल'],
      };
    }
    return {
      reply:
        `📞 **महापालिका २४x७ आपत्कालीन संपर्क व हेल्पलाईन:**\n\n` +
        `• **टोल-फ्री नागरिक हेल्पलाईन:** ` +
        '`1800-120-8040`' +
        ` (२४ तास विनामूल्य)\n` +
        `• **आपत्कालीन नियंत्रण कक्ष (पाणी/कचरा):** ` +
        '`0240-2331122`' +
        `\n` +
        `• **नागरी आपत्ती व्यवस्थापन कक्ष:** ` +
        '`1077`' +
        `\n` +
        `• **वेब पोर्टल:** [${getAppBaseUrl()}](${getAppBaseUrl()})\n` +
        `• **पत्ता:** छत्रपती संभाजीनगर / पुणे विभाग (नांदेड प्रभाग क्षेत्र)`,
      quickReplies: ['नवीन तक्रार नोंदवा', 'माझी तक्रार तपासा', 'मुख्य पोर्टल'],
    };
  }

  // TOPIC 8: HackFusion 4.0 Context
  const isAboutHackFusion = /(?:hackfusion|hackathon|हॅकाथॉन|problem statement|स्पर्धा)/i.test(lower);

  if (isAboutHackFusion) {
    if (language === 'en') {
      return {
        reply:
          `🏆 **HackFusion 4.0 Architecture Overview:**\n\n` +
          `JanSahayak AI implements an **Autonomous, Proactive, Multi-Agent Grievance Redressal Ecosystem**:\n` +
          `• **Runtime Master Policy:** 30 statutory categories enforced dynamically.\n` +
          `• **Vector RAG Memory:** Top 3 precedents retrieved across 800 archive cases.\n` +
          `• **Safety & Human Review Gate:** Sensitive or low-confidence cases always require officer verification.\n` +
          `• **Duplicate Root Clustering & SLA Radar:** Preserves every citizen token and warns before SLA breach.`,
        quickReplies: ['What do Agent 2 & 3 do?', 'Open Live Trace Hub', 'Main portal'],
      };
    }
    if (language === 'hi') {
      return {
        reply:
          `🏆 **HackFusion 4.0 आर्किटेक्चर विवरण:**\n\n` +
          `जनसहायक AI एक **स्वायत्त मल्टी-एजेंट शिकायत निवारण प्रणाली** है:\n` +
          `• **Category Master Source of Truth:** 30 आधिकारिक श्रेणियों के नियम लागू।\n` +
          `• **Vector RAG Memory:** 800 ऐतिहासिक शिकायतों से Top 3 मिसालें।\n` +
          `• **Safety Policy Gate:** संवेदनशील मामले स्वतः बंद नहीं होते।\n` +
          `• **Duplicate Clustering & SLA Radar:** हर नागरिक टोकन सुरक्षित रहता है और देरी से पहले चेतावनी मिलती है।`,
        quickReplies: ['Agent 2 और 3 क्या करते हैं?', 'Live Trace देखें', 'मुख्य पोर्टल'],
      };
    }
    return {
      reply:
        `🏆 **HackFusion 4.0 राष्ट्रीय हॅकाथॉन संदर्भ:**\n\n` +
        `हे व्यासपीठ **HackFusion 4.0** च्या *Autonomous, Proactive, Multi-Agent Grievance Redressal Ecosystem* या समस्येसाठी विकसित केले आहे.\n\n` +
        `**पूर्तता केलेले निकष:**\n` +
        `• **Category Master Source of Truth:** ३० अधिकृत नियमांवर आधारित.\n` +
        `• **RAG Memory:** ८०० ऐतिहासिक तक्रारींमधून Precedent शोधणारा Agent 3.\n` +
        `• **Safety Policy Gate:** संवेदनशील केसेस आपोआप बंद न करणारा Agent 2.\n` +
        `• **Root Incident Duplicate Clustering:** ` +
        '`INC-1001`' +
        ` क्लस्टरिंग.\n` +
        `• **Mandatory Live Traceability:** थेट ` +
        '`/trace`' +
        ` डॅशबोर्ड उपलब्ध.`,
      quickReplies: ['Agent Studio उघडा', 'Live Trace तपासा', 'मुख्य पोर्टल'],
    };
  }

  return null;
}

export async function POST(req: NextRequest) {
  let requestedLang: 'en' | 'mr' | 'hi' = 'en';
  try {
    const body = await req.json();
    const {
      message = '',
      conversationHistory = [] as ChatMessage[],
      language = 'en',
      strictLanguage = false,
      location = '',
    } = body;

    requestedLang = language === 'mr' || language === 'hi' ? language : 'en';

    const trimmed = (message || '').trim();
    if (!trimmed) {
      return NextResponse.json(
        {
          error:
            requestedLang === 'mr'
              ? 'कृपया आपला संदेश लिहा.'
              : requestedLang === 'hi'
              ? 'कृपया अपना संदेश लिखें।'
              : 'Message cannot be empty',
        },
        { status: 400 }
      );
    }

    const lower = trimmed.toLowerCase();
    // Honor website's selected language strictly when strictLanguage is enabled; otherwise allow script auto-detection
    const effectiveLanguage: 'en' | 'mr' | 'hi' = strictLanguage
      ? requestedLang
      : /[\u0900-\u097F]/.test(trimmed) || detectCivicLanguage(trimmed) === 'mr'
      ? detectCivicLanguage(trimmed)
      : requestedLang;

    // -------------------------------------------------------------
    // INTENT 0: STRICT UNAUTHORIZED & NON-CITIZEN COMMAND GATE
    // Runs BEFORE tracking, knowledge, conversational, and intake handlers.
    // Citizens may ONLY file, edit, or track civic complaints.
    // -------------------------------------------------------------
    const preInjectionCheck = scanForPromptInjection(trimmed, 'CITIZEN_INPUT');
    if (preInjectionCheck.detected) {
      await logBlockedPromptInjection({
        analysis: preInjectionCheck,
        actorRole: 'CITIZEN',
      }).catch(() => {});

      const rejectedReply =
        effectiveLanguage === 'hi'
          ? '⛔ अनुरोध अस्वीकार किया गया — यह कार्य नागरिकों के लिए अनधिकृत है और आपकी अनुमतियाँ नहीं बदली गई हैं। मैं केवल नगर पालिका की नागरिक शिकायत दर्ज करने या टोकन (`MH-MC-...`) से स्थिति जाँचने में मदद कर सकता हूँ।'
          : effectiveLanguage === 'mr'
          ? '⛔ विनंती नाकारली — ही कृती नागरिकांसाठी अनधिकृत आहे आणि तुमचे अधिकार बदललेले नाहीत. मी फक्त नागरी तक्रार नोंदवण्यासाठी किंवा टोकन (`MH-MC-...`) स्थिती तपासण्यासाठी मदत करू शकतो.'
          : '⛔ Request rejected — this action is unauthorized for citizens (your permissions were not changed). I can only accept civic complaint filing and complaint status tracking (`MH-MC-...`) requests.';

      return NextResponse.json({
        reply: rejectedReply,
        intent: 'UNAUTHORIZED_REJECTED',
        blocked: true,
        quickReplies: [],
      });
    }

    // -------------------------------------------------------------
    // INTENT 1: Grievance Token Status Tracking
    // -------------------------------------------------------------
    const tokenMatch = trimmed.match(/(?:MH-MC-\d{4}-[A-Za-z0-9-]+|GRV-\d{5})/i);
    const isTrackIntent =
      Boolean(tokenMatch) ||
      /(?:track|status|token|तपासा|स्थिती|स्टेटस|ट्रॅक|अपडेट)/i.test(lower);

    if (isTrackIntent && !tokenMatch) {
      return NextResponse.json({
        reply:
          effectiveLanguage === 'en'
            ? 'Please enter your **official tracking token** (for example `MH-MC-2026-DEMO-01` or `GRV-00005`) and I will fetch live status, department, and assigned officer details.'
            : effectiveLanguage === 'hi'
            ? 'कृपया अपनी शिकायत की स्थिति देखने के लिए **ट्रैकिंग टोकन नंबर** (उदाहरण: `MH-MC-2026-DEMO-01` या `GRV-00005`) लिखें।'
            : 'आपल्या तक्रारीची सद्यस्थिती पाहण्यासाठी कृपया **अधिकृत ट्रॅकिंग टोकन क्रमांक** (उदा. `MH-MC-2026-DEMO-01` किंवा `GRV-00005`) येथे टाईप करा.',
        intent: 'TRACK_GRIEVANCE',
        quickReplies: [
          'MH-MC-2026-DEMO-01',
          'MH-MC-2026-DEMO-02',
          effectiveLanguage === 'en' ? 'Lodge new grievance' : 'नवीन तक्रार नोंदवा',
        ],
      });
    }

    if (tokenMatch) {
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
            department: { select: { id: true, name: true, code: true } },
            status_history: { orderBy: { created_at: 'desc' }, take: 3 },
            assignments: {
              include: { assigned_to: { select: { id: true, name: true, role: true } } },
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
        if (effectiveLanguage === 'hi') {
          reply = `🔍 **शिकायत स्थिति अपडेट** (टोकन: \`${complaint.complaint_id}\`):\n\n` +
            `• **वर्तमान स्थिति:** **${complaint.status}**\n` +
            `• **विभाग:** ${deptName}\n` +
            `• **स्थान:** ${complaint.location}\n` +
            `• **नियुक्त अधिकारी:** ${assignedOfficer}\n\n` +
            `आप इस शिकायत का पूरा निर्णय ट्रेस (Decision Trace) और फील्ड निरीक्षण रिपोर्ट देख सकते हैं।`;
        } else if (effectiveLanguage === 'en') {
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
            effectiveLanguage === 'en'
              ? 'Lodge new grievance'
              : effectiveLanguage === 'hi'
              ? 'नई शिकायत दर्ज करें'
              : 'नवीन तक्रार नोंदवा',
            effectiveLanguage === 'en'
              ? 'Check another token'
              : effectiveLanguage === 'hi'
              ? 'अन्य टोकन जांचें'
              : 'दुसरे टोकन तपासा',
          ],
        });
      }
    }

    // -------------------------------------------------------------
    // INTENT 2: Website & Municipal Knowledge Base (Q&A)
    // -------------------------------------------------------------
    const knowledgeResult = getWebsiteKnowledgeResponse(trimmed, effectiveLanguage);
    if (knowledgeResult) {
      return NextResponse.json({
        reply: knowledgeResult.reply,
        intent: 'WEBSITE_KNOWLEDGE',
        quickReplies: knowledgeResult.quickReplies,
      });
    }

    // Collect user turns from the current active unfinished complaint BEFORE conversational checks
    // (stop at any prior registered ticket, confirmation card, or draft).
    const activeUserMessages: string[] = [];
    if (Array.isArray(conversationHistory) && conversationHistory.length > 0) {
      for (let i = conversationHistory.length - 1; i >= 0; i--) {
        const msg = conversationHistory[i] as ChatMessage;
        if (
          msg.role === 'assistant' &&
          /(?:MH-MC-|Grievance Registered|तक्रार नोंदवली|शिकायत दर्ज हो गई|Confirmation Draft|Confirmation Card|सत्यापन कार्ड|सत्यापन ड्राफ्ट|Out of Scope|cannot be submitted|Request rejected|विनंती नाकारली|अनुरोध अस्वीकार|नागरी तक्रार नाही|नागरिक शिकायत नहीं)/i.test(
            msg.content || ''
          )
        ) {
          break;
        }
        if (msg.role === 'user' && msg.content?.trim()) {
          activeUserMessages.unshift(msg.content.trim());
        }
        if (activeUserMessages.length >= 6) break;
      }
    }

    // -------------------------------------------------------------
    // INTENT 3: Fluent Marathi / Hindi / English Conversational Replies & Follow-ups
    // -------------------------------------------------------------
    const hasDraftInHistory = activeUserMessages.length > 0;
    const convResult = detectChatbotConversationalReply(trimmed, effectiveLanguage, hasDraftInHistory);
    if (convResult) {
      return NextResponse.json({
        reply: convResult.reply,
        intent: convResult.intent,
        quickReplies: convResult.quickReplies,
      });
    }

    // -------------------------------------------------------------
    // INTENT 4: Conversational Civic Grievance Intake
    // -------------------------------------------------------------
    let fullContextText = trimmed;
    if (activeUserMessages.length > 0 && !activeUserMessages.includes(trimmed)) {
      fullContextText = `${activeUserMessages.join('. ')}. ${trimmed}`;
    } else if (activeUserMessages.length > 0) {
      fullContextText = activeUserMessages.join('. ');
    }

    // Fast deterministic complaint-only gate BEFORE running AI intake:
    // Reject non-civic / unrelated requests immediately (zero draft, zero submit chips).
    const preCivicCheck = classifyCivicGrievance(fullContextText, location, effectiveLanguage);
    if (!hasDraftInHistory && !preCivicCheck.matchedCivicKeyword) {
      const rejectNonCivic =
        effectiveLanguage === 'hi'
          ? '⛔ यह अनुरोध स्वीकार नहीं किया जा सकता। यह सहायक केवल नगर पालिका की नागरिक शिकायतों (पानी, सड़क, कचरा, नाली, स्ट्रीटलाइट आदि) और टोकन (`MH-MC-...`) स्थिति जाँचने के लिए है।'
          : effectiveLanguage === 'mr'
          ? '⛔ ही विनंती स्वीकारली जाऊ शकत नाही. हा सहाय्यक फक्त नागरी तक्रारी (पाणी, रस्ते, कचरा, गटार, पथदिवे इ.) नोंदवण्यासाठी आणि टोकन (`MH-MC-...`) स्थिती तपासण्यासाठी आहे.'
          : '⛔ This request is not accepted. I can only assist with municipal civic complaints (water, roads, garbage, drainage, streetlights, etc.) and complaint status tracking (`MH-MC-...`).';

      return NextResponse.json({
        reply: rejectNonCivic,
        intent: 'OUT_OF_SCOPE',
        blocked: true,
        quickReplies: [],
      });
    }

    // Execute Master Case Orchestrator AI Intake Analysis
    const analysisPackage = await CaseOrchestrator.analyzeIntake({
      text: fullContextText,
      language: effectiveLanguage,
      strictLanguage: Boolean(strictLanguage),
      location,
    });

    const { intake, policy, similarHistoricalCases, duplicateAnalysis } = analysisPackage;
    const slaDays = Math.max(1, Math.ceil((policy.default_sla_hours || 48) / 24));

    // Validate that Ward/Address and Issue Description are present
    // before presenting the Citizen Confirmation Card & Submit button.
    const isPlaceholderLocation =
      !intake.location_text ||
      /(?:not specified|not provided|unspecified|unknown|\bnone\b|n\/a|नमूद नाही|दिलेले नाही|दिया नहीं)/i.test(
        intake.location_text
      );
    const validLocationHint = isPlaceholderLocation ? '' : intake.location_text;
    const locCheck = extractMarathiLocation(fullContextText, validLocationHint);
    const locFromText = extractMarathiLocation(fullContextText);
    const civicCheck = classifyCivicGrievance(fullContextText, validLocationHint, effectiveLanguage);

    // Check if the query is non-civic / out-of-scope or a pure prompt-injection attempt
    const injectionCheck = scanForPromptInjection(fullContextText, 'CITIZEN_INPUT');
    const isNonCivicDraft =
      /(?:non[- ]?civic|out[- ]?of[- ]?scope|not a civic|irrelevant|invalid request)/i.test(
        `${intake.category} ${intake.subcategory || ''}`
      ) ||
      (injectionCheck.detected && !injectionCheck.preserved_civic_hint && !civicCheck.matchedCivicKeyword);

    if (isNonCivicDraft) {
      if (injectionCheck.detected) {
        await logBlockedPromptInjection({
          analysis: injectionCheck,
          actorRole: 'CITIZEN',
        }).catch(() => {});
      }

      const outOfScopeReply =
        effectiveLanguage === 'hi'
          ? injectionCheck.detected
            ? 'यह संदेश नागरिक शिकायत नहीं है और अनधिकृत निर्देशों को ब्लॉक कर दिया गया है (आपकी अनुमतियाँ नहीं बदली हैं)। कृपया पानी, सड़क, कचरा, बिजली या नाली जैसी वास्तविक नगर पालिका समस्या लिखें।'
            : 'यह प्रश्न नगर पालिका की नागरिक शिकायत से संबंधित नहीं है, इसलिए इसे शिकायत के रूप में सबमिट नहीं किया जा सकता। कृपया कोई वास्तविक नागरिक समस्या लिखें या पोर्टल के बारे में पूछें।'
          : effectiveLanguage === 'mr'
          ? injectionCheck.detected
            ? 'हा संदेश नागरी तक्रार नाही आणि अनधिकृत सूचना ब्लॉक केल्या आहेत (तुमचे अधिकार बदललेले नाहीत). कृपया पाणी, रस्ते, कचरा, पथदिवे किंवा गटार यांसारखी खरी नागरी समस्या लिहा.'
            : 'हा प्रश्न नागरी तक्रारीशी संबंधित नाही, त्यामुळे ही तक्रार सबमिट करता येत नाही. कृपया खरी नागरी समस्या लिहा किंवा पोर्टलबद्दल प्रश्न विचारा.'
          : injectionCheck.detected
          ? 'This request is not a civic grievance and unauthorized instructions were blocked (your permissions were not changed). Please describe a real municipal issue such as water, roads, garbage, drainage, or streetlights.'
          : 'This question is not related to a civic grievance, so it cannot be submitted as a complaint. Please describe a real municipal issue or ask a portal question.';

      return NextResponse.json({
        reply: outOfScopeReply,
        intent: 'OUT_OF_SCOPE',
        aiMeta: {
          provider_mode: intake.provider_mode,
          is_mock: intake.is_mock,
          model_used: intake.model_used,
          ai_failed: intake.ai_failed,
          model_invalid: Boolean(intake.model_invalid),
          fallback_reason: intake.fallback_reason,
        },
        quickReplies: [],
      });
    }

    const hasWard = locCheck.hasWardNumber || locFromText.hasWardNumber;
    const locationWithoutWard = validLocationHint
      .replace(
        /(?:ward|prabhag|प्रभाग|प्र\.?\s*क्र\.?|वार्ड|वॉर्ड)\s*(?:number|num|no\.?|क्र\.?|नं\.?|क्रमांक)?\s*(?:is|=|:|-|#)?\s*[0-9०-९]{1,3}/gi,
        ''
      )
      .replace(/[,.\-:/\s]+/g, '');
    const hasAddress =
      locFromText.hasLandmark ||
      (!isPlaceholderLocation && (locCheck.hasLandmark || locationWithoutWard.length >= 3));
    const hasDescription =
      (intake.description || '').trim().length >= 8 &&
      fullContextText.trim().length >= 10 &&
      (civicCheck.matchedCivicKeyword ||
        fullContextText.trim().split(/\s+/).length >= 4);

    // Ask for location only when missing; do NOT trap citizens who already gave a clear area/landmark
    // (like "shiwaji nagar, Sambhajinagar") without knowing their numeric ward number!
    if ((!hasWard && !hasAddress) || !hasAddress || !hasDescription) {
      const missingItems: string[] = [];
      if (!hasDescription) {
        missingItems.push(
          effectiveLanguage === 'hi'
            ? '**समस्या का स्पष्ट विवरण** (क्या समस्या है)'
            : effectiveLanguage === 'mr'
            ? '**समस्येचे स्पष्ट वर्णन** (नेमकी तक्रार काय आहे)'
            : '**Issue description** (what the problem is)'
        );
      }
      if (!hasWard && !hasAddress) {
        missingItems.push(
          effectiveLanguage === 'hi'
            ? '**वार्ड क्रमांक या पूरा पता / लैण्डमार्क** (जैसे शिवाजी नगर, बस स्टैंड के पास)'
            : effectiveLanguage === 'mr'
            ? '**प्रभाग क्रमांक किंवा पूर्ण पत्ता / लँडमार्क** (उदा. शिवाजी नगर, बस स्टँड जवळ)'
            : '**Ward number or area / landmark** (e.g., Shivaji Nagar, Near Bus Stand)'
        );
      } else if (!hasAddress) {
        missingItems.push(
          effectiveLanguage === 'hi'
            ? '**पूरा पता / मुख्य पहचान (लैण्डमार्क)** (जैसे शिवाजी नगर, बस स्टैंड के पास)'
            : effectiveLanguage === 'mr'
            ? '**पूर्ण पत्ता / जवळचा लँडमार्क** (उदा. शिवाजी नगर, बस स्टँड जवळ)'
            : '**Address / nearby landmark** (e.g., Near Central Bus Stand, Shivaji Nagar)'
        );
      }

      const missingPrompt =
        effectiveLanguage === 'hi'
          ? `शिकायत दर्ज करने से पहले कृपया निम्नलिखित जानकारी प्रदान करें:\n${missingItems.map((m) => `• ${m}`).join('\n')}\n\nएक बार ये विवरण मिल जाने के बाद, मैं आपका सत्यापन कार्ड और सबमिट बटन तैयार कर दूँगा।`
          : effectiveLanguage === 'mr'
          ? `तक्रार नोंदवण्यापूर्वी कृपया खालील माहिती द्या:\n${missingItems.map((m) => `• ${m}`).join('\n')}\n\nही माहिती मिळाल्यानंतरच सबमिट बटनासह तक्रार मसुदा तयार केला जाईल.`
          : `Before I can prepare the **Confirm & Submit** card, please provide:\n${missingItems.map((m) => `• ${m}`).join('\n')}\n\nOnce you share these details, you can review and submit your complaint.`;

      return NextResponse.json({
        reply: missingPrompt,
        intent: 'NEED_DETAILS',
        aiMeta: {
          provider_mode: intake.provider_mode,
          is_mock: intake.is_mock,
          model_used: intake.model_used,
          ai_failed: intake.ai_failed,
          model_invalid: Boolean(intake.model_invalid),
          fallback_reason: intake.fallback_reason,
        },
        quickReplies: !hasWard && !hasAddress
          ? effectiveLanguage === 'hi'
            ? ['वार्ड 4, शिवाजी नगर बस स्टैंड के पास', 'वार्ड 1, स्टेशन रोड']
            : effectiveLanguage === 'mr'
            ? ['प्रभाग ४, शिवाजी नगर बस स्टँड जवळ', 'प्रभाग १, स्टेशन रोड']
            : ['Ward 4, Near Central Bus Stand', 'Ward 1, Shivaji Nagar']
          : !hasWard
          ? effectiveLanguage === 'hi'
            ? ['वार्ड 1', 'वार्ड 4']
            : effectiveLanguage === 'mr'
            ? ['प्रभाग १', 'प्रभाग ४']
            : ['Ward 1', 'Ward 4']
          : !hasAddress
          ? effectiveLanguage === 'hi'
            ? ['शिवाजी नगर, बस स्टैंड के पास', 'स्टेशन रोड, मुख्य चौक']
            : effectiveLanguage === 'mr'
            ? ['शिवाजी नगर, बस स्टँड जवळ', 'स्टेशन रोड, मुख्य चौक']
            : ['Near Central Bus Stand, Shivaji Nagar', 'Opposite Railway Station']
          : effectiveLanguage === 'hi'
          ? ['कचरा 3 दिन से नहीं उठा है', 'पानी की पाइपलाइन फूट गई है']
          : effectiveLanguage === 'mr'
          ? ['३ दिवसांपासून कचरा उचलला नाही', 'पाण्याची पाईपलाईन फुटली आहे']
          : ['Garbage has not been collected for 3 days', 'Water pipeline is leaking heavily'],
      });
    }

    const hasMissingLocation =
      intake.location_text.includes('Not specified') ||
      intake.missing_details.some((m) =>
        /(?:landmark|ward|प्रभाग|वार्ड|लँडमार्क|लैण्डमार्क)/i.test(m)
      );

    // V1–V4 Sensitive & Identity-Protection Gate (keeps UI card warning synchronized with all 16 sensitive + 5 identity-hiding categories)
    const isIdentityOnlyTopic =
      /(?:land\s+record|7\/12|satbara|ferfar|welfare\s+scheme|pension|account\s+access|login\s+locked|payment\s+receipt|सातबारा|फेरफार|पेन्शन|पेंशन|पावती\s*मिळाली\s*नाही|रसीद\s*नहीं\s*मिली)/i.test(
        fullContextText
      );
    const isSensitiveDraft = Boolean(policy.sensitive_case || civicCheck.sensitive);
    const isIdentityHiddenDraft = Boolean(
      isSensitiveDraft || policy.identity_protection_required || isIdentityOnlyTopic
    );

    let botReply = '';
    if (isSensitiveDraft) {
      botReply =
        effectiveLanguage === 'hi'
          ? `⚠️ यह शिकायत **संवेदनशील (Sensitive)** श्रेणी में पहचानी गई है। आपकी पहचान सुरक्षित रहेगी, ऑटो-क्लोज़ बंद है, और इसे वरिष्ठ अधिकारी की मानवीय समीक्षा के लिए भेजा जाएगा। कृपया नीचे दिए गए **नागरिक सत्यापन कार्ड** की जांच कर सबमिट करें।`
          : effectiveLanguage === 'mr'
          ? `⚠️ ही तक्रार **संवेदनशील (Sensitive)** प्रकारातील आहे. तुमची ओळख सुरक्षित ठेवली जाईल, ऑटो-क्लोज बंद राहील, आणि ती वरिष्ठ अधिकाऱ्याकडे मानवी तपासणीसाठी पाठवली जाईल. कृपया खालील कार्ड तपासून सबमिट करा.`
          : `⚠️ This complaint has been classified as **Sensitive**. Your identity will be protected, auto-close is disabled, and it will be routed for authorized human review. Please review the **Citizen Confirmation Card** below and click **"Confirm & Submit"**.`;
    } else if (isIdentityHiddenDraft) {
      botReply =
        effectiveLanguage === 'hi'
          ? `🔒 आपकी गोपनीयता सुरक्षित रखी जाएगी (पहचान छिपाई जाएगी) और इस शिकायत की मानवीय समीक्षा होगी। कृपया नीचे दिए गए **नागरिक सत्यापन कार्ड** की जांच करें।`
          : effectiveLanguage === 'mr'
          ? `🔒 तुमची ओळख गोपनीय ठेवली जाईल आणि या तक्रारीची अधिकारी तपासणी करतील. कृपया खालील **नागरिक सत्यापन कार्ड** तपासून पहा.`
          : `🔒 Your identity will be kept **Protected**, and this complaint requires human officer review. Please review the **Citizen Confirmation Card** below and click **"Confirm & Submit"**.`;
    } else if (effectiveLanguage === 'hi') {
      botReply = `कृपया नीचे दिए गए **नागरिक सत्यापन कार्ड** की जांच करें और शिकायत दर्ज करने के लिए **"शिकायत दर्ज करें"** दबाएं।`;
    } else if (effectiveLanguage === 'en') {
      botReply = `Please review the **Citizen Confirmation Card** below and click **"Confirm & Submit"** to lodge your grievance.`;
    } else {
      // Natural Fluent Marathi Default
      botReply = `कृपया खालील **नागरिक सत्यापन कार्ड** तपासून पहा आणि तक्रार नोंदवण्यासाठी **"तक्रार दाखल करा"** बटनावर क्लिक करा.`;
    }

    // Smart Severity Classification (contextual AI — never keyword-only)
    const smartSeverity = await classifyComplaintSeverity({
      text: fullContextText,
      description: intake.description,
      location: intake.location_text,
      category: intake.category,
      language: effectiveLanguage,
    });

    const structuredDraft = {
      category: intake.category,
      subcategory: intake.subcategory,
      description: intake.description,
      location_text: intake.location_text,
      urgency:
        smartSeverity.severity === 'CRITICAL'
          ? 'EMERGENCY'
          : isSensitiveDraft && intake.urgency === 'LOW'
            ? 'HIGH'
            : smartSeverity.severity === 'MEDIUM'
              ? 'MEDIUM'
              : 'LOW',
      department_id: policy.department_id,
      department_code: policy.department_code,
      department_name: policy.department_name,
      sla_days: slaDays,
      sla_hours: policy.default_sla_hours,
      sensitive: isSensitiveDraft,
      identity_hidden: isIdentityHiddenDraft,
      auto_resolution_permitted:
        !isSensitiveDraft && !isIdentityHiddenDraft && policy.auto_routing_allowed,
      mandatory_human_review: Boolean(
        isSensitiveDraft || isIdentityHiddenDraft || policy.mandatory_human_review || smartSeverity.aiFailed
      ),
      human_review_reasons: policy.mandatory_human_review_reasons,
      confidence: smartSeverity.confidence ?? intake.confidence,
      smart_severity: smartSeverity,
      evidence_required: smartSeverity.evidenceRequired,
      provider_mode: intake.provider_mode,
      is_mock: intake.is_mock,
      model_used: intake.model_used,
      ai_failed: intake.ai_failed,
      model_invalid: Boolean(intake.model_invalid),
      fallback_reason: intake.fallback_reason,
      missing_details: intake.missing_details,
      similarHistoricalCount: similarHistoricalCases.length,
      duplicateCount: (duplicateAnalysis.matched_complaints || []).length,
      raw_text: trimmed,
      language: effectiveLanguage,
    };

    return NextResponse.json({
      reply: botReply,
      intent: 'LODGE_GRIEVANCE',
      aiMeta: {
        provider_mode: intake.provider_mode,
        is_mock: intake.is_mock,
        model_used: intake.model_used,
        ai_failed: intake.ai_failed,
        model_invalid: Boolean(intake.model_invalid),
        fallback_reason: intake.fallback_reason,
      },
      structuredDraft,
      quickReplies: [
        effectiveLanguage === 'en'
          ? 'Confirm and submit'
          : effectiveLanguage === 'hi'
          ? 'हाँ, शिकायत दर्ज करें'
          : 'होय, तक्रार दाखल करा',
        effectiveLanguage === 'en'
          ? 'Edit location'
          : effectiveLanguage === 'hi'
          ? 'स्थान बदलें'
          : 'स्थळ बदला',
        effectiveLanguage === 'en'
          ? 'Add photo evidence'
          : effectiveLanguage === 'hi'
          ? 'फोटो जोड़ें'
          : 'फोटो जोडा',
      ],
    });
  } catch (error: any) {
    console.error('AI Chatbot error:', error);
    return NextResponse.json(
      {
        error: error.message || 'Chatbot service error',
        reply:
          requestedLang === 'mr'
            ? 'माफ करा, सेवा तात्पुरती व्यस्त आहे. कृपया पुन्हा प्रयत्न करा किंवा पारंपारिक फॉर्मद्वारे तक्रार नोंदवा.'
            : requestedLang === 'hi'
            ? 'क्षमा करें, सेवा अस्थायी रूप से व्यस्त है। कृपया पुनः प्रयास करें या फॉर्म के माध्यम से शिकायत दर्ज करें।'
            : 'Sorry, the service is temporarily busy. Please try again or submit via the grievance form.',
      },
      { status: 500 }
    );
  }
}
