'use client';

import { useMemo } from 'react';
import { useLanguage, type SupportedLanguage } from '@/context/LanguageContext';

export type Lang = SupportedLanguage;
type Tri = [string, string, string];

const D: Record<string, Tri> = {
  appName: ['JanSahayak AI', 'जनसहाय्यक AI', 'जनसहायक AI'],
  nagarpalika: ['Maharashtra Nagarpalika', 'महाराष्ट्र नगरपालिका', 'महाराष्ट्र नगरपालिका'],
  tagline: ['Every complaint heard. Every action visible.', 'प्रत्येक तक्रार ऐकली जाते. प्रत्येक कृती दिसते.', 'हर शिकायत सुनी जाती है। हर कार्रवाई दिखती है।'],

  login: ['Sign in', 'प्रवेश करा', 'साइन इन'],
  logout: ['Sign out', 'बाहेर पडा', 'साइन आउट'],
  email: ['Email', 'ईमेल', 'ईमेल'],
  password: ['Password', 'पासवर्ड', 'पासवर्ड'],
  signUp: ['Create account', 'खाते तयार करा', 'खाता बनाएँ'],
  fullName: ['Full name', 'पूर्ण नाव', 'पूरा नाम'],
  phone: ['Mobile number', 'मोबाईल क्रमांक', 'मोबाइल नंबर'],
  ward: ['Ward', 'प्रभाग', 'वार्ड'],
  selectWard: ['Select ward', 'प्रभाग निवडा', 'वार्ड चुनें'],
  submit: ['Submit', 'पाठवा', 'जमा करें'],
  cancel: ['Cancel', 'रद्द करा', 'रद्द करें'],
  save: ['Save', 'जतन करा', 'सहेजें'],
  search: ['Search', 'शोधा', 'खोजें'],
  filter: ['Filter', 'गाळणी', 'फ़िल्टर'],
  all: ['All', 'सर्व', 'सभी'],
  loading: ['Loading…', 'लोड होत आहे…', 'लोड हो रहा है…'],
  error: ['Something went wrong', 'काहीतरी चूकले', 'कुछ गलत हुआ'],
  retry: ['Try again', 'पुन्हा प्रयत्न करा', 'पुनः प्रयास करें'],
  back: ['Back', 'मागे', 'वापस'],
  next: ['Next', 'पुढे', 'आगे'],
  view: ['View', 'पहा', 'देखें'],
  status: ['Status', 'स्थिती', 'स्थिति'],
  priority: ['Priority', 'प्राधान्य', 'प्राथमिकता'],
  category: ['Category', 'प्रकार', 'श्रेणी'],
  department: ['Department', 'विभाग', 'विभाग'],
  remarks: ['Remarks', 'शेरा', 'टिप्पणी'],
  optional: ['optional', 'ऐच्छिक', 'ऐच्छिक'],
  language: ['Language', 'भाषा', 'भाषा'],
  noData: ['Nothing here yet', 'अजून काही नाही', 'अभी कुछ नहीं'],
  or: ['or', 'किंवा', 'या'],
  continueWithGoogle: ['Continue with Google', 'Google ने पुढे जा', 'Google से जारी रखें'],
  citizenPortal: ['Citizen Portal', 'नागरिक पोर्टल', 'नागरिक पोर्टल'],
  adminPortal: ['Administration Portal', 'प्रशासन पोर्टल', 'प्रशासन पोर्टल'],
  citizenPortalDesc: ['File and track your civic complaints', 'तुमच्या नागरी तक्रारी नोंदवा आणि मागोवा घ्या', 'अपनी नागरिक शिकायतें दर्ज करें और ट्रैक करें'],
  adminPortalDesc: ['For Nagarpalika officials only', 'केवळ नगरपालिका अधिकाऱ्यांसाठी', 'केवल नगरपालिका अधिकारियों के लिए'],
  demoAccounts: ['Demo logins', 'डेमो लॉगिन', 'डेमो लॉगिन'],
  useThis: ['Use', 'वापरा', 'उपयोग करें'],
  notOfficial: ['This account is not registered as an official. Use the Citizen Portal.', 'हे खाते अधिकारी म्हणून नोंदलेले नाही. नागरिक पोर्टल वापरा.', 'यह खाता अधिकारी के रूप में पंजीकृत नहीं है। नागरिक पोर्टल का उपयोग करें।'],
  notCitizen: ['Official accounts must use the Administration Portal.', 'अधिकारी खात्यांनी प्रशासन पोर्टल वापरावे.', 'अधिकारी खातों को प्रशासन पोर्टल का उपयोग करना चाहिए।'],

  navHome: ['Home', 'मुखपृष्ठ', 'होम'],
  navChat: ['AI Assistant', 'AI सहाय्यक', 'AI सहायक'],
  navNew: ['File grievance', 'तक्रार नोंदवा', 'शिकायत दर्ज करें'],
  navMine: ['My grievances', 'माझ्या तक्रारी', 'मेरी शिकायतें'],
  navTrack: ['Track token', 'टोकनने मागोवा', 'टोकन से ट्रैक'],
  navTransparency: ['Transparency board', 'पारदर्शकता फलक', 'पारदर्शिता बोर्ड'],
  navNotices: ['Notices', 'सूचना', 'सूचनाएँ'],
  navProfile: ['My profile', 'माझे प्रोफाइल', 'मेरी प्रोफ़ाइल'],

  heroTitle: ['Your voice runs this city', 'तुमचा आवाज हे शहर चालवतो', 'आपकी आवाज़ यह शहर चलाती है'],
  heroSub: ['Report a civic problem in under a minute using voice, chat, or form. Track every officer action until it is fixed.', 'एका मिनिटात नागरी समस्या नोंदवा. ती सुटेपर्यंत प्रत्येक कृतीचा मागोवा घ्या.', 'एक मिनट में नागरिक समस्या दर्ज करें। हल होने तक हर कार्रवाई ट्रैक करें।'],
  quickActions: ['Quick actions', 'त्वरित कृती', 'त्वरित कार्रवाई'],
  myOpen: ['Open cases', 'सुरू तक्रारी', 'खुले मामले'],
  myResolved: ['Resolved', 'निकाली काढलेल्या', 'हल किए गए'],
  cityPulse: ['City pulse this month', 'या महिन्याची शहर नोंद', 'इस महीने की शहर नब्ज'],
  recentNotices: ['Latest notices', 'ताज्या सूचना', 'नवीनतम सूचनाएँ'],
  yourCases: ['Recent cases', 'अलीकडच्या तक्रारी', 'हालिया मामले'],
  viewAll: ['View all', 'सर्व पहा', 'सभी देखें'],

  stepCategory: ['What is the problem?', 'समस्या काय आहे?', 'समस्या क्या है?'],
  stepDetails: ['Describe it', 'तपशील द्या', 'विवरण दें'],
  stepLocation: ['Where is it?', 'कुठे आहे?', 'कहाँ है?'],
  stepEvidence: ['Add evidence', 'पुरावा जोडा', 'साक्ष्य जोड़ें'],
  stepReview: ['Review & submit', 'तपासून पाठवा', 'जाँचकर जमा करें'],
  titleLabel: ['Short title', 'लहान शीर्षक', 'छोटा शीर्षक'],
  descLabel: ['Full description', 'सविस्तर माहिती', 'पूर्ण विवरण'],
  addressLabel: ['Street / area', 'रस्ता / भाग', 'सड़क / क्षेत्र'],
  landmarkLabel: ['Nearby landmark', 'जवळची खूण', 'नज़दीकी स्थल'],
  photoLabel: ['Photo of the problem', 'समस्येचा फोटो', 'समस्या की फ़ोटो'],
  uploadPhoto: ['Upload photo', 'फोटो अपलोड करा', 'फ़ोटो अपलोड करें'],
  submitGrievance: ['Submit grievance', 'तक्रार पाठवा', 'शिकायत जमा करें'],
  submitted: ['Grievance registered', 'तक्रार नोंदवली', 'शिकायत दर्ज हुई'],
  yourToken: ['Your tracking token', 'तुमचा ट्रॅकिंग टोकन', 'आपका ट्रैकिंग टोकन'],
  slaPromise: ['Promised resolution', 'अपेक्षित निराकरण', 'अपेक्षित समाधान'],

  timeline: ['Action timeline', 'कृती कालरेषा', 'कार्रवाई टाइमलाइन'],
  evidence: ['Evidence', 'पुरावा', 'साक्ष्य'],
  feedbackTitle: ['Rate the resolution', 'निराकरणाला गुण द्या', 'समाधान को रेट करें'],
  feedbackSub: ['Your rating decides the ward performance score.', 'तुमचे गुण प्रभाग कामगिरी ठरवतात.', 'आपकी रेटिंग वार्ड प्रदर्शन तय करती है।'],
  sendFeedback: ['Submit & close', 'पाठवा आणि बंद करा', 'जमा करें और बंद करें'],
  reopen: ['Not fixed — reopen', 'दुरुस्त नाही — पुन्हा उघडा', 'ठीक नहीं — पुनः खोलें'],
  upvote: ['I face this too', 'मलाही ही अडचण आहे', 'मुझे भी यह समस्या है'],
  slaLeft: ['left', 'बाकी', 'बाकी'],
  slaOver: ['overdue', 'मुदत संपली', 'समय बीता'],
  trackPlaceholder: ['Enter token e.g. MH-MC-2026-00101', 'टोकन टाका उदा. MH-MC-2026-00101', 'टोकन दर्ज करें जैसे MH-MC-2026-00101'],

  transparencyTitle: ['Public transparency board', 'सार्वजनिक पारदर्शकता फलक', 'सार्वजनिक पारदर्शिता बोर्ड'],
  transparencySub: ['Every public complaint, its stage and its SLA — open to all residents.', 'प्रत्येक सार्वजनिक तक्रार, तिचा टप्पा आणि SLA — सर्व रहिवाशांसाठी खुले.', 'हर सार्वजनिक शिकायत, उसका चरण और SLA — सभी निवासियों के लिए खुला।'],
  wardLeaderboard: ['Ward performance', 'प्रभाग कामगिरी', 'वार्ड प्रदर्शन'],
  deptPerformance: ['Department SLA', 'विभाग SLA', 'विभाग SLA'],
  resolvedRate: ['Resolution rate', 'निराकरण दर', 'समाधान दर'],

  kpiTotal: ['Total grievances', 'एकूण तक्रारी', 'कुल शिकायतें'],
  kpiOpen: ['Awaiting action', 'कार्यवाही बाकी', 'कार्रवाई शेष'],
  kpiBreached: ['SLA breached', 'SLA भंग', 'SLA उल्लंघन'],
  kpiAtRisk: ['Due within 24h', '24 तासांत देय', '24 घंटे में देय'],
  kpiSla: ['SLA compliance', 'SLA पालन', 'SLA अनुपालन'],
  kpiSatisfaction: ['Citizen satisfaction', 'नागरिक समाधान', 'नागरिक संतुष्टि'],
  kpiAvg: ['Avg resolution', 'सरासरी निराकरण', 'औसत समाधान'],

  clerkTitle: ['Walk-in & phone intake', 'प्रत्यक्ष व फोन नोंदणी', 'वॉक-इन और फ़ोन पंजीकरण'],
  clerkSub: ['Register a complaint on behalf of a citizen and hand over the token receipt.', 'नागरिकावतीने तक्रार नोंदवा आणि टोकन पावती द्या.', 'नागरिक की ओर से शिकायत दर्ज करें और टोकन रसीद दें।'],
  todayIntake: ['Registered today', 'आज नोंदवलेल्या', 'आज दर्ज'],
  channel: ['Channel', 'माध्यम', 'माध्यम'],
  citizenName: ['Citizen name', 'नागरिकाचे नाव', 'नागरिक का नाम'],

  deskTitle: ['Triage & assignment', 'छाननी व नियुक्ती', 'छँटाई और नियुक्ति'],
  deskSub: ['Verify, classify and route new grievances to the right engineer.', 'नवीन तक्रारी तपासून योग्य अभियंत्याकडे पाठवा.', 'नई शिकायतों को जाँचकर सही अभियंता को भेजें।'],
  assignTo: ['Assign to', 'नियुक्त करा', 'सौंपें'],
  routeCase: ['Route case', 'तक्रार पाठवा', 'मामला भेजें'],

  supTitle: ['SLA control room', 'SLA नियंत्रण कक्ष', 'SLA नियंत्रण कक्ष'],
  supSub: ['Watch deadlines, escalate laggards, confirm completed work.', 'मुदतींवर लक्ष ठेवा, विलंब वाढवा आणि पूर्ण कामे निश्चित करा.', 'समयसीमा देखें, विलंब बढ़ाएँ और पूर्ण कार्य की पुष्टि करें।'],
  escalate: ['Escalate', 'वरिष्ठांकडे पाठवा', 'एस्कलेट करें'],
  markResolved: ['Mark work complete', 'काम पूर्ण करा', 'कार्य पूर्ण चिह्नित करें'],

  fieldTitle: ['Site inspection queue', 'जागा पाहणी रांग', 'स्थल निरीक्षण क्यू'],
  fieldSub: ['Record findings, severity and a cost estimate for every assigned site.', 'प्रत्येक नेमून दिलेल्या जागेचे निष्कर्ष व खर्च नोंदवा.', 'हर आवंटित स्थल के निष्कर्ष और लागत दर्ज करें।'],
  findings: ['Inspection findings', 'पाहणी निष्कर्ष', 'निरीक्षण निष्कर्ष'],
  severity: ['Severity', 'तीव्रता', 'गंभीरता'],
  estimatedCost: ['Estimated cost (Rs)', 'अंदाजित खर्च (रु)', 'अनुमानित लागत (रु)'],
  materials: ['Materials required', 'आवश्यक साहित्य', 'आवश्यक सामग्री'],
  recommendation: ['Recommendation', 'शिफारस', 'सिफारिश'],
  submitInspection: ['Submit inspection', 'पाहणी पाठवा', 'निरीक्षण जमा करें'],

  estTitle: ['Technical estimate review', 'तांत्रिक अंदाज तपासणी', 'तकनीकी अनुमान समीक्षा'],
  estSub: ['Verify field estimates and recommend them for financial sanction.', 'क्षेत्र अंदाज तपासून आर्थिक मंजुरीसाठी शिफारस करा.', 'क्षेत्र अनुमान जाँचकर वित्तीय स्वीकृति हेतु सिफारिश करें।'],
  recommend: ['Recommend for sanction', 'मंजुरीसाठी शिफारस', 'स्वीकृति हेतु सिफारिश'],
  sendBack: ['Send back for revision', 'फेरतपासणीसाठी परत', 'संशोधन हेतु वापस'],
  approvedAmount: ['Approved amount (Rs)', 'मंजूर रक्कम (रु)', 'स्वीकृत राशि (रु)'],

  queue: ['In queue', 'रांगेत', 'क्यू में'],
  signedInAs: ['Signed in as', 'यांच्या नावाने', 'इस रूप में'],
  noAccess: ['You do not have access to this section.', 'या विभागात तुम्हाला प्रवेश नाही.', 'आपको इस अनुभाग तक पहुँच नहीं है।'],
  navOverview: ['Command centre', 'कमांड सेंटर', 'कमांड सेंटर'],
};

const STATUS: Record<string, Tri> = {
  open: ['Open', 'सुरू', 'खुला'],
  in_progress: ['In progress', 'प्रगतीपथावर', 'प्रगति में'],
  resolved: ['Resolved', 'निराकरण झाले', 'हल हुआ'],
  closed: ['Closed', 'बंद', 'बंद'],
  rejected: ['Rejected', 'नाकारले', 'अस्वीकृत'],
  escalated: ['Escalated', 'वरिष्ठांकडे', 'एस्कलेटेड'],
};

const STAGE: Record<string, Tri> = {
  registered: ['Registered', 'नोंदले', 'पंजीकृत'],
  triaged: ['Triaged', 'वर्गीकृत', 'वर्गीकृत'],
  assigned: ['Assigned', 'नियुक्त', 'नियुक्त'],
  inspection: ['Site inspection', 'जागा पाहणी', 'स्थल निरीक्षण'],
  estimation: ['Action planned', 'कृती आराखडा', 'कार्य योजना'],
  approval: ['Awaiting sanction', 'मंजुरी प्रलंबित', 'स्वीकृति प्रतीक्षित'],
  in_progress: ['Work in progress', 'काम सुरू', 'कार्य जारी'],
  resolved: ['Work completed', 'काम पूर्ण', 'कार्य पूर्ण'],
  closed: ['Closed', 'बंद', 'बंद'],
  rejected: ['Returned / Rejected', 'परत / नाकारले', 'वापस / अस्वीकृत'],
};

const PRIORITY: Record<string, Tri> = {
  low: ['Low', 'कमी', 'कम'],
  medium: ['Medium', 'मध्यम', 'मध्यम'],
  high: ['High', 'जास्त', 'उच्च'],
  critical: ['Critical', 'अतितात्काळ', 'अत्यावश्यक'],
  emergency: ['Emergency', 'आणीबाणी', 'आपातकाल'],
};

export const CATEGORIES: { key: string; label: Tri; icon: string; deptCode: string; categoryName: string }[] = [
  { key: 'water', label: ['Water supply', 'पाणीपुरवठा', 'जल आपूर्ति'], icon: 'Droplets', deptCode: 'WTR', categoryName: 'Water Supply' },
  { key: 'drainage', label: ['Drainage & sewage', 'गटार व मलनिःसारण', 'नाली और सीवरेज'], icon: 'Waves', deptCode: 'SAN', categoryName: 'Drainage and Flooding' },
  { key: 'road', label: ['Roads & potholes', 'रस्ते व खड्डे', 'सड़क और गड्ढे'], icon: 'Construction', deptCode: 'PWD', categoryName: 'Roads and Infrastructure' },
  { key: 'streetlight', label: ['Street lights & power', 'पथदिवे व वीज', 'स्ट्रीट लाइट और बिजली'], icon: 'Lightbulb', deptCode: 'ELE', categoryName: 'Street Lighting and Electricity' },
  { key: 'garbage', label: ['Garbage & waste', 'कचरा व स्वच्छता', 'कचरा और स्वच्छता'], icon: 'Trash2', deptCode: 'SWM', categoryName: 'Sanitation and Waste' },
  { key: 'health', label: ['Public health', 'सार्वजनिक आरोग्य', 'सार्वजनिक स्वास्थ्य'], icon: 'HeartPulse', deptCode: 'SAN', categoryName: 'Public Health Services' },
  { key: 'safety', label: ['Public / Women safety', 'सार्वजनिक सुरक्षा', 'सार्वजनिक सुरक्षा'], icon: 'ShieldAlert', deptCode: 'PWD', categoryName: 'Public Safety' },
  { key: 'garden', label: ['Gardens & parks', 'उद्याने व झाडे', 'उद्यान और पेड़'], icon: 'Trees', deptCode: 'SWM', categoryName: 'Municipal Civic Services' },
  { key: 'other', label: ['Other civic issue', 'इतर नागरी समस्या', 'अन्य नागरिक समस्या'], icon: 'CircleHelp', deptCode: 'SWM', categoryName: 'District Coordination' },
];

export const DESIGNATIONS: Record<string, Tri> = {
  CITIZEN: ['Citizen', 'नागरिक', 'नागरिक'],
  CFC_CLERK: ['CFC Clerk', 'लिपिक', 'लिपिक'],
  GRIEVANCE_DESK_OPERATOR: ['Grievance Desk Officer', 'तक्रार कक्ष अधिकारी', 'शिकायत डेस्क अधिकारी'],
  DEPARTMENT_SUPERVISOR: ['Dept Supervisor', 'विभाग प्रमुख', 'विभाग प्रमुख'],
  FIELD_OFFICER: ['Field Officer / JE', 'क्षेत्र अधिकारी', 'क्षेत्र अधिकारी'],
  SENIOR_OFFICER: ['Senior Officer', 'वरिष्ठ अधिकारी', 'वरिष्ठ अधिकारी'],
  ADMIN: ['Administrator', 'प्रशासक', 'प्रशासक'],
};

const IDX: Record<Lang, number> = { en: 0, mr: 1, hi: 2 };

export function useI18n() {
  const { language, setLanguage } = useLanguage();
  const lang: Lang = language || 'en';

  return useMemo(() => {
    const i = IDX[lang] ?? 0;
    const lookup = (map: Record<string, Tri>, key: string) => (map[key] ? map[key][i] : key);

    return {
      lang,
      setLang: setLanguage,
      t: (key: string) => (D[key] ? D[key][i] : key),
      tStatus: (s: string) => lookup(STATUS, s.toLowerCase()),
      tStage: (s: string) => lookup(STAGE, s.toLowerCase()),
      tPriority: (s: string) => lookup(PRIORITY, s.toLowerCase()),
      tCategory: (s: string) => {
        const c = CATEGORIES.find((x) => x.key === s || x.categoryName.toLowerCase() === s.toLowerCase());
        return c ? c.label[i] : s;
      },
      tDesignation: (s: string) => lookup(DESIGNATIONS, s),
      pick: (obj: Record<string, unknown> | null | undefined, base: string) => {
        if (!obj) return '';
        const key = `${base}_${lang}`;
        return String(obj[key] || obj[`${base}_en`] || obj[base] || '');
      },
    };
  }, [lang, setLanguage]);
}
