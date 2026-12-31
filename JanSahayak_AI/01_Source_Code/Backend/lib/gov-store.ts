import fs from 'fs';
import path from 'path';

export interface GovStoreData {
  tiers: Array<{
    id: number;
    tier: number;
    threshold_pct: number;
    action_label: string;
    notify_role: string;
    channel: string;
    active: boolean;
  }>;
  holidays: Array<{
    id: number;
    name_en: string;
    name_mr: string;
    holiday_date: string;
    pauses_sla: boolean;
    kind: string;
  }>;
  ai_settings: {
    id: number;
    confidence_threshold: number;
    auto_close_enabled: boolean;
    auto_triage_enabled: boolean;
    rag_citations_required: boolean;
    fallback_role: string;
    updated_by: string;
    updated_at: string;
  };
  rag_documents: Array<{
    id: number;
    title: string;
    doc_type: string;
    version: string;
    pages: number;
    chunks: number;
    status: string;
    file_url: string | null;
    uploaded_by: string;
    created_at: string;
    indexed_at: string | null;
  }>;
  keywords: Array<{
    id: number;
    keyword: string;
    category: string;
    blocks_auto_close: boolean;
  }>;
  beats: Array<{
    id: number;
    staff_id: string;
    staff_name: string;
    ward_id: string;
    beat_note: string;
    created_at: string;
  }>;
  handovers: Array<{
    id: number;
    staff_id: string;
    staff_name: string;
    delegate_id: string;
    delegate_name: string;
    from_date: string;
    to_date: string;
    reason: string;
    pending_count: number;
    active: boolean;
    created_at: string;
  }>;
  quotes: Array<{
    id: number;
    grievance_id: string;
    vendor: string;
    amount: number;
    gst_pct: number;
    validity_days: number;
    remarks: string;
    shortlisted: boolean;
  }>;
  expenditures: Array<{
    id: number;
    grievance_id: string;
    approved_amount: number;
    actual_amount: number;
    bill_no: string;
    vendor: string;
    paid_on: string;
  }>;
  feedbacks: Array<{
    id: number;
    grievance_id: string;
    citizen_user_id: string | null;
    citizen_name: string;
    rating: number;
    comment: string;
    reopened: boolean;
    created_at: string;
  }>;
  announcements: Array<{
    id: number;
    title_en: string;
    title_mr: string;
    title_hi: string;
    body_en: string;
    body_mr: string;
    body_hi: string;
    category: string;
    ward_id: string | null;
    created_at: string;
  }>;
  upvotes: Record<string, number>;
}

const STORE_PATH = path.join(process.cwd(), 'data', 'gov-store.json');

const DEFAULT_STORE: GovStoreData = {
  tiers: [
    {
      id: 1,
      tier: 1,
      threshold_pct: 75,
      action_label: 'Warning Alert to Field JE',
      notify_role: 'field_je',
      channel: 'SMS + App Push',
      active: true,
    },
    {
      id: 2,
      tier: 2,
      threshold_pct: 100,
      action_label: 'SLA Breach Escalation to Supervisor',
      notify_role: 'supervisor',
      channel: 'Console + WhatsApp',
      active: true,
    },
    {
      id: 3,
      tier: 3,
      threshold_pct: 24,
      action_label: 'Executive Notice to Addl. Commissioner',
      notify_role: 'senior_officer',
      channel: 'Official Memo + SMS',
      active: true,
    },
  ],
  holidays: [
    {
      id: 1,
      name_en: 'Maharashtra Day',
      name_mr: 'महाराष्ट्र दिन',
      holiday_date: '2026-05-01',
      pauses_sla: true,
      kind: 'state',
    },
    {
      id: 2,
      name_en: 'Independence Day',
      name_mr: 'स्वातंत्र्य दिन',
      holiday_date: '2026-08-15',
      pauses_sla: true,
      kind: 'public',
    },
    {
      id: 3,
      name_en: 'Gandhi Jayanti',
      name_mr: 'गांधी जयंती',
      holiday_date: '2026-10-02',
      pauses_sla: true,
      kind: 'public',
    },
    {
      id: 4,
      name_en: 'Diwali Laxmi Pujan',
      name_mr: 'दिवाळी लक्ष्मीपूजन',
      holiday_date: '2026-11-08',
      pauses_sla: true,
      kind: 'state',
    },
  ],
  ai_settings: {
    id: 1,
    confidence_threshold: 0.85,
    auto_close_enabled: false,
    auto_triage_enabled: true,
    rag_citations_required: true,
    fallback_role: 'desk_operator',
    updated_by: 'Sachin Thorat (Municipal IT Admin)',
    updated_at: new Date().toISOString(),
  },
  rag_documents: [
    {
      id: 1,
      title: 'Maharashtra Nagarpalika Citizen Charter (नागरी सनद) 2026',
      doc_type: 'charter',
      version: 'v2026.1',
      pages: 48,
      chunks: 192,
      status: 'indexed',
      file_url: null,
      uploaded_by: 'Sachin Thorat',
      created_at: new Date(Date.now() - 12 * 86400000).toISOString(),
      indexed_at: new Date(Date.now() - 12 * 86400000).toISOString(),
    },
    {
      id: 2,
      title: 'Maharashtra Municipal Councils, Nagar Panchayats Act — Solid Waste & Sanitation By-Laws',
      doc_type: 'bylaw',
      version: 'v2.4',
      pages: 74,
      chunks: 296,
      status: 'indexed',
      file_url: null,
      uploaded_by: 'Dr. Pravin Salunkhe',
      created_at: new Date(Date.now() - 8 * 86400000).toISOString(),
      indexed_at: new Date(Date.now() - 8 * 86400000).toISOString(),
    },
    {
      id: 3,
      title: 'PWD & Water Works District Schedule of Rates (DSR 2025-26)',
      doc_type: 'rate_card',
      version: 'v2026',
      pages: 112,
      chunks: 448,
      status: 'indexed',
      file_url: null,
      uploaded_by: 'Er. Anand Gaikwad',
      created_at: new Date(Date.now() - 4 * 86400000).toISOString(),
      indexed_at: new Date(Date.now() - 4 * 86400000).toISOString(),
    },
  ],
  keywords: [
    { id: 1, keyword: 'bribe', category: 'anti_corruption', blocks_auto_close: true },
    { id: 2, keyword: 'corruption', category: 'anti_corruption', blocks_auto_close: true },
    { id: 3, keyword: 'vigilance', category: 'vigilance', blocks_auto_close: true },
    { id: 4, keyword: 'whistleblower', category: 'whistleblower', blocks_auto_close: true },
    { id: 5, keyword: 'illegal dumping', category: 'vigilance', blocks_auto_close: true },
    { id: 6, keyword: 'demolition', category: 'legal', blocks_auto_close: true },
    { id: 7, keyword: 'biomedical', category: 'vigilance', blocks_auto_close: true },
  ],
  beats: [],
  handovers: [],
  quotes: [],
  expenditures: [],
  feedbacks: [],
  announcements: [
    {
      id: 1,
      title_en: 'Scheduled Water Pipeline Maintenance — Ward 4 Station Road',
      title_mr: 'नियोजित पाणीपुरवठा दुरुस्ती — प्रभाग ४ स्टेशन रोड',
      title_hi: 'निर्धारित जल पाइपलाइन रखरखाव — वार्ड 4 स्टेशन रोड',
      body_en: 'Potable water supply pressure will be reduced on Thursday between 11:00 AM and 4:00 PM for main valve replacement.',
      body_mr: 'मुख्य झडप बदलण्यासाठी गुरुवारी सकाळी ११ ते दुपारी ४ वाजेदरम्यान पाणीपुरवठा कमी दाबाने होईल.',
      body_hi: 'मुख्य वाल्व बदलने के लिए गुरुवार सुबह 11 बजे से शाम 4 बजे तक जलापूर्ति कम दबाव पर रहेगी।',
      category: 'Water Supply',
      ward_id: null,
      created_at: new Date(Date.now() - 6 * 3600000).toISOString(),
    },
    {
      id: 2,
      title_en: 'Pre-Monsoon Desilting & Drain Cleaning Drive Across All Wards',
      title_mr: 'सर्व प्रभागांमध्ये पावसाळापूर्व नालेसफाई मोहीम',
      title_hi: 'सभी वार्डों में मानसून-पूर्व नाला सफाई अभियान',
      body_en: 'Sanitation teams are clearing stormwater drains in Wards 1–6. Citizens may report blocked culverts directly via JanSahayak AI.',
      body_mr: 'प्रभाग १ ते ६ मध्ये पावसाळी गटारांची सफाई सुरू आहे. अडथळे आढळल्यास त्वरित तक्रार नोंदवा.',
      body_hi: 'वार्ड 1 से 6 में स्टॉर्मवॉटर नालों की सफाई जारी है। अवरोध की शिकायत JanSahayak AI पर दर्ज करें।',
      category: 'Sanitation',
      ward_id: null,
      created_at: new Date(Date.now() - 26 * 3600000).toISOString(),
    },
    {
      id: 3,
      title_en: 'LED Streetlight Smart-Controller Upgrade in Ward 6',
      title_mr: 'प्रभाग ६ मध्ये LED पथदिवे स्मार्ट कंट्रोलर अद्ययावत',
      title_hi: 'वार्ड 6 में एलईडी स्ट्रीटलाइट स्मार्ट कंट्रोलर अपग्रेड',
      body_en: 'Electrical division is installing automated dusk-to-dawn timers along Garkheda and School Road.',
      body_mr: 'गारखेडा व शाळा रस्त्यावर स्वयंचलित पथदिवे टायमर बसवले जात आहेत.',
      body_hi: 'गारखेड़ा और स्कूल रोड पर स्वचालित स्ट्रीटलाइट टाइमर लगाए जा रहे हैं।',
      category: 'Electrical',
      ward_id: null,
      created_at: new Date(Date.now() - 52 * 3600000).toISOString(),
    },
  ],
  upvotes: {},
};

export function readGovStore(): GovStoreData {
  try {
    const dir = path.dirname(STORE_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(STORE_PATH)) {
      fs.writeFileSync(STORE_PATH, JSON.stringify(DEFAULT_STORE, null, 2), 'utf-8');
      return JSON.parse(JSON.stringify(DEFAULT_STORE));
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_STORE, ...parsed };
  } catch {
    return JSON.parse(JSON.stringify(DEFAULT_STORE));
  }
}

export function writeGovStore(data: GovStoreData): void {
  const dir = path.dirname(STORE_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2), 'utf-8');
}
