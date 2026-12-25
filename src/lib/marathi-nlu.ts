/**
 * Master Marathi, Minglish, Hindi & English Civic NLU Lexicon and Intent Utilities.
 * Ensures accurate, deterministic offline classification and natural Marathi chat comprehension
 * even when Live Google Gemini API is not configured or unavailable.
 */

export type DeptCode = 'SWM' | 'SAN' | 'WTR' | 'PWD' | 'ELE';
export type UrgencyLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'EMERGENCY';

export interface LexiconClassification {
  detectedLang: 'mr' | 'hi' | 'en';
  deptCode: DeptCode;
  category: string;
  subcategory: string;
  urgency: UrgencyLevel;
  affectedPopulation: string;
  sensitive: boolean;
  public_safety_flag: boolean;
  legal_or_enforcement_flag: boolean;
  matchedCivicKeyword: boolean;
  locationText: string;
  hasWardNumber: boolean;
  hasLandmark: boolean;
}

const STRONG_MARATHI_RE =
  /आहे|आहेत|नाही|नाहीत|माझ्या|माझा|माझी|आमच्या|आमचा|आमची|झाले|झाला|झाली|झालं|पाहिजे|तातडीने|लवकरात|प्रभाग|घंटागाडी|खड्डा|खड्डे|पाणी|पाण्याची|पाण्याचा|सांडपाणी|गटारे|गटारी|पथदिवे|काळोख|लाच|शौचालय|तक्रार|नोंदवायची|येत नाही|आली नाही|फुटल|चेंबर|तात्काळ|त्वरीत|येथे|समोर|जवळ|मागे|भाऊ|दादा|सांगा|करावे|कसे|काय|कोठे|कुठे|केव्हा/;

const STRONG_HINDI_RE =
  /हमारे|हमारी|हमारा|मेरा|मेरी|मेरे|नहीं|रहा है|रही है|रहे हैं|मोहल्ले|मोहल्ला|गाड़ी|कूड़ा|गड्ढा|गड्ढे|सड़क|खंभा|खंभे|अंधेरा|चिंगारी|रिश्वत|घूस|वार्ड|पानी|बताएं|करें|कैसे|शिकायत|है।|हैं।|\bहैं\b|\bहै\b/;

const MARATHI_DEVANAGARI_RE =
  /आम्ही|माझ्या|माझा|माझी|आमच्या|आमचा|आमची|आहे|आहेत|नाही|नाहीत|झाले|झाला|झाली|झालं|पाहिजे|तातडीने|लवकरात लवकर|कृपया|प्रभाग|गल्ली|रस्ता|रस्ते|रस्त्या|खड्डा|खड्डे|कचरा|कचऱ्या|कचराकुंडी|घंटागाडी|पाणी|पाण्याची|पाण्याचा|नळ|गटार|गटारे|गटारी|नाली|सांडपाणी|तुंब|गळत|गळती|वाहत|पथदिवे|दिवा|दिवे|खांब|वीज|विजेचा|अंधार|काळोख|लाच|अतिक्रमण|शौचालय|संडास|डास|दुर्गंधी|साफसफाई|येत नाही|बंद पड|फुटल|चेंबर|मोरी|तात्काळ|त्वरीत|समोर|जवळ|मागे|चौक|येथे|कृपया|भाऊ|दादा|साहेब|मदत|तक्रार|नोंदवायची|कसे|काय|कोठे|कुठे|केव्हा|किती/;

const MINGLISH_RE =
  /\b(?:aahe|ahe|aahet|ahet|nahi|nhi|zhale|zhala|zali|zalay|galli|gallit|prabhag|rasta|raste|rastyavar|khadda|khadde|kachra|kachrya|pani|panyachi|panyacha|nal|nalala|gatar|sandpani|diva|dive|pathdive|khamb|vij|band|tutli|futli|vaahat|saachla|madat|takrar|krupaya|krpya|amchya|majhya|tumchya|tyanchi|kuthe|kasa|kay|lavkar|tatkal|javal|samor|chowk)\b/i;

export function detectCivicLanguage(raw: string, hint?: string): 'mr' | 'hi' | 'en' {
  if (hint === 'mr' || hint === 'hi' || hint === 'en') {
    return hint;
  }
  if (/[\u0900-\u097F]/.test(raw)) {
    const hasStrongHindi = STRONG_HINDI_RE.test(raw);
    const hasStrongMarathi = STRONG_MARATHI_RE.test(raw);
    if (hasStrongHindi && !hasStrongMarathi) {
      return 'hi';
    }
    if (hasStrongMarathi || MARATHI_DEVANAGARI_RE.test(raw)) {
      return 'mr';
    }
    return 'hi';
  }
  if (MINGLISH_RE.test(raw)) {
    return 'mr';
  }
  return 'en';
}

export function extractMarathiLocation(raw: string, explicitLocation?: string): {
  locationText: string;
  hasWardNumber: boolean;
  hasLandmark: boolean;
} {
  const provided = (explicitLocation || '').trim();
  const combined = `${provided} ${raw}`.trim();

  const hasWardNumber =
    /(?:ward|prabhag|प्रभाग|प्र\.?\s*क्र\.?|वार्ड|वॉर्ड)\s*(?:no\.?|क्र\.?|नं\.?|क्रमांक)?\s*[-:#]?\s*[0-9०-९]{1,3}/i.test(
      combined
    );

  const hasLandmark =
    /(?:near|opp|opposite|behind|beside|chowk|chauk|mandir|temple|school|college|hospital|station|stand|naka|road|marg|nagar|colony|lane|galli|mohalla|market|bazar|bazaar|sector|phase|plot|flat|house|building|society|complex|gate|bridge|flyover|circle|square|corner|cross|avenue|park|garden|ground|bus|railway|metro|petrol|pump|bank|office|mall|tower|block|main|street|st\.?|बस्ती|मोहल्ला|मोहल्ले|गल्ली|गली|चौक|मंदिर|शाळा|स्कूल|महाविद्यालय|हॉस्पिटल|दवाखाना|अस्पताल|स्टेशन|स्टँड|नाका|रोड|सड़क|मार्ग|नगर|कॉलनी|बाजार|मार्केट|सेक्टर|जवळ|पास|सामने|समोर|समोरील|शेजारी|बगल|मागे|पीछे|येथे|परिसरात|क्षेत्र)/i.test(
      combined
    );

  if (provided) {
    return { locationText: provided, hasWardNumber, hasLandmark };
  }

  // Try matching rich Marathi/Minglish/English ward + locality phrases
  const wardMatch = raw.match(
    /(?:प्रभाग|वार्ड|वॉर्ड|ward|prabhag)\s*(?:क्र\.?|नं\.?|no\.?|क्रमांक)?\s*[-:#]?\s*[0-9०-९]{1,3}(?:\s*[,/-]?\s*[A-Za-z0-9\u0900-\u097F\s.-]{2,35})?/i
  );

  const placeMatch = raw.match(
    /(?:near|at|opposite|in|behind|beside|जवळ|येथे|समोरील|समोर|मागे|शेजारी|परिसरात|रस्त्यावर|पास|सामने|पीछे|चौक|चौकात|गल्ली|गली|मोहल्ले|मोहल्ला|नगर|रोड|स्टँड|स्टेशन)\s*[A-Za-z0-9\u0900-\u097F\s,.-]{2,45}/i
  );

  const preLandmarkMatch = raw.match(
    /([A-Za-z0-9\u0900-\u097F]{2,25}(?:\s+[A-Za-z0-9\u0900-\u097F]{2,20}){0,3})\s+(?:जवळ|समोर|समोरील|येथे|मागे|पास|सामने|पीछे|चौकात|चौक|गल्लीत|रोडवर|सड़क पर|मोहल्ले|नगरमध्ये|परिसरात|market|bazar|bazaar|nagar|colony|road|marg|street|chowk|chauk|lane|galli|sector|park|stand|station|hospital|school|gate|society|complex)/i
  );

  const wardText = wardMatch?.[0]?.trim().replace(/[.,;]+$/, '') || '';
  const landmarkText =
    preLandmarkMatch?.[0]?.trim().replace(/[.,;]+$/, '') ||
    placeMatch?.[0]?.trim().replace(/[.,;]+$/, '') ||
    '';

  if (wardText && landmarkText) {
    const wardLower = wardText.toLowerCase();
    const landmarkLower = landmarkText.toLowerCase();
    if (wardLower.includes(landmarkLower)) {
      return { locationText: wardText, hasWardNumber: true, hasLandmark: true };
    }
    if (landmarkLower.includes(wardLower)) {
      return { locationText: landmarkText, hasWardNumber: true, hasLandmark: true };
    }
    return {
      locationText: `${landmarkText}, ${wardText}`,
      hasWardNumber: true,
      hasLandmark: true,
    };
  }
  if (wardText) {
    return {
      locationText: wardText,
      hasWardNumber: true,
      hasLandmark,
    };
  }
  if (landmarkText) {
    return {
      locationText: landmarkText,
      hasWardNumber,
      hasLandmark: true,
    };
  }

  return {
    locationText: 'Ward Area (Exact landmark not specified)',
    hasWardNumber,
    hasLandmark,
  };
}

export function classifyCivicGrievance(raw: string, explicitLocation?: string, languageHint?: string): LexiconClassification {
  const lower = raw.toLowerCase();
  const detectedLang = detectCivicLanguage(raw, languageHint);
  const { locationText, hasWardNumber, hasLandmark } = extractMarathiLocation(raw, explicitLocation);

  // Sensitive / Enforcement / Legal Detection
  const isIllegalDumping =
    /illegal dump|डम्पिंग|अवैध कचरा|नदीपात्रात|तलावात|विषारी|रसायन|chemical|toxic|bio-medical|बायोमेडिकल|हॉस्पिटल कचरा|कारखान्याचा कचरा|अवैध टाकला|नदी में|जहरीला/i.test(
      lower
    );
  const isCorruption =
    /bribe|corruption|extortion|hafta|लाच|भ्रष्टाचार|रिश्वत|घूस|पैसे मांग|पैसे माग|हप्ता|कमिशन|तडजोड|धमकी|paise magitale|lach/i.test(
      lower
    );
  const isEnforcementOrTownPlanning =
    /encroachment|illegal construction|demolition|town planning|court|अतिक्रमण|अनधिकृत बांधकाम|अवैध निर्माण|नाजायज कब्जा|अवैध कब्जा|बेकायदेशीर|कोर्ट|अवैध बांधकाम|atikraman/i.test(
      lower
    );
  const isHarassmentOrSafety =
    /accident|fatal|electric shock|sparks|live wire|अपघात|दुर्घटना|जीव धोक्यात|जान को खतरा|धोकादायक|खतरनाक|शॉक|करंट|विजेचा झटका|तारा तुट|तार टूट|जिवंत तार|उघडी गटार|उघडा मॅनहोल|खुला मैनहोल|चिंगारी|धोका|खचला|फिसल/i.test(
      lower
    );

  const sensitive = isIllegalDumping || isCorruption || isEnforcementOrTownPlanning;
  const legal_or_enforcement_flag = sensitive;
  const public_safety_flag =
    isHarassmentOrSafety || /leaning pole|open manhole|उघड.*मॅनहोल|खुला.*मैनहोल|उघड.*गटार/i.test(lower);

  // Master Marathi + Minglish + Hindi + English Department Regex Patterns
  const sanRegex =
    /सांडपाणी|गंदा पानी|गटार|गटारे|गटारी|गटर|नाली|नालिया|नाल्या|मॅनहोल|मैनहोल|चेंबर|चैंबर|मोरी|ड्रेनेज|मलनिस्सारण|सीवर|शौचालय|संडास|स्वच्छतागृह|तुंब|जाम|ओव्हरफ्लो|बह रहा|दुर्गंधी|बदबू|डास|मच्छर|gutter|drain|sewage|drainage|manhole|toilet|gatar|nali|sandpani|chamber|tumble|durgandhi/i;
  const waterRegex =
    /पिण्या|पीने का|नळ|नल|नळा|पाणीपुरवठा|जलापूर्ति|पाइप|पाईप|जलवाहिनी|टाकी|टंकी|जलकुंभ|बोरवेल|टंचाई|किल्लत|गढूळ|गंदा और|मटमैला|दुषित पाणी|दूषित पाणी|दूषित पानी|गळती|गळत|रिसाव|फुटल|फूट|टूट|water|pipeline|leakage|borewell|shortage|contaminated|pani|panyachi|panyacha|nalala|galati|tutli|futli|(?<!सांड|गंदा\s)पाणी|(?<!गंदा\s|गंदे\s)पानी|(?<!सांड)पाण्या/i;
  const eleRegex =
    /light|streetlight|lamp|bulb|pole|electric|electricity|wire|transformer|dark|दिवा|दिवे|पथदिव|स्ट्रीटलाईट|स्ट्रीट लाइट|बत्ती|लाईट|लाइट|बल्ब|खांब|खंभा|खंभे|पोल|वीज|विद्युत|बिजली|विजे|तारा|तार|वायर|ट्रान्सफॉर्मर|ट्रांसफार्मर|अंधार|अंधेरा|काळोख|शॉक|करंट|चिंगारी|स्पार्क|झुकल|झुका|diva|dive|pathdive|khamb|vij|andhar|kalokh/i;
  const pwdRegex =
    /road|pothole|footpath|pavement|asphalt|bridge|speed\s*breaker|रस्ता|रस्ते|रस्त्या|सड़क|रोड|खड्डा|खड्डे|खड्ड्या|गड्ढा|गड्ढे|पादचारी|फूटपाथ|फुटपाथ|डांबर|खचला|धंस|गतीरोधक|स्पीड ब्रेकर|बांधकाम|पूल|पुल|rasta|raste|rastyavar|khadda|khadde|damar/i;
  const swmRegex =
    /garbage|waste|trash|bin|dump|litter|sweeping|dead animal|कचरा|कचऱ्या|कचरे|कचराकुंडी|कूड़ा|कूड़े|घंटागाडी|कचरा गाड़ी|गाड़ी नहीं आई|केरकचरा|सफाई|झाडू|मृत जनावर|डम्पिंग|घाण|गंदगी|साचला|साचली|साचले|उचलल|उचलला|उठाया नहीं|गाडी आली नाही|kachra|ghantagadi|saachla/i;

  let deptCode: DeptCode = 'SWM';
  let category = 'Solid Waste Management';
  let subcategory = 'Garbage not collected';
  let urgency: UrgencyLevel = 'MEDIUM';
  let affectedPopulation = 'Neighborhood residents (10-50 households)';
  let matchedCivicKeyword = false;

  if (sanRegex.test(lower) && !/पिण्याचे पाणी|पीने का पानी|नळाला|नळाचे|नल में.*पानी|drinking water|pipeline|tap water/i.test(lower)) {
    matchedCivicKeyword = true;
    deptCode = 'SAN';
    if (/overflow|उतू|ओव्हरफ्लो|तुंब|जाम|बह रहा|उघडा मॅनहोल|खुला मैनहोल|उघडी गटार|चेंबर|चैंबर|सांडपाणी|वाहत|manhole|घरात पाणी|घर में पानी|tumble/i.test(lower)) {
      category = 'Wastewater overflow';
      subcategory = 'Open drain / chamber overflow';
      urgency = /मॅनहोल|मैनहोल|manhole|घरात पाणी|घर में पानी/i.test(lower) ? 'EMERGENCY' : 'HIGH';
      affectedPopulation = 'Surrounding households & pedestrians';
    } else {
      category = 'Drain blockage';
      subcategory = 'Stormwater drain blocked';
      urgency = 'MEDIUM';
      affectedPopulation = 'Single street / lane';
    }
  } else if (waterRegex.test(lower)) {
    matchedCivicKeyword = true;
    deptCode = 'WTR';
    if (/दुषित|दूषित|गढूळ|गंदा|मटमैला|बदबूदार|contaminated|dirty|sewage mix|वास ये/i.test(lower)) {
      category = 'Contaminated drinking water';
      subcategory = 'Potable water contamination';
      urgency = 'EMERGENCY';
      affectedPopulation = 'Entire locality — urgent public health hazard';
    } else if (/leak|फुटल|फूट|गळत|गळती|रिसाव|वाया|बह रहा|tutli|futli|galati|burst/i.test(lower)) {
      category = 'Water pipeline leakage';
      subcategory = 'Main pipe leakage';
      urgency = 'HIGH';
      affectedPopulation = 'Entire street & nearby commercial establishments';
    } else {
      category = 'No water supply';
      subcategory = 'Low pressure / no water';
      urgency = 'HIGH';
      affectedPopulation = 'Entire residential ward / 200+ citizens';
    }
  } else if (eleRegex.test(lower)) {
    matchedCivicKeyword = true;
    deptCode = 'ELE';
    if (/leaning|झुकल|झुका|sparks|स्पार्क|चिंगारी|तारा तुट|तार टूट|लटक|जिवंत तार|शॉक|करंट|धोका|खतरा|live wire|shock|fallen/i.test(lower)) {
      category = 'Dangerous or leaning pole';
      subcategory = 'Damaged electric post / live wire hazard';
      urgency = 'EMERGENCY';
      affectedPopulation = 'Public pedestrian walkway / School zone';
    } else {
      category = 'Streetlight not working';
      subcategory = 'Bulb fused / no power';
      urgency = 'MEDIUM';
      affectedPopulation = 'Local commuters and street residents';
    }
  } else if (pwdRegex.test(lower)) {
    matchedCivicKeyword = true;
    deptCode = 'PWD';
    category = 'Road damage or pothole';
    subcategory = /footpath|पादचारी|फूटपाथ|फुटपाथ/i.test(lower)
      ? 'Footpath / pavement damage'
      : 'Tar road depression / pothole';
    urgency = /अपघात|दुर्घटना|accident|खोल|गंभीर|गहरा|फिसल|शाळेजवळ|स्कूल|hospital/i.test(lower) ? 'HIGH' : 'MEDIUM';
    affectedPopulation = 'Vehicular commuters and pedestrians';
  } else if (swmRegex.test(lower) || isIllegalDumping) {
    matchedCivicKeyword = true;
    deptCode = 'SWM';
    if (isIllegalDumping) {
      category = 'Illegal garbage dumping';
      subcategory = 'Commercial / open lot dumping';
      urgency = 'HIGH';
      affectedPopulation = 'Public health risk for locality';
    } else if (/overflow|कुंडी|साचल|साचले|भरून|फैल|जमा हो|saachla/i.test(lower)) {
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
  } else if (sensitive) {
    matchedCivicKeyword = true;
    deptCode = 'SWM';
    category = isCorruption
      ? 'Corruption / Bribery Vigilance'
      : isEnforcementOrTownPlanning
      ? 'Unauthorized Construction / Encroachment'
      : 'Illegal garbage dumping';
    subcategory = 'Senior Officer Direct Review';
    urgency = 'HIGH';
  }

  return {
    detectedLang,
    deptCode,
    category,
    subcategory,
    urgency,
    affectedPopulation,
    sensitive,
    public_safety_flag,
    legal_or_enforcement_flag,
    matchedCivicKeyword,
    locationText,
    hasWardNumber,
    hasLandmark,
  };
}

/**
 * Detects natural Marathi / Hindi / English conversational utterances that should be answered
 * warmly in conversation rather than immediately forcing a Grievance Confirmation Card.
 */
export function detectChatbotConversationalReply(
  raw: string,
  language: string,
  hasDraftInHistory: boolean
): {
  intent: 'GREETING' | 'CONVERSATIONAL_HELP' | 'DRAFT_EDIT_HINT' | 'CONFIRM_HINT' | 'NEED_DETAILS';
  reply: string;
  quickReplies: string[];
} | null {
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  const civicCheck = classifyCivicGrievance(trimmed);

  // Never hijack actual civic complaints that mention real civic issues or sensitive terms!
  if (civicCheck.matchedCivicKeyword) {
    return null;
  }

  // 1. Draft Edit Follow-up ("स्थळ बदला", "माहिती बदला", "चूक झाली", "edit location")
  if (
    /(?:स्थळ बदला|पत्ता बदला|माहिती बदला|माहिती दुरुस्त|बदलायची|चुकल|edit location|change location|change address|edit draft|update details)/i.test(
      lower
    )
  ) {
    return {
      intent: 'DRAFT_EDIT_HINT',
      reply:
        language === 'en'
          ? 'Sure! Click **"बदला" (Edit)** on the Confirmation Card above to directly modify the location, description, or urgency—or simply type the corrected ward/landmark right here.'
          : language === 'hi'
          ? 'ज़रूर! आप ऊपर दिए गए कार्ड पर **"बदला" (Edit)** बटन दबाकर स्थान या विवरण सुधार सकते हैं, या यहीं सही वार्ड व पता लिखें।'
          : 'नक्कीच! आपण वरील नागरिक सत्यापन कार्डवरील **"बदला" (Edit)** बटनावर क्लिक करून स्थळ, वर्णन किंवा तातडीची पातळी थेट बदलू शकता—किंवा येथेच अचूक प्रभाग आणि खूण लिहा.',
      quickReplies:
        language === 'en'
          ? ['Ward 1, Near Bus Stand', 'Add photo evidence', 'Start new grievance']
          : ['प्रभाग १, शिवाजी नगर चौक', 'फोटो कसा जोडायचा?', 'नवीन तक्रार नोंदवा'],
    };
  }

  // 2. Confirm Submission Follow-up ("होय, तक्रार दाखल करा", "सबमिट करा", "Confirm and submit")
  // or generic "Submit a complaint" / "नवीन तक्रार नोंदवा" / "शिकायत दर्ज करें" starter
  if (
    /(?:होय.*दाखल करा|तक्रार दाखल करा|सबमिट करा|पुष्टी करा|confirm and submit|yes.*submit|submit\s+(?:a\s+|new\s+)?complaint|file\s+(?:a\s+|new\s+)?complaint|lodge\s+(?:a\s+|new\s+)?(?:complaint|grievance)|नवीन तक्रार नोंदवा|तक्रार नोंदवायची|नई शिकायत दर्ज|शिकायत दर्ज करें)/i.test(
      lower
    ) &&
    trimmed.length <= 65
  ) {
    const isConfirmAction =
      /(?:होय.*दाखल करा|सबमिट करा|पुष्टी करा|confirm and submit|yes.*submit)/i.test(lower);
    return {
      intent: isConfirmAction ? 'CONFIRM_HINT' : 'NEED_DETAILS',
      reply:
        hasDraftInHistory && isConfirmAction
          ? language === 'en'
            ? 'Please click the green **"Confirm & Submit"** button inside the Confirmation Card above to officially register your complaint and receive your tracking token.'
            : language === 'hi'
            ? 'आपकी शिकायत दर्ज करने के लिए ऊपर दिए गए सत्यापन कार्ड में हरे **"तक्रार दाखल करा"** बटन पर क्लिक करें।'
            : 'आपली तक्रार अधिकृतपणे नोंदवण्यासाठी वरील सत्यापन कार्डमधील हिरव्या **"तक्रार दाखल करा"** या बटनावर क्लिक करा. लगेच तुम्हाला ट्रॅकिंग टोकन क्रमांक मिळेल.'
          : language === 'en'
          ? 'I am ready to help you register your grievance! Before we can submit, please provide:\n1. **Issue description** (e.g., water leak, pothole, garbage, streetlight)\n2. **Ward number** (e.g., Ward 4)\n3. **Address / nearby landmark** (e.g., Near Central Bus Stand, Shivaji Nagar)'
          : language === 'hi'
          ? 'मैं आपकी शिकायत दर्ज करने के लिए तैयार हूँ! सबमिट करने से पहले कृपया ये विवरण बताएं:\n1. **समस्या का विवरण** (जैसे कचरा, पानी, सड़क, स्ट्रीटलाइट)\n2. **वार्ड क्रमांक** (जैसे वार्ड 4)\n3. **पता / मुख्य पहचान (लैण्डमार्क)** (जैसे शिवाजी नगर बस स्टैंड के पास)'
          : 'मी तुमची तक्रार नोंदवण्यासाठी तयार आहे! तक्रार दाखल करण्यापूर्वी कृपया खालील माहिती द्या:\n1. **समस्येचे वर्णन** (उदा. पाणी गळती, खड्डे, कचरा, पथदिवे)\n2. **प्रभाग / वॉर्ड क्रमांक** (उदा. प्रभाग ४)\n3. **पत्ता / जवळचा लँडमार्क** (उदा. शिवाजी नगर, बस स्टँड जवळ)',
      quickReplies:
        language === 'en'
          ? ['Garbage not collected for 3 days, Ward 1, Shivaji Nagar', 'Water pipeline leaking, Ward 4, near Bus Stand']
          : language === 'hi'
          ? ['हमारे मोहल्ले में 3 दिन से कचरा नहीं उठा, वार्ड 1, शिवाजी नगर', 'नल की पाइपलाइन फूट गई है, वार्ड 4, बस स्टैंड के पास']
          : ['आमच्या गल्लीत ३ दिवसांपासून कचरा साचला आहे, प्रभाग १, शिवाजी नगर', 'पाण्याची पाईपलाईन फुटली आहे, प्रभाग ४, बस स्टँड जवळ'],
    };
  }

  // 3. Fluent Marathi / Hindi / English Greetings & Openers (even 4-15 words long!)
  const isConversationalGreeting =
    /^(?:hello|hi|hey|good morning|good afternoon|good evening|namaste|namaskar|नमस्कार|नमस्ते|प्रणाम|राम राम|जय महाराष्ट्र|हॅलो|हेलो|कसे आहात|कसा आहेस|काय चाललंय|कैसे हैं|क्या हाल)/i.test(
      trimmed
    ) ||
    /(?:माहिती हवी|मदत हवी|बोलू शकतो का|मदत कराल का|तक्रार कशी नोंदव|कशी तक्रार|कसे वापरायचे|शिकायत कैसे दर्ज|कैसे दर्ज करें|मदद चाहिए|जानकारी चाहिए|how to file|how do i use|help me|need help)/i.test(
      lower
    );

  if (isConversationalGreeting && trimmed.split(/\s+/).length <= 16) {
    return {
      intent: 'GREETING',
      reply:
        language === 'hi'
          ? 'नमस्ते! मैं **जनसहाय्यक AI मित्र** हूँ। 🏛️\n\nआप मुझसे सहज भाषा में बात कर सकते हैं। अपनी नगर पालिका संबंधी समस्या (जैसे पानी, सड़क के गड्ढे, कचरा, गटर या स्ट्रीटलाइट) लिखकर या बोलकर बताएं, या किसी पुराने टोकन की स्थिति पूछें।'
          : language === 'en'
          ? 'Hello! I am **JanSahayak AI Mitra**. 🏛️\n\nTell me your municipal issue in plain language (water supply, potholes, drainage, streetlights, garbage, or vigilance) along with your ward/landmark, and I will prepare a verified ticket draft for you.'
          : 'नमस्कार! मी **जनसहाय्यक AI मित्र** आहे. 🏛️\n\nआपण माझ्याशी अस्सल मराठीत मोकळेपणाने संवाद साधू शकता. आपल्या भागातील कोणतीही नागरी समस्या (उदा. **पिण्याचे पाणी, रस्त्यावरील खड्डे, गटार तुंबणे, पथदिवे बंद, किंवा कचरा**) व ठिकाण लिहा किंवा बोलून सांगा—मी लगेच तक्रार मसुदा तयार करीन!',
      quickReplies:
        language === 'en'
          ? ['Water leak in Ward 2', 'Potholes near Station Road', 'How does redressal work?']
          : language === 'hi'
          ? ['हमारे मोहल्ले में कचरा गाड़ी नहीं आई', 'नल में गंदा पानी आ रहा है', 'निवारण प्रक्रिया क्या है?']
          : ['पाण्याची पाईपलाईन फुटली आहे', 'रस्त्यावर खूप खड्डे पडले आहेत', 'तक्रार प्रक्रिया सांगा'],
    };
  }

  // 4. Non-grievance short unclear remark (less than 4 words, zero civic keywords, e.g. "धन्यवाद", "ओके", "test", "काय बोलू?")
  if (
    /^(?:ok|okay|thanks|thank you|dhanyawad|धन्यवाद|शुक्रिया|आभारी|ठीक आहे|ठीक है|बरोबर|ओके|अच्छा|समजले|समझ गया|हो|नाही|नहीं|काय|test|testing)$/i.test(
      trimmed
    ) ||
    (trimmed.split(/\s+/).length <= 3 && !/[\u0900-\u097F]/.test(trimmed) && !MINGLISH_RE.test(lower))
  ) {
    return {
      intent: 'NEED_DETAILS',
      reply:
        language === 'en'
          ? 'Understood! Whenever you are ready, please tell me the civic issue and location (ward/landmark), or paste a complaint token (`MH-MC-...`) to check its status.'
          : language === 'hi'
          ? 'ठीक है! जब भी आप तैयार हों, कृपया अपनी समस्या और स्थान (वार्ड/पता) बताएं या स्टेटस देखने के लिए टोकन नंबर लिखें।'
          : 'ठीक आहे! आपण तयार असाल तेव्हा आपल्या प्रभागातील समस्या व पत्ता सांगा, किंवा जुन्या तक्रारीची स्थिती पाहण्यासाठी टोकन क्रमांक (`MH-MC-...`) लिहा.',
      quickReplies:
        language === 'en'
          ? ['Submit new complaint', 'Check complaint status', 'Helpline numbers']
          : ['पाण्याची तक्रार नोंदवा', 'रस्त्याचे खड्डे तक्रार', 'हेल्पलाइन नंबर काय आहे?'],
    };
  }

  return null;
}
