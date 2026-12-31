'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';

export type SupportedLanguage = 'en' | 'mr' | 'hi';

export interface Translations {
  portal_title: string;
  portal_subtitle: string;
  file_grievance: string;
  track_grievance: string;
  my_complaints: string;
  grievance_desk: string;
  field_operations: string;
  department_radar: string;
  executive_sanctions: string;
  track_placeholder: string;
  status: string;
  category: string;
  location: string;
  urgency: string;
  description: string;
  estimated_cost: string;
  submit: string;
  cancel: string;
  confirm: string;
  approve: string;
  reject: string;
  return_for_correction: string;
  inspection_report: string;
  work_order: string;
  resolution_report: string;
  decision_trace: string;
  sensitive_case_notice: string;
  synthetic_notice: string;
}

const DICTIONARY: Record<SupportedLanguage, Translations> = {
  en: {
    portal_title: 'JanSahayak AI',
    portal_subtitle: 'Maharashtra Municipal Grievance Redressal System',
    file_grievance: 'File Grievance',
    track_grievance: 'Track Grievance',
    my_complaints: 'My Grievances',
    grievance_desk: 'Grievance Desk',
    field_operations: 'Field Operations',
    department_radar: 'Department Radar',
    executive_sanctions: 'Executive Sanctions',
    track_placeholder: 'Track Token (MH-MC-2026-XXXXX)...',
    status: 'Status',
    category: 'Category',
    location: 'Location',
    urgency: 'Urgency',
    description: 'Description',
    estimated_cost: 'Estimated Cost (₹)',
    submit: 'Submit',
    cancel: 'Cancel',
    confirm: 'Confirm & Register',
    approve: 'Approve & Sanction',
    reject: 'Reject with Reason',
    return_for_correction: 'Return for Correction',
    inspection_report: 'Field Inspection Report',
    work_order: 'Work Order',
    resolution_report: 'Resolution Report',
    decision_trace: 'Audit & Decision Trace',
    sensitive_case_notice: 'Statutory Sensitive Case: Automated closure prohibited',
    synthetic_notice: 'Simulated Maharashtra Nagarpalika • Synthetic Demonstration Data',
  },
  mr: {
    portal_title: 'जनसहाय्यक AI',
    portal_subtitle: 'महाराष्ट्र नगरपरिषद नागरी तक्रार निवारण प्रणाली',
    file_grievance: 'तक्रार नोंदवा',
    track_grievance: 'तक्रार स्थिती',
    my_complaints: 'माझ्या तक्रारी',
    grievance_desk: 'तक्रार कक्ष',
    field_operations: 'क्षेत्रीय कामकाज',
    department_radar: 'विभाग रडार',
    executive_sanctions: 'वरिष्ठ मंजुरी',
    track_placeholder: 'तक्रार क्रमांक शोधा (MH-MC-2026-XXXXX)...',
    status: 'स्थिती',
    category: 'प्रवर्ग',
    location: 'स्थळ / पत्ता',
    urgency: 'तातडीची पातळी',
    description: 'तक्रारीचे वर्णन',
    estimated_cost: 'अंदाजित खर्च (₹)',
    submit: 'सादर करा',
    cancel: 'रद्द करा',
    confirm: 'माहिती तपासा व नोंदणी करा',
    approve: 'मंजुरी द्या व कामाचे आदेश द्या',
    reject: 'सकारण नाकारा',
    return_for_correction: 'दुरुस्तीसाठी परत पाठवा',
    inspection_report: 'स्थळ पाहणी अहवाल',
    work_order: 'काम वाटप आदेश (Work Order)',
    resolution_report: 'निवारण अहवाल',
    decision_trace: 'निर्णय पडताळणी व ऑडिट नोंद',
    sensitive_case_notice: 'संवेदनशील प्रकरण: स्वयंचलित बंद करण्यास कायदेशीर बंदी',
    synthetic_notice: 'सिम्युलेटेड महाराष्ट्र नगरपरिषद • प्रायोगिक डेमॉन्स्ट्रेशन डेटा',
  },
  hi: {
    portal_title: 'जनसहायक AI',
    portal_subtitle: 'महाराष्ट्र नगर पालिका नागरिक शिकायत निवारण प्रणाली',
    file_grievance: 'शिकायत दर्ज करें',
    track_grievance: 'शिकायत ट्रैक करें',
    my_complaints: 'मेरी शिकायतें',
    grievance_desk: 'शिकायत डेस्क',
    field_operations: 'फील्ड कार्य',
    department_radar: 'विभाग रडार',
    executive_sanctions: 'वरिष्ठ स्वीकृति',
    track_placeholder: 'टोकन नंबर खोजें (MH-MC-2026-XXXXX)...',
    status: 'स्थिति',
    category: 'श्रेणी',
    location: 'स्थान / पता',
    urgency: 'प्राथमिकता',
    description: 'शिकायत का विवरण',
    estimated_cost: 'अनुमानित लागत (₹)',
    submit: 'जमा करें',
    cancel: 'रद्द करें',
    confirm: 'पुष्टि करें व पंजीकृत करें',
    approve: 'स्वीकृत करें व कार्य आदेश दें',
    reject: 'कारण सहित अस्वीकृत करें',
    return_for_correction: 'सुधार के लिए वापस भेजें',
    inspection_report: 'स्थल निरीक्षण रिपोर्ट',
    work_order: 'कार्य आदेश (Work Order)',
    resolution_report: 'निवारण रिपोर्ट',
    decision_trace: 'निर्णय ऑडिट व ट्रेस',
    sensitive_case_notice: 'संवेदनशील मामला: स्वचालित बंद करना प्रतिबंधित',
    synthetic_notice: 'सिम्युलेटेड महाराष्ट्र नगर पालिका • सिंथेटिक डेमो डेटा',
  },
};

interface LanguageContextType {
  language: SupportedLanguage;
  setLanguage: (lang: SupportedLanguage) => void;
  t: Translations;
}

const LanguageContext = createContext<LanguageContextType>({
  language: 'en',
  setLanguage: () => {},
  t: DICTIONARY.en,
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<SupportedLanguage>('en');

  useEffect(() => {
    const saved = localStorage.getItem('jansahayak_lang') as SupportedLanguage;
    if (saved && ['en', 'mr', 'hi'].includes(saved)) {
      setLanguageState(saved);
    }
  }, []);

  const setLanguage = (lang: SupportedLanguage) => {
    setLanguageState(lang);
    localStorage.setItem('jansahayak_lang', lang);
  };

  return (
    <LanguageContext.Provider
      value={{
        language,
        setLanguage,
        t: DICTIONARY[language] || DICTIONARY.en,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
