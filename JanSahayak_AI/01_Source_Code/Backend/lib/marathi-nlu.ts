/**
 * Master Marathi, Minglish, Hindi & English Civic NLU Lexicon and Intent Utilities.
 * Ensures accurate, deterministic offline classification and natural Marathi chat comprehension
 * even when Live Google Gemini API is not configured or unavailable.
 */

export type DeptCode = 'SWM' | 'SAN' | 'WTR' | 'PWD' | 'ELE' | 'GENERAL';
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
    /(?:ward|prabhag|प्रभाग|प्र\.?\s*क्र\.?|वार्ड|वॉर्ड)\s*(?:number|num|no\.?|क्र\.?|नं\.?|क्रमांक)?\s*(?:is|=|:|-|#)?\s*[0-9०-९]{1,3}|(?:\b[0-9०-९]{1,3}\s*(?:st|nd|rd|th)?\s*(?:ward|prabhag|वार्ड|वॉर्ड|प्रभाग)\b)/i.test(
      combined
    );

  const hasLandmark =
    /(?:near|opp|opposite|behind|beside|back\s*side|front\s*of|side\s*of|chowk|chauk|mandir|temple|school|skool|scool|college|hospital|hosp|station|stand|depot|naka|road|marg|nag[ae]r|neg[ae]r|ngar|col(?:o)?ny|lane|galli|gali|mohalla|mohla|market|bazar|bazaar|bjar|mandi|sector|phase|plot|flat|house|building|society|socity|complex|gate|bridge|flyover|circle|square|corner|cross|avenue|park|garden|ground|bus|railway|metro|petrol|pump|bank|office|mall|tower|block|main|street|st\.?|बस्ती|मोहल्ला|मोहल्ले|गल्ली|गली|चौक|मंदिर|शाळा|स्कूल|महाविद्यालय|हॉस्पिटल|दवाखाना|अस्पताल|स्टेशन|स्टँड|नाका|रोड|सड़क|मार्ग|नगर|कॉलनी|बाजार|मार्केट|सेक्टर|जवळ|पास|सामने|समोर|समोरील|शेजारी|बगल|मागे|पीछे|येथे|परिसरात|क्षेत्र)/i.test(
      combined
    );

  if (provided) {
    return { locationText: provided, hasWardNumber, hasLandmark };
  }

  // Try matching rich Marathi/Minglish/English ward + locality phrases
  const wardMatch = raw.match(
    /(?:प्रभाग|वार्ड|वॉर्ड|ward|prabhag)\s*(?:क्र\.?|नं\.?|number|num|no\.?|क्रमांक)?\s*(?:is|=|:|-|#)?\s*[0-9०-९]{1,3}(?:\s*[,/-]?\s*[A-Za-z0-9\u0900-\u097F\s.-]{2,35})?/i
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
    /accident|fatal|electric shock|sparks|live wire|exposed\s+wire|damaged\s+electrical\s+cable|hanging\s+(?:wire|cable)|missing\s+manhole|uncovered\s+manhole|open\s+manhole|अपघात|दुर्घटना|जीव धोक्यात|जान को खतरा|धोकादायक|खतरनाक|शॉक|करंट|विजेचा झटका|तारा तुट|तार टूट|जिवंत तार|उघडी गटार|उघडा मॅनहोल|खुला मैनहोल|मॅनहोल.*झाकण|मैनहोल.*ढक्कन|चिंगारी|धोका|खचला|फिसल/i.test(
      lower
    );

  // V1–V4 Category Master Sensitive Coverage (all 16 sensitive=True categories, EN/MR/HI):
  // C005, C010, C012, C017, C018, C020, C025, C026, C030, C036, C037, C040, C043, C046, C049, C060
  const isV4SensitiveTopic =
    /(?:water\s+quality|unusual\s+(?:colou?r|smell)|contaminated\s+water|dirty\s+water|foul\s+smell.*water|दुषित\s*पाणी|दूषित\s*(?:पाणी|पानी)|गढूळ\s*पाणी|गंदा\s*पानी|पिवळे\s*पाणी)/i.test(lower) || // C005
    /(?:exposed\s+(?:live\s+)?wire|electrical\s+hazard|damaged\s+electrical\s+cable|hanging\s+(?:electrical\s+)?(?:wire|cable)|live\s+wire|electric\s+shock|विजेची\s*तार|विजेचा\s*झटका|जिवंत\s*तार|तारा\s*लटक)/i.test(lower) || // C010
    /(?:unsafe\s+public\s+sanitation|public\s+toilet.*not\s+(?:being\s+)?clean|filthy\s+public\s+toilet|सार्वजनिक\s*शौचालय.*घाण|शौचालय.*दुर्गंधी)/i.test(lower) || // C012
    /(?:women[\s-]+safety|women\s+harassment|harassment|eve\s*teasing|stalking|molestation|domestic\s+violence|महिला\s*सुरक्षा|छेडछाड|छेड़छाड़)/i.test(lower) || // C017
    /(?:child[\s-]+(?:safety|protection)|child\s+(?:labour|labor|abuse|marriage)|missing\s+child|बाल\s*(?:सुरक्षा|संरक्षण|कामगार|श्रम|विवाह))/i.test(lower) || // C018
    /(?:(?:zp|government|govt\.?)\s+school|classroom\s+roof|school\s+(?:washroom|toilet|infrastructure|meal)|mid.?day\s+meal|mdms|शाळेची\s*इमारत|वर्गखोली|शालेय\s*पोषण\s*आहार|मध्यान्ह\s*भोजन)/i.test(lower) || // C020 & C040
    /(?:ration\s+(?:shop|distribution|card)|pds\s+dealer|fair\s+price\s+shop|रेशन\s*(?:दुकान|कार्ड)|राशन\s*(?:दुकान|कार्ड)|रास्त\s*भाव)/i.test(lower) || // C025 & C049
    /(?:public\s+safety\s+threat|safety\s+concern.*confidential|violent\s+threat|death\s+threat|life\s+threat|armed\s+threat|retaliation|whistleblower|धमकी|मारहाण|जीवाला\s*धोका|जान\s*का\s*खतरा|सूड|प्रतिशोध)/i.test(lower) || // C026 & C060
    /(?:confidential\s+medical|medical[\s-]+service\s+access|denied\s+treatment|refused\s+treatment|गोपनीय\s*वैद्यकीय|उपचार\s*नाकारले|इलाज\s*से\s*मना)/i.test(lower) || // C030
    /(?:medical\s+waste|bio[\s-]?medical\s+waste|clinical\s+waste|hospital\s+waste|बायोमेडिकल|वैद्यकीय\s*कचरा|मेडिकल\s*वेस्ट)/i.test(lower) || // C036
    /(?:portal\s+data\s+exposure|data\s+exposure|data\s+leak|data\s+breach|personal\s+data\s+exposed|डेटा\s*लीक|माहिती\s*उघड)/i.test(lower) || // C037
    /(?:missing\s+manhole|manhole\s+cover|open\s+manhole|uncovered\s+manhole|उघडा\s*मॅनहोल|खुला\s*मैनहोल|मॅनहोल.*झाकण|मैनहोल.*ढक्कन)/i.test(lower) || // C043
    /(?:clinic\s+cold\s+storage|vaccine\s+(?:storage|freezer|cold)|cold\s+chain|कोल्ड\s*स्टोरेज|लस\s*साठवणूक|वैक्सीन\s*स्टोरेज)/i.test(lower); // C046

  let sensitive = isIllegalDumping || isCorruption || isEnforcementOrTownPlanning || isV4SensitiveTopic;
  let legal_or_enforcement_flag = isIllegalDumping || isCorruption || isEnforcementOrTownPlanning;
  let public_safety_flag =
    isHarassmentOrSafety || /leaning pole|open manhole|missing\s+manhole|उघड.*मॅनहोल|खुला.*मैनहोल|उघड.*गटार/i.test(lower);

  // Master Marathi + Minglish + Hindi + English Department Regex Patterns
  const sanRegex =
    /सांडपाणी|गंदा पानी|गटार|गटारे|गटारी|गटर|नाली|नालिया|नाल्या|मॅनहोल|मैनहोल|चेंबर|चैंबर|मोरी|ड्रेनेज|मलनिस्सारण|सीवर|शौचालय|संडास|स्वच्छतागृह|तुंब|जाम|ओव्हरफ्लो|बह रहा|दुर्गंधी|बदबू|डास|मच्छर|gutter|drain|sewage|drainage|manhole|toilet|gatar|nali|sandpani|chamber|tumble|durgandhi/i;
  const waterRegex =
    /पिण्या|पीने का|नळ|नल|नळा|पाणीपुरवठा|जलापूर्ति|पाइप|पाईप|जलवाहिनी|टाकी|टंकी|जलकुंभ|बोरवेल|टंचाई|किल्लत|गढूळ|गंदा और|मटमैला|दुषित पाणी|दूषित पाणी|दूषित पानी|गळती|गळत|रिसाव|फुटल|फूट|टूट|\bwater\b|\bpipeline\b|\bleakage\b|\bborewell\b|\bshortage\b|\bcontaminated\b|\bpani\b|\bpanyachi\b|\bpanyacha\b|\bnalala\b|\bgalati\b|\btutli\b|\bfutli\b|(?<!सांड|गंदा\s)पाणी|(?<!गंदा\s|गंदे\s)पानी|(?<!सांड)पाण्या/i;
  const eleRegex =
    /\blights?\b|\bstreetlights?\b|\blamps?\b|\bbulbs?\b|\bpoles?\b|\belectric(?:ity|al)?\b|\bwires?\b|\btransformers?\b|\bdark(?:ness)?\b|दिवा|दिवे|पथदिव|स्ट्रीटलाईट|स्ट्रीट लाइट|बत्ती|लाईट|लाइट|बल्ब|खांब|खंभा|खंभे|पोल|वीज|विद्युत|बिजली|विजे|तारा|तार|वायर|ट्रान्सफॉर्मर|ट्रांसफार्मर|अंधार|अंधेरा|काळोख|शॉक|करंट|चिंगारी|स्पार्क|झुकल|झुका|\bdiva\b|\bdive\b|\bpathdive\b|\bkhamb\b|\bvij\b|\bandhar\b|\bkalokh\b/i;
  const pwdRegex =
    /road|pothole|footpath|pavement|asphalt|bridge|speed\s*breaker|रस्ता|रस्ते|रस्त्या|सड़क|रोड|खड्डा|खड्डे|खड्ड्या|गड्ढा|गड्ढे|पादचारी|फूटपाथ|फुटपाथ|डांबर|खचला|धंस|गतीरोधक|स्पीड ब्रेकर|बांधकाम|पूल|पुल|rasta|raste|rastyavar|khadda|khadde|damar/i;
  const swmRegex =
    /garbage|waste|trash|bin|dump|litter|sweeping|dead animal|कचरा|कचऱ्या|कचरे|कचराकुंडी|कूड़ा|कूड़े|घंटागाडी|कचरा गाड़ी|गाड़ी नहीं आई|केरकचरा|सफाई|झाडू|मृत जनावर|डम्पिंग|घाण|गंदगी|साचला|साचली|साचले|उचलल|उचलला|उठाया नहीं|गाडी आली नाही|kachra|ghantagadi|saachla/i;

  let deptCode: DeptCode = 'GENERAL';
  let category = 'General Municipal Grievance';
  let subcategory = 'General Issue';
  let urgency: UrgencyLevel = 'MEDIUM';
  let affectedPopulation = 'Neighborhood residents (10-50 households)';
  let matchedCivicKeyword = false;

  // Directory-backed statutory categories (D004, D006–D020) checked BEFORE generic infra regexes
  // so e.g. "school roof leaking rainwater" routes to Education (C020/D011), not Water Supply.
  const isWomenSafety =
    /women[\s-]+(?:safety|harassment)|eve\s*teasing|stalking|molestation|domestic\s+violence|महिला\s*सुरक्षा|छेडछाड|छेड़छाड़|महिला\s*उत्पीड़न|महिलांशी\s*गैरवर्तन/i.test(lower);
  const isChildSafety =
    /child[\s-]+(?:labour|labor|safety|abuse|protection|marriage)|missing\s+child|बालकामगार|बाल\s*श्रम|बाल\s*संरक्षण|बाल\s*विवाह/i.test(lower);
  const isPublicSafetyThreat =
    /\b(?:public\s+safety\s+threat|violent\s+threat|death\s+threat|life\s+threat|armed\s+threat|assault\s+danger|robbery|weapon|knife|gun|gang\s+threat)\b|धमकी|मारहाण|जीवाला\s*धोका|जान\s*का\s*खतरा/i.test(lower);
  const isConfidentialMedical =
    /confidential\s+medical|denied\s+treatment|refused\s+treatment|medical\s+negligence|उपचार\s*नाकारले|इलाज\s*से\s*मना|गोपनीय\s*वैद्यकीय/i.test(lower);
  const isEducation =
    /\b(?:zp\s+school|government\s+school|school|classroom|mid.?day\s+meal|teacher\s+absent|students['’]?\s+safety)\b|शाळा|शाळेच|वर्गखोली|जिल्हा\s*परिषद\s*शाळा|स्कूल|विद्यालय/i.test(lower) &&
    !/\b(?:near|opposite|outside|behind)\s+(?:the\s+)?[a-z\s]{0,20}school\b/i.test(lower);
  const isDisasterFlood =
    /\b(?:waterlogging|waterlogged|fallen\s+tree|tree\s+fallen|wall\s+collapse|storm\s+damage|flooded|flooding|cyclone|heavy\s+storm)\b|वादळ|झाड\s*पडले|पूर\s*आला|जलभराव|बाढ़|पेड़\s*गिर/i.test(lower);
  const isRationPds =
    /\b(?:ration\s+shop|ration\s+card|fair\s+price\s+shop|pds\s+dealer|ration|pds)\b|रेशन|राशन|रास्त\s*भाव/i.test(lower);
  const isRevenueLand =
    /\b(?:7\/12|satbara|ferfar|mutation|land\s+record|khasra)\b|सातबारा|७\/१२|फेरफार|भूमि\s*अभिलेख/i.test(lower);
  const isRevenueCert =
    /\b(?:income\s+certificate|caste\s+certificate|domicile\s+certificate|birth\s+certificate|death\s+certificate|certificate\s+(?:delay|delayed|pending)|tehsil\s+office)\b|दाखला|प्रमाणपत्र|तहसील|तलाठी/i.test(lower);
  const isPublicHealthClinic =
    /\b(?:phc|primary\s+health\s+centre|medicine\s+shortage|doctor\s+absent|dispensary|hospital|civil\s+hospital|gov(?:t\.?|ernment)\s+hospital)\b|आरोग्य\s*केंद्र|दवाखाना|रुग्णालय|अस्पताल/i.test(
      lower
    ) &&
    !/\b(?:near|opposite|opp\.?|outside|behind|beside)\s+(?:the\s+)?[a-z\s]{0,20}(?:hospital|clinic|dispensary)\b/i.test(
      lower
    );
  const isTransportBus =
    /\b(?:bus\s+stop|bus\s+shelter|bus\s+service|public\s+transport|msrtc)\b|बस\s*स्थानक|बस\s*स्टॉप|बस\s*सेवा|बस\s*अड्डा/i.test(lower);
  const isAgriculture =
    /\b(?:krishi|seed\s+quality|fertilizer|crop\s+loss|agricultural|farmer|irrigation|canal)\b|कृषी|बियाणे|खते|शेतकरी|कालवा|सिंचन|नहर|सिंचाई|किसान|खाद/i.test(lower);
  const isAnimalHusbandry =
    !/\bdead\s+animals?\b|मृत\s*जनावर/i.test(lower) &&
    /\b(?:stray\s+dogs?|street\s+dogs?|dogs?|dog\s+bites?|pupp(?:y|ies)|veterinary|vet|animal\s+hospital|livestock|stray\s+cattle|cattle|cows?|bulls?|buffalo(?:es)?|monkeys?|pigs?)\b|भटके\s*कुत्रे|पशुवैद्यकीय|कुत्रा\s*चावला|आवारा\s*कुत्ते|पशु\s*चिकित्सालय/i.test(
      lower
    );
  const isSocialJustice =
    /\b(?:old.?age\s+pension|widow\s+pension|welfare\s+scheme|scholarship|samaj\s+kalyan|pension)\b|पेन्शन|पेंशन|शिष्यवृत्ती|छात्रवृत्ति|कल्याण\s*योजना/i.test(lower);
  const isRuralDev =
    /\b(?:gram\s+panchayat|gramsevak|sarpanch)\b|ग्रामपंचायत|ग्रामसेवक|सरपंच/i.test(lower);
  const isPublicPark =
    /\b(?:public\s+park|park\s+bench|walking\s+track|nehru\s+garden|playground|garden\s+maintenance)\b|उद्यान|बगीचा|खेळाचे\s*मैदान/i.test(lower);
  const isMisroutedOrEscalated =
    /\b(?:wrong\s+department|misrouted|repeatedly\s+unresolved|multiple\s+complaints)\b|चुकीचा\s*विभाग|गलत\s*विभाग|वारंवार\s*तक्रार/i.test(lower);

  if (isWomenSafety) {
    matchedCivicKeyword = true;
    deptCode = 'SWM';
    category = 'Women and Child Welfare';
    subcategory = 'Women safety / harassment concern';
    urgency = 'EMERGENCY';
    sensitive = true;
    public_safety_flag = true;
    affectedPopulation = 'Women & public safety — confidential urgent case';
  } else if (isChildSafety) {
    matchedCivicKeyword = true;
    deptCode = 'SWM';
    category = 'Women and Child Welfare';
    subcategory = 'Child safety / protection concern';
    urgency = 'EMERGENCY';
    sensitive = true;
    public_safety_flag = true;
    affectedPopulation = 'Child protection — confidential urgent case';
  } else if (isPublicSafetyThreat) {
    matchedCivicKeyword = true;
    deptCode = 'ELE';
    category = 'Public Safety';
    subcategory = 'Threat / immediate public safety concern';
    urgency = 'EMERGENCY';
    sensitive = true;
    public_safety_flag = true;
    affectedPopulation = 'Public safety — immediate authorised review required';
  } else if (isConfidentialMedical) {
    matchedCivicKeyword = true;
    deptCode = 'SAN';
    category = 'Public Health Services';
    subcategory = 'Confidential medical-service access concern';
    urgency = 'HIGH';
    sensitive = true;
    affectedPopulation = 'Confidential medical-service access';
  } else if (isEducation) {
    matchedCivicKeyword = true;
    deptCode = 'PWD';
    category = 'Education';
    subcategory = 'Government school infrastructure issue';
    urgency = /safety|धोका|roof|छत|collapse|leaking/i.test(lower) ? 'HIGH' : 'MEDIUM';
    affectedPopulation = 'School students and teaching staff';
  } else if (isDisasterFlood) {
    matchedCivicKeyword = true;
    deptCode = 'PWD';
    category = 'Disaster Management';
    subcategory = 'Localised flooding / storm damage';
    urgency = 'EMERGENCY';
    public_safety_flag = true;
    affectedPopulation = 'Affected locality & emergency access routes';
  } else if (isRationPds) {
    matchedCivicKeyword = true;
    deptCode = 'SWM';
    category = 'Food and Civil Supplies';
    subcategory = 'Ration shop service grievance';
    urgency = 'MEDIUM';
    affectedPopulation = 'Ration card holding households';
  } else if (isRevenueLand) {
    matchedCivicKeyword = true;
    deptCode = 'PWD';
    category = 'Revenue and Land Records';
    subcategory = 'Land record correction request';
    urgency = 'MEDIUM';
    affectedPopulation = 'Property / land record applicant';
  } else if (isRevenueCert) {
    matchedCivicKeyword = true;
    deptCode = 'PWD';
    category = 'Revenue and Land Records';
    subcategory = 'Delayed certificate / record service';
    urgency = 'LOW';
    affectedPopulation = 'Citizen certificate applicant';
  } else if (isPublicHealthClinic) {
    matchedCivicKeyword = true;
    deptCode = 'SAN';
    category = 'Public Health Services';
    subcategory = 'Public health centre facility issue';
    urgency = 'HIGH';
    affectedPopulation = 'Local patients & families';
  } else if (isTransportBus) {
    matchedCivicKeyword = true;
    deptCode = 'PWD';
    category = 'Transport';
    subcategory = 'Bus stop / public transport facility issue';
    urgency = 'MEDIUM';
    affectedPopulation = 'Daily public transport commuters';
  } else if (isAgriculture) {
    matchedCivicKeyword = true;
    deptCode = 'WTR';
    category = 'Agriculture';
    subcategory = /canal|irrigation|कालवा|सिंचन|नहर|सिंचाई/i.test(lower)
      ? 'Irrigation support / canal maintenance'
      : 'Agricultural extension service request';
    urgency = /canal|irrigation|कालवा|सिंचन/i.test(lower) ? 'HIGH' : 'MEDIUM';
    affectedPopulation = 'Local farmers & agricultural households';
  } else if (isAnimalHusbandry) {
    matchedCivicKeyword = true;
    deptCode = 'SWM';
    category = 'Animal Husbandry';
    subcategory = 'Veterinary service access issue';
    urgency = /bite|चावला/i.test(lower) ? 'HIGH' : 'MEDIUM';
    affectedPopulation = 'Neighborhood residents & livestock owners';
  } else if (isSocialJustice) {
    matchedCivicKeyword = true;
    deptCode = 'SWM';
    category = 'Social Welfare';
    subcategory = 'Welfare scheme application delay';
    urgency = 'MEDIUM';
    affectedPopulation = 'Eligible welfare beneficiaries';
  } else if (isRuralDev) {
    matchedCivicKeyword = true;
    deptCode = 'PWD';
    category = 'Rural Civic Services';
    subcategory = 'Gram panchayat service issue';
    urgency = 'MEDIUM';
    affectedPopulation = 'Village residents';
  } else if (isPublicPark) {
    matchedCivicKeyword = true;
    deptCode = 'PWD';
    category = 'Municipal Civic Services';
    subcategory = 'Public park / public space maintenance';
    urgency = 'LOW';
    affectedPopulation = 'Local park visitors & families';
  } else if (isMisroutedOrEscalated) {
    matchedCivicKeyword = true;
    deptCode = 'SWM';
    category = 'District Coordination';
    subcategory = /wrong\s+department|misrouted|चुकीचा\s*विभाग|गलत\s*विभाग/i.test(lower)
      ? 'Complaint routed to wrong department'
      : 'Repeated unresolved civic issue';
    urgency = /wrong\s+department|misrouted/i.test(lower) ? 'LOW' : 'HIGH';
    affectedPopulation = 'Complainant & unresolved grievance queue';
  } else if (sanRegex.test(lower) && !/पिण्याचे पाणी|पीने का पानी|नळाला|नळाचे|नल में.*पानी|drinking water|pipeline|tap water/i.test(lower)) {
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
      : isIllegalDumping
      ? 'Illegal garbage dumping'
      : 'Sensitive / Confidential Grievance';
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
  // Never swallow a short ward/address follow-up reply (e.g., "ward number 1", "Ward 4", "Shivaji Nagar")!
  const looksLikeLocationOrWardFollowup =
    /(?:ward|prabhag|प्रभाग|वार्ड|वॉर्ड|no\.?|number|num|near|opp|behind|back\s*side|chowk|chauk|road|marg|nag[ae]r|neg[ae]r|col(?:o)?ny|bank|school|hospital|station|stand|market|bazar|bazaar|sector|lane|galli|gali)\b/i.test(
      lower
    ) || /\b[0-9०-९]{1,3}\b/.test(trimmed);

  if (
    /^(?:ok|okay|thanks|thank you|dhanyawad|धन्यवाद|शुक्रिया|आभारी|ठीक आहे|ठीक है|बरोबर|ओके|अच्छा|समजले|समझ गया|हो|नाही|नहीं|काय|test|testing)$/i.test(
      trimmed
    ) ||
    (!hasDraftInHistory &&
      !looksLikeLocationOrWardFollowup &&
      trimmed.split(/\s+/).length <= 3 &&
      !/[\u0900-\u097F]/.test(trimmed) &&
      !MINGLISH_RE.test(lower))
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
