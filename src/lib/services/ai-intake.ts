// JanSahayak AI - Intake Agent & Adapters
// Extracts structured grievance data from text, voice transcript, language, and photo metadata.
// Supports both a real AI provider (via environment variables) and a deterministic mock AI provider for local development.

export interface IntakeInput {
  text: string;
  voiceTranscript?: string;
  language?: string;
  location?: string;
  photoMetadata?: {
    hasPhoto?: boolean;
    photoUrl?: string;
    caption?: string;
  };
}

export interface AiIntakeResult {
  category: string;
  subcategory: string;
  description: string;
  location_text: string;
  urgency: 'LOW' | 'MEDIUM' | 'HIGH' | 'EMERGENCY';
  affected_population: string;
  missing_details: string[];
  language: string;
  sensitive: boolean;
  confidence: number;
  public_safety_flag?: boolean;
  legal_or_enforcement_flag?: boolean;
  suggested_department_code: 'SWM' | 'SAN' | 'WTR' | 'PWD' | 'ELE';
  clarification_questions?: string[];
}

export interface AiIntakeAdapter {
  extractGrievance(input: IntakeInput): Promise<AiIntakeResult>;
}

/**
 * Deterministic Mock AI Provider for reliable, offline, local development.
 * Understands Marathi, Hindi, and English civic terms, sensitive keywords, and missing field detection.
 */
export class MockAiProvider implements AiIntakeAdapter {
  async extractGrievance(input: IntakeInput): Promise<AiIntakeResult> {
    const raw = (input.voiceTranscript || input.text || '').trim();
    const lower = raw.toLowerCase();

    // 1. Language Detection
    let detectedLang = input.language || 'mr';
    if (!input.language) {
      if (/[\u0900-\u097F]/.test(raw)) {
        // Devanagari script - check common Marathi vs Hindi marker words
        if (/आम्ही|मागील|आहे|नाही|कचरा|गल्ली|रस्त्यावर|झाले|पाहिजे|तातडीने|खांब|गळती/.test(raw)) {
          detectedLang = 'mr';
        } else {
          detectedLang = 'hi';
        }
      } else {
        detectedLang = 'en';
      }
    }

    // 2. Sensitive & Enforcement / Legal Detection
    const isIllegalDumping =
      /illegal dump|डम्पिंग|अवैध कचरा|नदीपात्रात|विषारी|chemical|toxic|bio-medical|हॉस्पिटल कचरा/.test(lower);
    const isCorruption =
      /bribe|लाच|भ्रष्टाचार|पैसे मागितले|hafta|हप्ता|extortion|धमकी/.test(lower);
    const isEnforcementOrTownPlanning =
      /encroachment|अतिक्रमण|अनधिकृत बांधकाम|illegal construction|demolition|town planning|कोर्ट|court/.test(lower);
    const isHarassmentOrSafety =
      /accident|अपघात|जीव धोक्यात|fatal|electric shock|शॉक लागला|विजेचा झटका|sparks|तारा तुटल्या/.test(lower);

    const sensitive = isIllegalDumping || isCorruption || isEnforcementOrTownPlanning;
    const legal_or_enforcement_flag = isIllegalDumping || isCorruption || isEnforcementOrTownPlanning;
    const public_safety_flag = isHarassmentOrSafety || /धोकादायक|leaning pole|manhole open|उघडी गटार/.test(lower);

    // 3. Category & Department Classification
    let category = 'Solid Waste Management';
    let subcategory = 'Garbage not collected';
    let deptCode: 'SWM' | 'SAN' | 'WTR' | 'PWD' | 'ELE' = 'SWM';
    let urgency: 'LOW' | 'MEDIUM' | 'HIGH' | 'EMERGENCY' = 'MEDIUM';
    let affectedPopulation = 'Neighborhood residents (10-50 households)';

    if (
      lower.includes('water') ||
      lower.includes('पाणी') ||
      lower.includes('जल') ||
      lower.includes('गळती') ||
      lower.includes('leakage') ||
      lower.includes('pipeline') ||
      lower.includes('टंचाई')
    ) {
      deptCode = 'WTR';
      if (lower.includes('leak') || lower.includes('गळती') || lower.includes('फुटली')) {
        category = 'Water pipeline leakage';
        subcategory = 'Main pipe leakage';
        urgency = 'HIGH';
        affectedPopulation = 'Entire street & nearby commercial establishments';
      } else {
        category = 'No water supply';
        subcategory = 'Low pressure / no water';
        urgency = 'CRITICAL' as any; // maps to HIGH/EMERGENCY in urgency enum
        urgency = 'HIGH';
        affectedPopulation = 'Entire residential ward / 200+ citizens';
      }
    } else if (
      lower.includes('gutter') ||
      lower.includes('drain') ||
      lower.includes('गटार') ||
      lower.includes('ड्रेनेज') ||
      lower.includes('मलनिस्सारण') ||
      lower.includes('sewage') ||
      lower.includes('overflow')
    ) {
      deptCode = 'SAN';
      if (lower.includes('overflow') || lower.includes('उतू') || lower.includes('तुंबले')) {
        category = 'Wastewater overflow';
        subcategory = 'Open drain overflow';
        urgency = 'HIGH';
        affectedPopulation = 'Surrounding households & pedestrians';
      } else {
        category = 'Drain blockage';
        subcategory = 'Stormwater drain blocked';
        urgency = 'MEDIUM';
        affectedPopulation = 'Single street / lane';
      }
    } else if (
      lower.includes('light') ||
      lower.includes('दिवे') ||
      lower.includes('विद्युत') ||
      lower.includes('pole') ||
      lower.includes('खांब') ||
      lower.includes('electric') ||
      lower.includes('अंधार')
    ) {
      deptCode = 'ELE';
      if (lower.includes('leaning') || lower.includes('झुकला') || lower.includes('sparks') || lower.includes('धोका')) {
        category = 'Dangerous or leaning pole';
        subcategory = 'Damaged electric post';
        urgency = 'EMERGENCY';
        affectedPopulation = 'Public pedestrian walkway / School zone';
      } else {
        category = 'Streetlight not working';
        subcategory = 'Bulb fused / no power';
        urgency = 'MEDIUM';
        affectedPopulation = 'Local commuters and street residents';
      }
    } else if (
      lower.includes('road') ||
      lower.includes('रस्ता') ||
      lower.includes('खड्डा') ||
      lower.includes('pothole') ||
      lower.includes('बांधकाम') ||
      lower.includes('footpath') ||
      lower.includes('पादचारी')
    ) {
      deptCode = 'PWD';
      category = 'Road damage or pothole';
      subcategory = 'Tar road depression / pothole';
      urgency = lower.includes('अपघात') || lower.includes('accident') ? 'HIGH' : 'MEDIUM';
      affectedPopulation = 'Vehicular commuters and bike riders';
    } else {
      // Default to Solid Waste Management
      deptCode = 'SWM';
      if (isIllegalDumping) {
        category = 'Illegal garbage dumping';
        subcategory = 'Commercial / open lot dumping';
        urgency = 'HIGH';
        affectedPopulation = 'Public health risk for locality';
      } else if (lower.includes('overflow') || lower.includes('कुंडी') || lower.includes('साचला')) {
        category = 'Overflowing garbage bin';
        subcategory = 'Community bin clearance';
        urgency = 'HIGH';
        affectedPopulation = 'Society residents and shoppers';
      } else {
        category = 'Garbage not collected';
        subcategory = 'Door-to-door collection';
        urgency = 'MEDIUM';
        affectedPopulation = 'Lane residents';
      }
    }

    // 4. Location Extraction
    let locationText = input.location || '';
    if (!locationText) {
      // Extract common Marathi/English location phrases
      const locMatch = raw.match(
        /(?:near|at|opposite|in|जवळ|येथे|समोरील|रस्त्यावर|चौक|गल्ली|वार्ड|ward)\s+([A-Za-z0-9\u0900-\u097F\s,.-]{4,40})/i
      );
      if (locMatch && locMatch[1]) {
        locationText = locMatch[0].trim();
      } else {
        locationText = 'Ward Area (Exact landmark not specified)';
      }
    }

    // 5. Missing Details Detection (Never invent missing information)
    const missingDetails: string[] = [];
    const clarificationQuestions: string[] = [];

    // Check if location is specific
    const hasWardNumber = /ward\s*\d+|प्रभाग\s*\d+|वार्ड\s*\d+/i.test(locationText + ' ' + raw);
    const hasLandmark = /near|opp|behind|chowk|mandir|school|hospital|जवळ|समोर|मागे|चौक|शाळा|मंदिर/i.test(
      locationText + ' ' + raw
    );

    if (!hasWardNumber) {
      missingDetails.push('Ward / Prabhag number is missing');
      clarificationQuestions.push(
        detectedLang === 'mr'
          ? 'कृपया आपला प्रभाग / वॉर्ड क्रमांक नमूद करा (उदा. प्रभाग क्र. ३).'
          : 'Please specify your Ward / Prabhag number (e.g. Ward 3).'
      );
    }

    if (!hasLandmark) {
      missingDetails.push('Specific landmark is missing');
      clarificationQuestions.push(
        detectedLang === 'mr'
          ? 'तक्रार स्थळाचा जवळचा मुख्य लँडमार्क किंवा खुणेचे ठिकाण सांगा.'
          : 'Please provide a nearby landmark or crossroad to help field staff locate the issue.'
      );
    }

    if (!input.photoMetadata?.hasPhoto && !input.photoMetadata?.photoUrl) {
      missingDetails.push('Ground photo evidence is recommended');
      clarificationQuestions.push(
        detectedLang === 'mr'
          ? 'त्वरित कार्यवाहीसाठी स्थळाचा फोटो जोडल्यास अधिक उपयुक्त ठरेल.'
          : 'Attaching a ground photo will expedite field engineer inspection.'
      );
    }

    // 6. Confidence Scoring
    let confidence = 0.92;
    if (raw.length < 25) confidence -= 0.25;
    if (missingDetails.length > 1) confidence -= 0.12;
    if (isEnforcementOrTownPlanning) confidence -= 0.05; // Requires human nuance
    confidence = Math.max(0.45, Math.min(0.98, parseFloat(confidence.toFixed(2))));

    // Clean description
    const description = raw.length > 0 ? raw : `Grievance regarding ${category} at ${locationText}`;

    return {
      category,
      subcategory,
      description,
      location_text: locationText,
      urgency,
      affected_population: affectedPopulation,
      missing_details: missingDetails,
      language: detectedLang,
      sensitive,
      confidence,
      public_safety_flag,
      legal_or_enforcement_flag,
      suggested_department_code: deptCode,
      clarification_questions: clarificationQuestions,
    };
  }
}

/**
 * Real AI Provider using Gemini or OpenAI format when API key is provided in environment variables.
 * Gracefully falls back to MockAiProvider if unavailable or error occurs.
 */
export class RealAiProvider implements AiIntakeAdapter {
  private apiKey: string;
  private mockFallback: MockAiProvider;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
    this.mockFallback = new MockAiProvider();
  }

  async extractGrievance(input: IntakeInput): Promise<AiIntakeResult> {
    const raw = (input.voiceTranscript || input.text || '').trim();
    if (!raw) {
      return await this.mockFallback.extractGrievance(input);
    }

    try {
      const systemPrompt = `You are the JanSahayak AI Municipal Intake Agent for Maharashtra Nagarpalikas.
Extract structured civic grievance details in JSON from the citizen input.
Understands Marathi, Hindi, and English.
Return ONLY valid JSON with keys:
{
  "category": string (e.g. Roads and Infrastructure, Water Supply, Sanitation and Waste, Street Lighting and Electricity, Drainage and Flooding, Public Health Services, etc.),
  "subcategory": string,
  "description": string (summarized issue),
  "location_text": string,
  "urgency": "LOW" | "MEDIUM" | "HIGH" | "EMERGENCY",
  "affected_population": string,
  "missing_details": string[],
  "clarification_questions": string[],
  "language": "mr" | "hi" | "en",
  "sensitive": boolean (true for corruption, illegal dumping, harassment, child/women safety, threats, unauthorized encroachment),
  "confidence": number between 0.50 and 0.99,
  "public_safety_flag": boolean,
  "legal_or_enforcement_flag": boolean,
  "suggested_department_code": string (e.g. SWM, SAN, WTR, PWD, ELE or D001..D020)
}`;

      const userContent = `Citizen Grievance Input: "${raw}"
Provided Location: "${input.location || 'Not provided'}"
Language Hint: "${input.language || 'auto'}"
Has Photo: ${input.photoMetadata?.hasPhoto ? 'Yes' : 'No'}`;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000); // 8s timeout

      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${this.apiKey}`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: `${systemPrompt}\n\n${userContent}` }],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2,
          },
        }),
      });

      clearTimeout(timeoutId);

      if (response.ok) {
        const data = await response.json();
        const textOutput = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (textOutput) {
          const parsed = JSON.parse(textOutput);
          return {
            category: parsed.category || 'General Civic Grievance',
            subcategory: parsed.subcategory || 'General Issue',
            description: parsed.description || raw,
            location_text: parsed.location_text || input.location || 'Location Not Specified',
            urgency: parsed.urgency || 'MEDIUM',
            affected_population: parsed.affected_population || 'Local residents',
            missing_details: Array.isArray(parsed.missing_details) ? parsed.missing_details : [],
            language: parsed.language || input.language || 'mr',
            sensitive: Boolean(parsed.sensitive),
            confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.92,
            public_safety_flag: Boolean(parsed.public_safety_flag),
            legal_or_enforcement_flag: Boolean(parsed.legal_or_enforcement_flag),
            suggested_department_code: parsed.suggested_department_code || 'SWM',
            clarification_questions: Array.isArray(parsed.clarification_questions) ? parsed.clarification_questions : [],
          };
        }
      }
      console.warn(`Gemini API returned status ${response.status}, using deterministic fallback.`);
    } catch (err: any) {
      console.warn('Real AI provider call failed or timed out, using deterministic fallback:', err.message || err);
    }

    return await this.mockFallback.extractGrievance(input);
  }
}

/**
 * Factory to retrieve the active AI Intake Adapter based on environment configuration.
 */
export function getAiIntakeAdapter(): AiIntakeAdapter {
  const apiKey = process.env.GEMINI_API_KEY || process.env.AI_PROVIDER_KEY;
  if (apiKey && apiKey.trim().length > 0 && apiKey !== 'mock') {
    return new RealAiProvider(apiKey);
  }
  return new MockAiProvider();
}
