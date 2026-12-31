'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Lang } from './ui-api';

type Tri = [string, string, string];

const D: Record<string, Tri> = {
  appName: ['JanSahayak AI', 'जनसहाय्यक AI', 'जनसहायक AI'],
  nagarpalika: ['Shivneri Nagarpalika, Maharashtra', 'शिवनेरी नगरपालिका, महाराष्ट्र', 'शिवनेरी नगरपालिका, महाराष्ट्र'],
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
  adminPortalDesc: ['For Nagarpalika officials only', 'केवळ नगरपालिका अधिकार्यांसाठी', 'केवल नगरपालिका अधिकारियों के लिए'],
  demoAccounts: ['Demo logins', 'डेमो लॉगिन', 'डेमो लॉगिन'],
  useThis: ['Use', 'वापरा', 'उपयोग करें'],
  notOfficial: ['This account is not registered as an official. Use the Citizen Portal.', 'हे खाते अधिकारी म्हणून नोंदलेले नाही. नागरिक पोर्टल वापरा.', 'यह खाता अधिकारी के रूप में पंजीकृत नहीं है। नागरिक पोर्टल का उपयोग करें।'],
  notCitizen: ['Official accounts must use the Administration Portal.', 'अधिकारी खात्यांनी प्रशासन पोर्टल वापरावे.', 'अधिकारी खातों को प्रशासन पोर्टल का उपयोग करना चाहिए।'],

  navHome: ['Home', 'मुखपृष्ठ', 'होम'],
  navNew: ['File grievance', 'तक्रार नोंदवा', 'शिकायत दर्ज करें'],
  navChat: ['AI Chat', 'AI चॅट', 'AI चैट'],
  navMine: ['My grievances', 'माझ्या तक्रारी', 'मेरी शिकायतें'],
  navTrack: ['Track by token', 'टोकनने मागोवा', 'टोकन से ट्रैक'],
  navTransparency: ['Transparency board', 'पारदर्शकता फलक', 'पारदर्शिता बोर्ड'],
  navNotices: ['Notices', 'सूचना', 'सूचनाएँ'],
  navProfile: ['My profile', 'माझे प्रोफाइल', 'मेरी प्रोफ़ाइल'],

  navOverview: ['Command centre', 'कमांड सेंटर', 'कमांड सेंटर'],
  navClerk: ['Clerk intake desk', 'लिपिक स्वीकृती कक्ष', 'लिपिक स्वीकृति कक्ष'],
  navDesk: ['Grievance desk', 'तक्रार कक्ष', 'शिकायत डेस्क'],
  navSupervisor: ['Supervision & SLA', 'पर्यवेक्षण आणि SLA', 'पर्यवेक्षण और SLA'],
  navField: ['Field inspection', 'क्षेत्र पाहणी', 'क्षेत्र निरीक्षण'],
  navEstimation: ['Estimate review', 'अंदाजपत्रक तपासणी', 'अनुमान समीक्षा'],
  navSanction: ['Work sanction', 'काम मंजुरी', 'कार्य स्वीकृति'],
  navExecutive: ['Executive analytics', 'कार्यकारी विश्लेषण', 'कार्यकारी विश्लेषण'],
  navStaff: ['Officer directory', 'अधिकारी सूची', 'अधिकारी निर्देशिका'],

  heroTitle: ['Your voice runs this city', 'तुमचा आवाज हे शहर चालवतो', 'आपकी आवाज़ यह शहर चलाती है'],
  heroSub: ['Report a civic problem in under a minute. Track every officer action until it is fixed.', 'एका मिनिटात नागरी समस्या नोंदवा. ती सुटेपर्यंत प्रत्येक कृतीचा मागोवा घ्या.', 'एक मिनट में नागरिक समस्या दर्ज करें। हल होने तक हर कार्रवाई ट्रैक करें।'],
  quickActions: ['Quick actions', 'त्वरित कृती', 'त्वरित कार्रवाई'],
  myOpen: ['Open cases', 'सुरू तक्रारी', 'खुले मामले'],
  myResolved: ['Resolved', 'निकाली काढलेल्या', 'हल किए गए'],
  avgDays: ['Avg. resolution', 'सरासरी वेळ', 'औसत समय'],
  cityPulse: ['City pulse this month', 'या महिन्याची शहर नोंद', 'इस महीने की शहर नब्ज'],
  recentNotices: ['Latest notices', 'ताज्या सूचना', 'नवीनतम सूचनाएँ'],
  schemeUpdatesTitle: ['Scheme updation', 'योजना अद्यतन', 'योजना अपडेट'],
  schemeUpdatesSub: [
    'Your complaint work updates (ID, date, department & officer clearance report) and municipal scheme circulars.',
    'तुमच्या तक्रारींचे कामकाज अद्यतन (क्र., दिनांक, विभाग व अधिकारी मंजुरी अहवाल) आणि नगरपालिका योजना नोंदी.',
    'आपकी शिकायतों के कार्य अपडेट (आईडी, तिथि, विभाग व अधिकारी क्लीयरेंस रिपोर्ट) और नगर निगम योजना परिपत्र।',
  ],
  schemeUpdatesEmpty: [
    'No scheme updates posted yet. Check notices for future announcements.',
    'सध्या कोणतीही योजना अद्यतने नोंदवलेली नाहीत. पुढील घोषणांसाठी सूचना पहा.',
    'अभी कोई योजना अपडेट पोस्ट नहीं किया गया है। आगामी घोषणाओं के लिए सूचनाएँ देखें।',
  ],
  yourCases: ['Your recent cases', 'तुमच्या अलीकडच्या तक्रारी', 'आपके हालिया मामले'],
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
  uploading: ['Uploading…', 'अपलोड होत आहे…', 'अपलोड हो रहा है…'],
  makePublic: ['Show on public transparency board', 'सार्वजनिक फलकावर दाखवा', 'सार्वजनिक बोर्ड पर दिखाएँ'],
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
  disputeTitle: ['Confirm resolution or dispute', 'निराकरणाची पुष्टी करा किंवा आक्षेप नोंदवा', 'समाधान की पुष्टि करें या आपत्ति दर्ज करें'],
  disputeReasonLabel: ['Reason required if disputing', 'तक्रार पुन्हा उघडायची असल्यास कारण आवश्यक', 'पुनः खोलने के लिए कारण आवश्यक है'],
  disputeReasonRequired: ['Please enter a reason (min 3 characters) to dispute and reopen this case.', 'प्रकरण पुन्हा उघडण्यासाठी कृपया कारण नमूद करा (किमान ३ अक्षरे).', 'मामला पुनः खोलने के लिए कृपया कारण दर्ज करें (कम से कम 3 अक्षर)।'],
  reopenedCountLabel: ['Reopened', 'पुन्हा उघडले', 'पुनः खोला गया'],
  timesSuffix: ['time(s)', 'वेळा', 'बार'],
  sensitiveReopenNote: ['Disputed sensitive grievances are automatically routed to Human Review.', 'संवेदनशील तक्रारींवरील आक्षेप स्वयंचलितपणे मानवी पुनरावलोकनाकडे पाठवले जातात.', 'संवेदनशील मामलों की आपत्तियाँ स्वतः मानव समीक्षा के लिए भेजी जाती हैं।'],
  aiUnverifiedLabel: ['AI-generated, not verified', 'AI-निर्मित, अद्याप पडताळलेले नाही', 'AI-जनित, सत्यापित नहीं'],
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
  kpiBudget: ['Sanctioned works', 'मंजूर कामे', 'स्वीकृत कार्य'],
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

  sanctionTitle: ['Financial sanction desk', 'आर्थिक मंजुरी कक्ष', 'वित्तीय स्वीकृति डेस्क'],
  sanctionSub: ['Sanction budget for recommended works or reject with reasons.', 'शिफारस केलेल्या कामांसाठी निधी मंजूर करा किंवा कारणासह नाकारा.', 'सिफारिश किए कार्यों हेतु बजट स्वीकृत करें या कारण सहित अस्वीकार करें।'],
  sanction: ['Sanction work', 'काम मंजूर करा', 'कार्य स्वीकृत करें'],
  reject: ['Reject', 'नाकारा', 'अस्वीकार'],

  execTitle: ['Executive performance review', 'कार्यकारी कामगिरी आढावा', 'कार्यकारी प्रदर्शन समीक्षा'],
  execSub: ['Ward, department and channel analytics for the Chief Officer.', 'मुख्याधिकार्यांसाठी प्रभाग, विभाग व माध्यम विश्लेषण.', 'मुख्य अधिकारी हेतु वार्ड, विभाग और चैनल विश्लेषण।'],
  weeklyTrend: ['Received vs closed (12 weeks)', 'प्राप्त वि. बंद (12 आठवडे)', 'प्राप्त बनाम बंद (12 सप्ताह)'],
  byCategory: ['By category', 'प्रकारानुसार', 'श्रेणी अनुसार'],
  byChannel: ['Intake channel', 'नोंदणी माध्यम', 'पंजीकरण माध्यम'],
  queue: ['In queue', 'रांगेत', 'क्यू में'],
  caseDetail: ['Case file', 'तक्रार फाइल', 'मामला फ़ाइल'],
  openCase: ['Open case file', 'फाइल उघडा', 'फ़ाइल खोलें'],
  assignedTo: ['Assigned officer', 'नियुक्त अधिकारी', 'नियुक्त अधिकारी'],
  unassigned: ['Not yet assigned', 'अजून नियुक्त नाही', 'अभी तक नहीं'],
  addNote: ['Add an internal note', 'अंतर्गत शेरा जोडा', 'आंतरिक टिप्पणी जोड़ें'],
  post: ['Post', 'जोडा', 'जोड़ें'],
  signedInAs: ['Signed in as', 'यांच्या नावाने', 'इस रूप में'],
  noAccess: ['You do not have access to this section.', 'या विभागात तुम्हाला प्रवेश नाही.', 'आपको इस अनुभाग तक पहुँच नहीं है।'],
  explainabilityTitle: ['AI Decision Explainability', 'AI निर्णय स्पष्टीकरण', 'AI निर्णय स्पष्टीकरण'],
  confidenceVsThreshold: ['Confidence vs Threshold', 'विश्वास पातळी व मर्यादा', 'विश्वास स्तर बनाम सीमा'],
  policyRuleLabel: ['Policy Rule & Reason', 'धोरण नियम व कारण', 'नीति नियम एवं कारण'],
  flagsLabel: ['Safety & Policy Flags', 'सुरक्षा व धोरण ध्वज', 'सुरक्षा एवं नीति संकेत'],
  retrievedPrecedentsLabel: ['Retrieved Historical Precedents', 'मागील संदर्भ प्रकरणे', 'पिछले संदर्भ मामले'],
  autoResolveVerdictLabel: ['Auto-Resolve Eligibility Verdict', 'स्वयं-निराकरण पात्रता निर्णय', 'स्वतः समाधान पात्रता निर्णय'],
  providerModeLabel: ['AI Provider Mode', 'AI प्रदाता पद्धत', 'AI प्रदाता मोड'],
  aiAuditRecordsLabel: ['AI_SYSTEM Audit Records', 'AI_SYSTEM लेखापरीक्षण नोंदी', 'AI_SYSTEM ऑडिट रिकॉर्ड'],
  conditionPassedLabel: ['Passed', 'पात्र', 'उत्तीर्ण'],
  conditionBlockedLabel: ['Blocked', 'प्रतिबंधित', 'अवरुद्ध'],
  viewFullTraceLabel: ['Open Decision Trace', 'संपूर्ण निर्णय ट्रेस पहा', 'पूर्ण निर्णय ट्रेस देखें'],
  publicMaskedNotice: ['Public Masked View: citizen & officer PII redacted.', 'सार्वजनिक गोपनीय दृश्य: वैयक्तिक माहिती झाकलेली आहे.', 'सार्वजनिक गोपनीय दृश्य: व्यक्तिगत जानकारी छिपाई गई है।'],
  aiSummaryLabel: ['AI Summary', 'AI सारांश', 'AI सारांश'],
  sentimentLabel: ['Sentiment', 'भावना विश्लेषण', 'भावना'],
  confidenceLabel: ['Confidence', 'विश्वास पातळी', 'विश्वास'],
  policyGateLabel: ['Policy Gate', 'धोरण नियम', 'नीति गेट'],
  duplicateGroupLabel: ['Duplicate Group', 'डुप्लिकेट गट', 'डुप्लिकेट समूह'],
  slaAlertLabel: ['SLA Alert', 'SLA सूचना', 'SLA चेतावनी'],
  priorityScoreLabel: ['Priority Score', 'प्राधान्य गुण', 'प्राथमिकता अंक'],
  duplicatesNoBoostNote: ['Submission count & upvotes excluded', 'तक्रार संख्या व अपव्होट्स ग्राह्य नाहीत', 'शिकायत संख्या व अपवोट शामिल नहीं'],
  sentimentLiveLabel: ['Live AI Model', 'थेट AI मॉडेल', 'लाइव AI मॉडल'],
  sentimentDeterministicLabel: ['Deterministic Lexicon', 'नियम-आधारित शब्दकोश', 'नियम-आधारित शब्दकोश'],
  voiceUnsupportedMsg: [
    'Voice input is not supported in this browser. Please type your grievance directly in English, Marathi, or Hindi.',
    'या ब्राउझरमध्ये व्हॉइस इनपुट उपलब्ध नाही. कृपया आपली तक्रार मराठी, हिंदी किंवा इंग्रजीत टाइप करा.',
    'इस ब्राउज़र में वॉइस इनपुट समर्थित नहीं है। कृपया अपनी शिकायत हिंदी, मराठी या अंग्रेज़ी में टाइप करें।',
  ],
  voiceFailedMsg: [
    'Speech recognition failed or microphone permission was denied. Please check mic access or type your grievance.',
    'व्हॉइस ओळख अयशस्वी झाली किंवा मायक्रोफोनची परवानगी नाकारली गेली. कृपया मायक्रोफोन तपासा किंवा टाइप करा.',
    'आवाज़ पहचान विफल रही या माइक्रोफ़ोन अनुमति अस्वीकृत हुई। कृपया माइक अनुमति जांचें या टाइप करें।',
  ],
  emailLogsTitle: ['Email Delivery Logs', 'ईमेल वितरण नोंदी', 'ईमेल वितरण लॉग'],
  emailLogsSub: [
    'Automatic admin & verified-officer email tracking, SMTP status, settings and retries.',
    'प्रणालीतील स्वयंचलित प्रशासन व प्रमाणित अधिकारी ईमेल नोंदी, सेटिंग्ज आणि पुन्हा प्रयत्न नियंत्रण.',
    'प्रशासन एवं सत्यापित अधिकारी ईमेल ट्रैकिंग, सेटिंग्स, स्थिति और पुनः प्रयास प्रबंधन।',
  ],
  retryEmailLabel: ['Retry', 'पुन्हा प्रयत्न करा', 'पुनः प्रयास करें'],
  emailModeSimulated: ['SIMULATED MODE', 'सिम्युलेटेड मोड', 'सिम्युलेटेड मोड'],
  emailModeReal: ['REAL SMTP ACTIVE', 'थेट SMTP सक्रिय', 'लाइव SMTP सक्रिय'],
  officerSettingsTitle: ['Department & Officer Notification Contacts', 'विभाग व अधिकारी ईमेल सेटिंग्ज', 'विभाग एवं अधिकारी ईमेल सेटिंग्स'],
  officerSettingsSub: [
    'Admin-configured department and officer addresses receive assignment notifications directly (verification optional). Seeded directory emails are never used.',
    'प्रशासकाने नोंदवलेले विभाग व अधिकारी ईमेल पत्ते थेट नियुक्ती सूचना प्राप्त करतात (पडताळणी ऐच्छिक).',
    'व्यवस्थापक द्वारा कॉन्फ़िगर किए गए विभाग एवं अधिकारी पतों को सीधे असाइनमेंट सूचनाएँ भेजी जाती हैं (सत्यापन वैकल्पिक)।',
  ],
  statusNotConfigured: ['Not configured', 'नोंदणीकृत नाही', 'कॉन्फ़िगर नहीं'],
  statusUnverified: ['Unverified', 'अप्रमाणित', 'असत्यापित'],
  statusVerified: ['Verified', 'प्रमाणित', 'सत्यापित'],
  saveAndVerifyLabel: ['Save & Send Verification', 'जतन करून पडताळणी पाठवा', 'सहेजें और सत्यापन भेजें'],
  resendVerifyLabel: ['Resend Link', 'पडताळणी लिंक पुन्हा पाठवा', 'सत्यापन लिंक पुनः भेजें'],
  needsOfficerFlag: ['Needs officer', 'अधिकारी ईमेल आवश्यक', 'अधिकारी ईमेल आवश्यक'],
  sendNowLabel: ['Send now', 'आता पाठवा', 'अभी भेजें'],
  skippedNoOfficerLabel: ['Skipped (Needs officer)', 'वगळले (अधिकारी नाही)', 'छोड़ा गया (अधिकारी नहीं)'],
  caseEmailStatusTitle: ['Email Notification Status', 'ईमेल सूचना स्थिती', 'ईमेल सूचना स्थिति'],
  ccLabel: ['CC', 'प्रत (CC)', 'CC'],
  skippedNoRecipientLabel: [
    'Skipped (No valid recipient)',
    'वगळले (वैध प्राप्तकर्ता नाही)',
    'छोड़ा गया (वैध प्राप्तकर्ता नहीं)',
  ],
  emailTypeNewComplaintOfficer: [
    'NEW_COMPLAINT_OFFICER (Dept Officer)',
    'NEW_COMPLAINT_OFFICER (विभाग अधिकारी)',
    'NEW_COMPLAINT_OFFICER (विभाग अधिकारी)',
  ],
  emailTypeCitizenReceived: [
    'COMPLAINT_RECEIVED_CITIZEN (Receipt)',
    'COMPLAINT_RECEIVED_CITIZEN (नागरिक पोच)',
    'COMPLAINT_RECEIVED_CITIZEN (नागरिक रसीद)',
  ],
  emailTypeCitizenStatus: [
    'COMPLAINT_STATUS_CITIZEN (Status Update)',
    'COMPLAINT_STATUS_CITIZEN (स्थिती अद्यतन)',
    'COMPLAINT_STATUS_CITIZEN (स्थिति अपडेट)',
  ],
  emailTypeCitizenRegistration: [
    'REGISTRATION_CITIZEN (Signup)',
    'REGISTRATION_CITIZEN (नागरिक नोंदणी)',
    'REGISTRATION_CITIZEN (नागरिक पंजीकरण)',
  ],
  emailTypeOfficerBacklog: [
    'OFFICER_BACKLOG_SUMMARY (Verify Backlog)',
    'OFFICER_BACKLOG_SUMMARY (प्रलंबित सारांश)',
    'OFFICER_BACKLOG_SUMMARY (लंबित सारांश)',
  ],
  officerNeedsStaffLoginNote: [
    'No matching staff login account — this person will need a staff login to open the dashboard link in the email.',
    'जुळणारे कर्मचारी लॉगिन खाते नाही — ईमेलमधील डॅशबोर्ड लिंक उघडण्यासाठी या व्यक्तीस कर्मचारी लॉगिन आवश्यक असेल.',
    'कोई मेल खाता कर्मचारी लॉगिन खाता नहीं मिला — ईमेल में दिए गए डैशबोर्ड लिंक को खोलने के लिए इस व्यक्ति को कर्मचारी लॉगिन की आवश्यकता होगी।',
  ],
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
  triaged: ['Verified', 'तपासले', 'सत्यापित'],
  assigned: ['Assigned to engineer', 'अभियंत्याकडे', 'अभियंता को'],
  inspection: ['Site inspection', 'जागा पाहणी', 'स्थल निरीक्षण'],
  estimation: ['Estimate review', 'अंदाज तपासणी', 'अनुमान समीक्षा'],
  approval: ['Awaiting sanction', 'मंजुरीच्या प्रतीक्षेत', 'स्वीकृति प्रतीक्षित'],
  in_progress: ['Work in progress', 'काम सुरू', 'कार्य जारी'],
  resolved: ['Work completed', 'काम पूर्ण', 'कार्य पूर्ण'],
  closed: ['Closed with feedback', 'अभिप्रायासह बंद', 'प्रतिक्रिया सहित बंद'],
  rejected: ['Rejected', 'नाकारले', 'अस्वीकृत'],
};

const PRIORITY: Record<string, Tri> = {
  low: ['Low', 'कमी', 'कम'],
  medium: ['Medium', 'मध्यम', 'मध्यम'],
  high: ['High', 'जास्त', 'उच्च'],
  critical: ['Critical', 'अतितात्काळ', 'अत्यावश्यक'],
};

export const CATEGORIES: { key: string; label: Tri; icon: string }[] = [
  { key: 'water', label: ['Water supply', 'पाणीपुरवठा', 'जल आपूर्ति'], icon: 'Droplets' },
  { key: 'drainage', label: ['Drainage & sewage', 'गटार व मलनिःसारण', 'नाली और सीवरेज'], icon: 'Waves' },
  { key: 'road', label: ['Roads & potholes', 'रस्ते व खड्डे', 'सड़क और गढ्ढे'], icon: 'Construction' },
  { key: 'streetlight', label: ['Street lights', 'पथदिवे', 'स्ट्रीट लाइट'], icon: 'Lightbulb' },
  { key: 'garbage', label: ['Garbage & sanitation', 'कचरा व स्वच्छता', 'कचरा और स्वच्छता'], icon: 'Trash2' },
  { key: 'stray', label: ['Stray animals', 'मोकाट जनावरे', 'आवारा पशु'], icon: 'PawPrint' },
  { key: 'encroachment', label: ['Encroachment', 'अतिक्रमण', 'अतिक्रमण'], icon: 'Fence' },
  { key: 'property_tax', label: ['Property tax', 'मिळकत कर', 'संपत्ति कर'], icon: 'ReceiptIndianRupee' },
  { key: 'health', label: ['Public health', 'सार्वजनिक आरोग्य', 'सार्वजनिक स्वास्थ्य'], icon: 'HeartPulse' },
  { key: 'garden', label: ['Gardens & trees', 'उद्याने व झाडे', 'उद्यान और पेड़'], icon: 'Trees' },
  { key: 'other', label: ['Other', 'इतर', 'अन्य'], icon: 'CircleHelp' },
];

export const DESIGNATIONS: Record<string, Tri> = {
  clerk: ['Clerk', 'लिपिक', 'लिपिक'],
  cfc_clerk: ['Clerk', 'लिपिक', 'लिपिक'],
  grievance_desk: ['Grievance desk officer', 'तक्रार कक्ष अधिकारी', 'शिकायत डेस्क अधिकारी'],
  grievance_desk_operator: ['Grievance desk officer', 'तक्रार कक्ष अधिकारी', 'शिकायत डेस्क अधिकारी'],
  desk_operator: ['Grievance desk officer', 'तक्रार कक्ष अधिकारी', 'शिकायत डेस्क अधिकारी'],
  supervisor: ['Supervisor', 'पर्यवेक्षक', 'पर्यवेक्षक'],
  department_supervisor: ['Supervisor', 'पर्यवेक्षक', 'पर्यवेक्षक'],
  field_engineer: ['Field engineer', 'क्षेत्र अभियंता', 'क्षेत्र अभियंता'],
  field_officer: ['Field engineer', 'क्षेत्र अभियंता', 'क्षेत्र अभियंता'],
  field_je: ['Field engineer', 'क्षेत्र अभियंता', 'क्षेत्र अभियंता'],
  senior_engineer: ['Senior engineer', 'वरिष्ठ अभियंता', 'वरिष्ठ अभियंता'],
  senior_officer: ['Senior officer', 'वरिष्ठ अधिकारी', 'वरिष्ठ अधिकारी'],
  admin: ['Administrator', 'प्रशासक', 'प्रशासक'],
  executive: ['Chief Officer', 'मुख्याधिकारी', 'मुख्य अधिकारी'],
  auditor: ['Auditor', 'लेखापरीक्षक', 'लेखापरीक्षक'],
  citizen: ['Citizen', 'नागरिक', 'नागरिक'],
  system: ['System', 'प्रणाली', 'प्रणाली'],
};

const IDX: Record<Lang, number> = { en: 0, mr: 1, hi: 2 };

interface Ctx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string) => string;
  tStatus: (s: string) => string;
  tStage: (s: string) => string;
  tPriority: (s: string) => string;
  tCategory: (s: string) => string;
  tDesignation: (s: string) => string;
  pick: (obj: Record<string, unknown> | null | undefined, base: string) => string;
}

const I18nContext = createContext<Ctx>({} as Ctx);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>('en');

  useEffect(() => {
    const saved = localStorage.getItem('js_lang') as Lang | null;
    if (saved && ['en', 'mr', 'hi'].includes(saved)) {
      setLangState(saved);
      document.documentElement.lang = saved;
    }
  }, []);

  const setLang = (l: Lang) => {
    setLangState(l);
    if (typeof window !== 'undefined') {
      localStorage.setItem('js_lang', l);
      document.documentElement.lang = l;
    }
  };

  const value = useMemo<Ctx>(() => {
    const i = IDX[lang] ?? 0;
    const lookup = (map: Record<string, Tri>, key: string) => (map[key] ? map[key][i] : key);
    return {
      lang,
      setLang,
      t: (key) => (D[key] ? D[key][i] : key),
      tStatus: (s) => lookup(STATUS, s),
      tStage: (s) => lookup(STAGE, s),
      tPriority: (s) => lookup(PRIORITY, s),
      tCategory: (s) => {
        const c = CATEGORIES.find((x) => x.key === s);
        return c ? c.label[i] : s;
      },
      tDesignation: (s) => lookup(DESIGNATIONS, s),
      pick: (obj, base) => {
        if (!obj) return '';
        const key = `${base}_${lang}` as string;
        return String(obj[key] || obj[`${base}_en`] || obj[base] || '');
      },
    };
  }, [lang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);
