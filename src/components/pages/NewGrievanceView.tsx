'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from '@/lib/motion';
import {
  ArrowLeft,
  ArrowRight,
  BookmarkCheck,
  Camera,
  CheckCircle2,
  CircleHelp,
  Clock,
  Copy,
  Construction,
  Droplets,
  Fence,
  FileCheck2,
  FileEdit,
  Globe,
  HeartPulse,
  ImagePlus,
  Lightbulb,
  Loader2,
  MapPin,
  PawPrint,
  ReceiptIndianRupee,
  RefreshCw,
  Sparkles,
  Trash2,
  Trees,
  Waves,
  X,
  type LucideIcon,
} from 'lucide-react';
import { type Grievance } from '@/lib/ui-api';
import { CATEGORIES, useI18n } from '@/lib/i18n';
import { useAuth } from '@/context/AuthContext';
import { useMeta } from '@/context/MetaContext';
import { Button, Card, ErrorNote, Field, Input, Select, Textarea, cx } from '@/components/ui';
import { fmtDate, timeAgo } from '@/lib/ui-helpers';
import {
  deleteComplaintDraft,
  getDraftStorageKey,
  hasMeaningfulDraftContent,
  loadComplaintDrafts,
  upsertComplaintDraft,
  type ComplaintDraft,
} from '@/lib/complaint-drafts';
import CitizenShell from '@/components/CitizenShell';
import {
  enqueuePendingSubmission,
  flushDuePendingSubmissions,
  isLikelyNetworkError,
} from '@/lib/offline-submissions';
import CitizenMapPicker from '@/components/CitizenMapPicker';
import {
  SeverityPill,
  fileToBase64,
  type SmartSeverityAnalysis,
} from '@/components/SmartEvidenceUpload';

interface PolicyFieldDef {
  field_id: string;
  prompt: string;
  field_type: string;
  constraint: string | null;
}

interface PolicyCategoryMeta {
  category_id: string;
  responsible_department_id: string;
  responsible_department: string;
  sla_days: number;
  required_fields: string | null;
  evidence_mode: string | null;
}

interface UploadedPhotoItem {
  id: string;
  url: string;
  previewUrl: string;
  fileName: string;
  detectedCategory?: string;
  detectedSubject?: string;
  provider?: string;
}

const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_PHOTO_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png']);
const ALLOWED_PHOTO_EXT = /\.(jpe?g|png)$/i;

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  Droplets,
  Waves,
  Construction,
  Lightbulb,
  Trash2,
  PawPrint,
  Fence,
  ReceiptIndianRupee,
  HeartPulse,
  Trees,
  CircleHelp,
};

const CATEGORY_DEPT: Record<string, string> = {
  water: 'WTR',
  drainage: 'SAN',
  road: 'PWD',
  streetlight: 'ELE',
  garbage: 'SWM',
  stray: 'SWM',
  encroachment: 'PWD',
  property_tax: 'SWM',
  health: 'SAN',
  garden: 'PWD',
  other: 'GENERAL',
};

const CATEGORY_MASTER_ID: Record<string, string> = {
  water: 'C004',
  drainage: 'C008',
  road: 'C001',
  streetlight: 'C009',
  garbage: 'C006',
  stray: 'C024',
  encroachment: 'C016',
  property_tax: 'C013',
  health: 'C011',
  garden: 'C016',
};

function makeRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function NewGrievanceView() {
  const { t, lang, tCategory } = useI18n();
  const { user, profile } = useAuth();
  const meta = useMeta();
  const router = useRouter();

  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState(0);
  const [category, setCategory] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('medium');
  const [wardId, setWardId] = useState('');
  const [taluka, setTaluka] = useState('Nanded');
  const [address, setAddress] = useState('');
  const [landmark, setLandmark] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [photos, setPhotos] = useState<UploadedPhotoItem[]>([]);
  const [isPublic, setIsPublic] = useState(true);
  const [dynamicAnswers, setDynamicAnswers] = useState<Record<string, string | number | boolean>>({});
  const [clientRequestId, setClientRequestId] = useState<string>(() => makeRequestId());

  const [activeTab, setActiveTab] = useState<'form' | 'drafts'>('form');
  const [savedDrafts, setSavedDrafts] = useState<ComplaintDraft[]>([]);
  const [draftSavedAt, setDraftSavedAt] = useState<string>('');
  const [draftToast, setDraftToast] = useState('');
  const draftStorageKey = useMemo(
    () => getDraftStorageKey(user?.id, user?.email),
    [user?.id, user?.email]
  );
  const latestDraftRef = useRef<ComplaintDraft | null>(null);
  const submittedRef = useRef(false);

  const [activePolicyVersion, setActivePolicyVersion] = useState('V1');
  const [policyFields, setPolicyFields] = useState<PolicyFieldDef[]>([]);
  const [policyCategories, setPolicyCategories] = useState<PolicyCategoryMeta[]>([]);

  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoErr, setPhotoErr] = useState('');
  const [autoFillBadge, setAutoFillBadge] = useState('');
  const [manualBypass, setManualBypass] = useState(false);
  const [manualBypassReason, setManualBypassReason] = useState('');

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [created, setCreated] = useState<(Grievance & { deduplicated?: boolean }) | null>(null);
  const [copied, setCopied] = useState(false);

  const [severityAnalysis, setSeverityAnalysis] = useState<SmartSeverityAnalysis | null>(null);
  const [analyzingSeverity, setAnalyzingSeverity] = useState(false);
  const [lastAnalyzedKey, setLastAnalyzedKey] = useState('');

  const steps = [t('stepCategory'), t('stepDetails'), t('stepLocation'), t('stepEvidence'), t('stepReview')];

  const uiText = {
    en: {
      photoHeading: 'Upload Photos (Optional · Auto-Detects Category)',
      photoSub: 'JPG or PNG · max 5 MB each · up to 3 photos. Selecting a photo auto-fills Category, Title, Description & Priority (editable).',
      takePhoto: 'Take Photo',
      chooseGallery: 'Choose from Gallery / Files',
      removePhoto: 'Remove photo',
      detecting: 'Uploading & auto-detecting issue from photo…',
      maxErr: 'You can attach up to 3 photos only.',
      typeErr: 'Only JPG and PNG images are allowed.',
      sizeErr: 'Each photo must be 5 MB or smaller.',
      loginFirst: 'Please sign in first to upload photos and save your complaint to the database.',
      autoFilled: 'AI auto-detected from photo — you can edit any field below:',
      successTitle: 'Complaint Filed Successfully',
      photosCount: 'Photos attached',
      tabNew: 'New Complaint',
      tabDrafts: 'Saved Drafts',
      saveDraft: 'Save as Draft',
      draftSavedMsg: 'Draft saved — continue anytime under Saved Drafts.',
      draftAutoSaved: 'Auto-saved as draft',
      resumeBanner: 'You have unfinished complaint draft(s) saved. Continue where you left off.',
      viewDrafts: 'View Drafts',
      continueDraft: 'Continue Draft',
      deleteDraft: 'Delete',
      noDraftsTitle: 'No saved drafts yet',
      noDraftsSub: 'If you start filing a complaint and leave in the middle, it is automatically saved here so you can continue later.',
      untitledDraft: 'Untitled draft complaint',
      stepLabel: 'Step',
      ofLabel: 'of',
      startFresh: 'Start Fresh',
    },
    mr: {
      photoHeading: 'फोटो अपलोड करा (ऐच्छिक · प्रकार आपोआप ओळखतो)',
      photoSub: 'JPG किंवा PNG · प्रत्येक कमाल 5 MB · कमाल 3 फोटो. फोटो निवडल्यावर प्रकार, शीर्षक, माहिती व प्राधान्य आपोआप भरले जाईल (बदलता येते).',
      takePhoto: 'फोटो काढा',
      chooseGallery: 'गॅलरी / फाइल्समधून निवडा',
      removePhoto: 'फोटो काढा',
      detecting: 'फोटो अपलोड करून समस्या ओळखत आहे…',
      maxErr: 'कमाल 3 फोटो जोडता येतात.',
      typeErr: 'फक्त JPG आणि PNG फोटो स्वीकारले जातात.',
      sizeErr: 'प्रत्येक फोटो 5 MB पेक्षा लहान असावा.',
      loginFirst: 'फोटो अपलोड करण्यासाठी आणि डेटाबेसमध्ये तक्रार जतन करण्यासाठी कृपया आधी साइन इन करा.',
      autoFilled: 'फोटोवरून AI ने आपोआप भरले — खाली तुम्ही काहीही बदलू शकता:',
      successTitle: 'तक्रार यशस्वीरित्या नोंदवली गेली',
      photosCount: 'जोडलेले फोटो',
      tabNew: 'नवीन तक्रार',
      tabDrafts: 'जतन केलेले मसुदे',
      saveDraft: 'मसुदा जतन करा',
      draftSavedMsg: 'मसुदा जतन झाला — "जतन केलेले मसुदे" मधून कधीही पुढे सुरू करा.',
      draftAutoSaved: 'मसुदा आपोआप जतन झाला',
      resumeBanner: 'तुमचे अर्धवट राहिलेले तक्रार मसुदे जतन आहेत. येथून पुढे सुरू करा.',
      viewDrafts: 'मसुदे पहा',
      continueDraft: 'पुढे सुरू करा',
      deleteDraft: 'हटवा',
      noDraftsTitle: 'अजून कोणताही मसुदा नाही',
      noDraftsSub: 'तक्रार नोंदवताना अर्ध्यात सोडल्यास ती येथे आपोआप मसुदा म्हणून जतन होते.',
      untitledDraft: 'शीर्षक नसलेला मसुदा',
      stepLabel: 'टप्पा',
      ofLabel: 'पैकी',
      startFresh: 'नवीन सुरू करा',
    },
    hi: {
      photoHeading: 'फ़ोटो अपलोड करें (वैकल्पिक · श्रेणी स्वतः पहचानता है)',
      photoSub: 'JPG या PNG · प्रत्येक अधिकतम 5 MB · अधिकतम 3 फ़ोटो। फ़ोटो चुनने पर श्रेणी, शीर्षक, विवरण और प्राथमिकता स्वतः भर जाती है (संपादन योग्य)।',
      takePhoto: 'फ़ोटो लें',
      chooseGallery: 'गैलरी / फ़ाइलों से चुनें',
      removePhoto: 'फ़ोटो हटाएँ',
      detecting: 'फ़ोटो अपलोड करके समस्या पहचान रहे हैं…',
      maxErr: 'अधिकतम 3 फ़ोटो ही जोड़ सकते हैं।',
      typeErr: 'केवल JPG और PNG फ़ोटो की अनुमति है।',
      sizeErr: 'प्रत्येक फ़ोटो 5 MB या उससे कम होनी चाहिए।',
      loginFirst: 'फ़ोटो अपलोड करने और डेटाबेस में शिकायत सहेजने के लिए कृपया पहले साइन इन करें।',
      autoFilled: 'फ़ोटो से AI द्वारा स्वतः भरा गया — आप किसी भी फ़ील्ड को बदल सकते हैं:',
      successTitle: 'शिकायत सफलतापूर्वक दर्ज हो गई',
      photosCount: 'संलग्न फ़ोटो',
      tabNew: 'नई शिकायत',
      tabDrafts: 'सहेजे गए ड्राफ्ट',
      saveDraft: 'ड्राफ्ट सहेजें',
      draftSavedMsg: 'ड्राफ्ट सहेजा गया — "सहेजे गए ड्राफ्ट" से कभी भी आगे बढ़ें।',
      draftAutoSaved: 'ड्राफ्ट स्वतः सहेजा गया',
      resumeBanner: 'आपके अधूरे शिकायत ड्राफ्ट सहेजे गए हैं। वहीं से जारी रखें।',
      viewDrafts: 'ड्राफ्ट देखें',
      continueDraft: 'जारी रखें',
      deleteDraft: 'हटाएँ',
      noDraftsTitle: 'अभी कोई ड्राफ्ट नहीं है',
      noDraftsSub: 'शिकायत दर्ज करते समय बीच में छोड़ देने पर वह स्वतः यहाँ ड्राफ्ट के रूप में सहेज ली जाती है।',
      untitledDraft: 'बिना शीर्षक ड्राफ्ट',
      stepLabel: 'चरण',
      ofLabel: 'में से',
      startFresh: 'नया शुरू करें',
    },
  }[lang];

  const dept = useMemo(() => {
    const code = CATEGORY_DEPT[category] || 'SWM';
    return meta.departments.find((d) => d.code === code) || meta.departments[0];
  }, [category, meta.departments]);

  const activeMasterCategory = useMemo(() => {
    const cid = CATEGORY_MASTER_ID[category];
    if (!cid) return null;
    return policyCategories.find((c) => c.category_id === cid) || null;
  }, [category, policyCategories]);

  const activeRequiredFields = useMemo(() => {
    if (!activeMasterCategory?.required_fields) return [];
    const ids = activeMasterCategory.required_fields
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    return ids
      .map((id) => policyFields.find((f) => f.field_id === id))
      .filter((f): f is PolicyFieldDef => Boolean(f));
  }, [activeMasterCategory, policyFields]);

  const wardIdResolved = wardId || profile?.ward_id || meta.wards[0]?.id || '';

  useEffect(() => {
    fetch('/api/policy/active-fields', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        if (data.activeVersion) setActivePolicyVersion(String(data.activeVersion));
        if (Array.isArray(data.fields)) setPolicyFields(data.fields);
        if (Array.isArray(data.categories)) setPolicyCategories(data.categories);
      })
      .catch(() => {});
  }, []);

  // Load saved drafts strictly scoped to the signed-in citizen
  useEffect(() => {
    if (!draftStorageKey) {
      setSavedDrafts([]);
      return;
    }
    setSavedDrafts(loadComplaintDrafts(draftStorageKey));
  }, [draftStorageKey]);

  // Keep latest draft snapshot in ref for synchronous save on page leave / unmount
  useEffect(() => {
    const snap: ComplaintDraft = {
      id: clientRequestId,
      step,
      category,
      title,
      description,
      priority,
      wardId,
      taluka,
      address,
      landmark,
      latitude,
      longitude,
      photos,
      isPublic,
      dynamicAnswers,
      manualBypass,
      manualBypassReason,
      savedAt: new Date().toISOString(),
    };
    latestDraftRef.current = snap;

    if (submittedRef.current || created || !draftStorageKey || !hasMeaningfulDraftContent(snap)) {
      return;
    }

    const timer = window.setTimeout(() => {
      if (submittedRef.current) return;
      const next = upsertComplaintDraft(draftStorageKey, snap);
      setSavedDrafts(next);
      setDraftSavedAt(new Date().toISOString());
    }, 100);
    return () => window.clearTimeout(timer);
  }, [
    draftStorageKey,
    clientRequestId,
    step,
    category,
    title,
    description,
    priority,
    wardId,
    taluka,
    address,
    landmark,
    latitude,
    longitude,
    photos,
    isPublic,
    dynamicAnswers,
    manualBypass,
    manualBypassReason,
    created,
  ]);

  // Flush unfinished draft immediately when citizen leaves tab, hides window, navigates away, or closes page
  useEffect(() => {
    if (!draftStorageKey) return;
    const flushNow = () => {
      if (submittedRef.current || !latestDraftRef.current) return;
      if (hasMeaningfulDraftContent(latestDraftRef.current)) {
        upsertComplaintDraft(draftStorageKey, latestDraftRef.current);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('beforeunload', flushNow);
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibility);
      flushNow();
    };
  }, [draftStorageKey]);

  const handleSaveDraftNow = () => {
    if (!draftStorageKey) {
      setErr(uiText.loginFirst);
      return;
    }
    if (!latestDraftRef.current || !hasMeaningfulDraftContent(latestDraftRef.current)) {
      return;
    }
    const next = upsertComplaintDraft(draftStorageKey, latestDraftRef.current);
    setSavedDrafts(next);
    setDraftSavedAt(new Date().toISOString());
    if (user?.id) {
      const s = latestDraftRef.current;
      void fetch('/api/ext05/drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionKey: s.id,
          source: 'FORM',
          description: s.description || s.title || '',
          category: s.category || null,
          location: s.address || null,
          ward: s.wardId || null,
          landmark: s.landmark || null,
          additionalInfo: {
            title: s.title,
            priority: s.priority,
            taluka: s.taluka,
            isPublic: s.isPublic,
            step: s.step,
            latitude: s.latitude,
            longitude: s.longitude,
            dynamicAnswers: s.dynamicAnswers,
          },
          attachmentRefs: s.photos.map((p) => ({ id: p.id, url: p.url, fileName: p.fileName })),
        }),
      }).catch(() => {});
    }
    setDraftToast(uiText.draftSavedMsg);
    setTimeout(() => setDraftToast(''), 3500);
  };

  // Extension 05: Periodic cross-device PostgreSQL draft sync + ?draft=<id> resume + auto online retry
  useEffect(() => {
    if (!user?.id || submittedRef.current || created) return;
    if (!latestDraftRef.current || !hasMeaningfulDraftContent(latestDraftRef.current)) return;
    const dbTimer = window.setTimeout(() => {
      if (submittedRef.current || !latestDraftRef.current || !navigator.onLine) return;
      const s = latestDraftRef.current;
      void fetch('/api/ext05/drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionKey: s.id,
          source: 'FORM',
          description: s.description || s.title || '',
          category: s.category || null,
          location: s.address || null,
          ward: s.wardId || null,
          landmark: s.landmark || null,
          additionalInfo: {
            title: s.title,
            priority: s.priority,
            taluka: s.taluka,
            isPublic: s.isPublic,
            step: s.step,
            latitude: s.latitude,
            longitude: s.longitude,
            dynamicAnswers: s.dynamicAnswers,
          },
          attachmentRefs: s.photos.map((p) => ({ id: p.id, url: p.url, fileName: p.fileName })),
        }),
      }).catch(() => {});
    }, 1200);
    return () => window.clearTimeout(dbTimer);
  }, [
    user?.id,
    created,
    clientRequestId,
    step,
    category,
    title,
    description,
    priority,
    wardId,
    taluka,
    address,
    landmark,
    latitude,
    longitude,
    photos,
    isPublic,
    dynamicAnswers,
  ]);

  useEffect(() => {
    if (!user?.id || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const resumeId = params.get('draft');
    if (!resumeId) return;
    fetch(`/api/ext05/drafts/${encodeURIComponent(resumeId)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const d = data?.draft;
        if (!d) return;
        let info: Record<string, any> = {};
        try {
          if (d.additional_info_json) info = JSON.parse(d.additional_info_json);
        } catch {}
        if (d.category) setCategory(d.category);
        if (d.description) setDescription(d.description);
        if (info.title) setTitle(String(info.title));
        if (info.priority) setPriority(String(info.priority));
        if (d.ward) setWardId(d.ward);
        if (info.taluka) setTaluka(String(info.taluka));
        if (d.location) setAddress(d.location);
        if (d.landmark) setLandmark(d.landmark);
        if (typeof info.latitude === 'number') setLatitude(info.latitude);
        if (typeof info.longitude === 'number') setLongitude(info.longitude);
        if (typeof info.isPublic === 'boolean') setIsPublic(info.isPublic);
        if (info.dynamicAnswers && typeof info.dynamicAnswers === 'object') {
          setDynamicAnswers(info.dynamicAnswers);
        }
        if (typeof info.step === 'number' && info.step >= 1 && info.step <= 4) {
          setStep(info.step);
        }
        setDraftToast(`Resumed saved draft ${d.draft_code}.`);
        setTimeout(() => setDraftToast(''), 4000);
      })
      .catch(() => {});
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id || typeof window === 'undefined') return;
    const onOnline = () => {
      void flushDuePendingSubmissions(user.id);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [user?.id]);

  const handleResumeDraft = (d: ComplaintDraft) => {
    submittedRef.current = false;
    setCreated(null);
    setErr('');
    setPhotoErr('');
    setClientRequestId(d.id);
    setStep(Math.min(4, Math.max(0, Number(d.step) || 0)));
    setCategory(d.category || '');
    setTitle(d.title || '');
    setDescription(d.description || '');
    setPriority(d.priority || 'medium');
    setWardId(d.wardId || '');
    setTaluka(d.taluka || 'Nanded');
    setAddress(d.address || '');
    setLandmark(d.landmark || '');
    setLatitude(d.latitude ?? null);
    setLongitude(d.longitude ?? null);
    setPhotos(Array.isArray(d.photos) ? d.photos : []);
    setIsPublic(d.isPublic !== false);
    setDynamicAnswers(d.dynamicAnswers || {});
    setManualBypass(Boolean(d.manualBypass));
    setManualBypassReason(d.manualBypassReason || '');
    setDraftSavedAt(d.savedAt || '');
    setActiveTab('form');
  };

  const handleDeleteDraft = (draftId: string) => {
    if (!draftStorageKey) return;
    const next = deleteComplaintDraft(draftStorageKey, draftId);
    setSavedDrafts(next);
    if (draftId === clientRequestId) {
      setClientRequestId(makeRequestId());
      setDraftSavedAt('');
    }
  };

  const handleStartFresh = () => {
    submittedRef.current = false;
    setCreated(null);
    setErr('');
    setPhotoErr('');
    setClientRequestId(makeRequestId());
    setStep(0);
    setCategory('');
    setTitle('');
    setDescription('');
    setPriority('medium');
    setWardId('');
    setTaluka('Nanded');
    setAddress('');
    setLandmark('');
    setLatitude(null);
    setLongitude(null);
    setPhotos([]);
    setIsPublic(true);
    setDynamicAnswers({});
    setManualBypass(false);
    setManualBypassReason('');
    setSeverityAnalysis(null);
    setLastAnalyzedKey('');
    setAutoFillBadge('');
    setDraftSavedAt('');
    setActiveTab('form');
  };

  const handlePhotoFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setPhotoErr('');
    setErr('');

    if (!user) {
      setPhotoErr(uiText.loginFirst);
      return;
    }

    const files = Array.from(fileList);
    if (photos.length + files.length > MAX_PHOTOS) {
      setPhotoErr(uiText.maxErr);
      return;
    }

    // Validate every selected file BEFORE uploading
    for (const f of files) {
      const mime = (f.type || '').toLowerCase();
      if (!ALLOWED_PHOTO_MIMES.has(mime) && !ALLOWED_PHOTO_EXT.test(f.name)) {
        setPhotoErr(uiText.typeErr);
        return;
      }
      if (f.size === 0 || f.size > MAX_PHOTO_BYTES) {
        setPhotoErr(uiText.sizeErr);
        return;
      }
    }

    setPhotoBusy(true);
    try {
      for (const file of files) {
        const base64 = await fileToBase64(file);
        const contentType = file.type && ALLOWED_PHOTO_MIMES.has(file.type.toLowerCase())
          ? file.type.toLowerCase()
          : /\.png$/i.test(file.name)
            ? 'image/png'
            : 'image/jpeg';

        const res = await fetch('/api/ai/detect-photo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileBase64: base64,
            fileName: file.name,
            contentType,
            language: lang,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || `Upload failed (${res.status})`);
        }

        const newItem: UploadedPhotoItem = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          url: data.fileUrl,
          previewUrl: data.fileUrl,
          fileName: file.name,
          detectedCategory: data?.detection?.category,
          detectedSubject: data?.detection?.detectedSubject,
          provider: data?.detection?.provider,
        };
        setPhotos((prev) => (prev.length < MAX_PHOTOS ? [...prev, newItem] : prev));

        // Auto-fill editable form fields on detection (first photo or when category isn't set yet)
        if (data?.detection) {
          const det = data.detection;
          if (det.category && (!category || photos.length === 0)) {
            setCategory(det.category);
          }
          if (det.title && !title.trim()) {
            setTitle(String(det.title).slice(0, 110));
          }
          if (det.description && !description.trim()) {
            setDescription(String(det.description).slice(0, 900));
          }
          if (det.priority && (!category || photos.length === 0)) {
            setPriority(String(det.priority));
          }
          setAutoFillBadge(
            `${det.categoryLabel || det.category} · ${Math.round((Number(det.confidence) || 0.7) * 100)}%`
          );
        }
      }
    } catch (e: any) {
      setPhotoErr(e?.message || 'Photo upload failed.');
    } finally {
      setPhotoBusy(false);
      if (cameraRef.current) cameraRef.current.value = '';
      if (galleryRef.current) galleryRef.current.value = '';
    }
  };

  const removePhoto = (id: string) => {
    setPhotos((prev) => prev.filter((p) => p.id !== id));
    setPhotoErr('');
  };

  const runSeverityAnalysis = useCallback(async (force = false, photoCountOverride?: number) => {
    const cleanTitle = title.trim();
    const cleanDesc = description.trim();
    if (cleanTitle.length < 4 && cleanDesc.length < 8) return null;
    const effectivePhotoCount = photoCountOverride !== undefined ? photoCountOverride : photos.length;
    const key = `${category}::${cleanTitle}::${cleanDesc}::${address.trim()}::p${effectivePhotoCount}`;
    if (!force && key === lastAnalyzedKey && severityAnalysis) {
      return severityAnalysis;
    }
    setAnalyzingSeverity(true);
    try {
      const res = await fetch('/api/ai/severity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: cleanTitle,
          description: cleanDesc,
          text: `${cleanTitle}. ${cleanDesc}`.trim(),
          category,
          location: [address.trim(), landmark.trim(), taluka.trim()].filter(Boolean).join(', '),
          language: lang,
          hasPhoto: effectivePhotoCount > 0,
          photoCount: effectivePhotoCount,
        }),
      });
      const data = await res.json();
      if (res.ok && data?.analysis) {
        setSeverityAnalysis(data.analysis);
        setLastAnalyzedKey(key);
        const mappedPrio =
          data.analysis.severity === 'CRITICAL'
            ? 'critical'
            : data.analysis.severity === 'HIGH'
              ? 'high'
              : data.analysis.severity === 'LOW'
                ? 'low'
                : 'medium';
        setPriority(mappedPrio);
        return data.analysis as SmartSeverityAnalysis;
      }
    } catch {
      // Backend still computes authoritative severity on submit
    } finally {
      setAnalyzingSeverity(false);
    }
    return null;
  }, [category, title, description, address, landmark, taluka, lang, photos.length, lastAnalyzedKey, severityAnalysis]);

  useEffect(() => {
    if (step === 3 && (title.trim().length >= 4 || description.trim().length >= 8)) {
      const key = `${category}::${title.trim()}::${description.trim()}::${address.trim()}::p${photos.length}`;
      if (key !== lastAnalyzedKey && !analyzingSeverity) {
        void runSeverityAnalysis(false);
      }
    }
  }, [step, category, title, description, address, photos.length, lastAnalyzedKey, analyzingSeverity, runSeverityAnalysis]);

  // Auto-analyze severity when user finishes typing description or attaches/removes a photo
  useEffect(() => {
    const cleanTitle = title.trim();
    const cleanDesc = description.trim();
    if (cleanTitle.length < 4 && cleanDesc.length < 8) return;
    const key = `${category}::${cleanTitle}::${cleanDesc}::${address.trim()}::p${photos.length}`;
    if (key === lastAnalyzedKey) return;
    const timer = window.setTimeout(() => {
      void runSeverityAnalysis(false);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [category, title, description, address, photos.length, lastAnalyzedKey, runSeverityAnalysis]);

  const criticalEvidenceMissing =
    severityAnalysis?.severity === 'CRITICAL' && photos.length === 0 && !manualBypass;

  const canNext = () => {
    if (step === 0) return !!category;
    if (step === 1) return title.trim().length >= 6 && description.trim().length >= 10;
    if (step === 2) return address.trim().length >= 3;
    if (step === 3) return !analyzingSeverity && !photoBusy && !criticalEvidenceMissing;
    return true;
  };

  const buildNormalizedAnswers = () => {
    const out: Record<string, string | number | boolean> = {};
    for (const f of activeRequiredFields) {
      const val = dynamicAnswers[f.field_id];
      if (val === undefined || val === '') continue;
      if (f.field_type === 'integer') {
        const n = Number(val);
        if (Number.isInteger(n)) out[f.field_id] = n;
      } else if (f.field_type === 'boolean') {
        out[f.field_id] = Boolean(val);
      } else {
        out[f.field_id] = String(val).trim();
      }
    }
    return out;
  };

  const submit = async () => {
    setErr('');
    if (!user) {
      setErr(uiText.loginFirst);
      return;
    }

    const answersObj = buildNormalizedAnswers();
    const photoUrls = photos.map((p) => p.url).slice(0, MAX_PHOTOS);
    const payload: Record<string, unknown> = {
      title: title.trim(),
      description: description.trim(),
      category,
      department_id: dept?.id,
      ward_id: wardIdResolved,
      taluka: taluka.trim() || 'Nanded',
      citizen_user_id: user.id,
      citizen_name: profile?.full_name || 'Citizen',
      citizen_phone: profile?.phone || '',
      location_text: address.trim(),
      landmark: landmark.trim(),
      latitude,
      longitude,
      priority,
      photo_url: photoUrls[0] || null,
      photo_urls: photoUrls,
      is_public: isPublic,
      channel: 'web',
      language: lang,
      actor_role: 'citizen',
      actor_name: profile?.full_name || 'Citizen',
      client_request_id: clientRequestId,
      answers_json: Object.keys(answersObj).length > 0 ? answersObj : undefined,
      manual_verification_bypass: manualBypass,
      manual_verification_reason: manualBypass ? manualBypassReason.trim() : undefined,
    };

    setBusy(true);
    try {
      const res = await fetch('/api/grievances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data?.code === 'EVIDENCE_REQUIRED') {
          if (data.analysis) {
            setSeverityAnalysis(data.analysis);
            setPriority('critical');
          }
          setStep(3);
          setErr(data.error || 'Photo evidence is mandatory for CRITICAL complaints.');
          return;
        }
        throw new Error(data?.error || `Database save failed (${res.status})`);
      }

      // Strictly confirm persisted DB record before showing success!
      if (!data?.id || !data?.token) {
        throw new Error('Server did not return a saved complaint ID or Token. Please retry.');
      }
      submittedRef.current = true;
      latestDraftRef.current = null;
      if (draftStorageKey) {
        setSavedDrafts(deleteComplaintDraft(draftStorageKey, clientRequestId));
      }
      setDraftSavedAt('');
      setCreated(data as Grievance & { deduplicated?: boolean });
    } catch (e) {
      if (isLikelyNetworkError(e)) {
        enqueuePendingSubmission(user.id, {
          submissionKey: clientRequestId,
          source: 'FORM',
          endpoint: '/api/grievances',
          summaryLabel: title.trim() || description.trim() || category || 'Civic complaint',
          sensitive: !isPublic,
          draftId: clientRequestId,
          payload,
        });
        setErr(
          'Your internet connection was interrupted. Your complaint has been saved and will be submitted automatically when the connection is restored.'
        );
      } else {
        setErr(e instanceof Error ? e.message : 'Submission failed — complaint was NOT saved.');
      }
    } finally {
      setBusy(false);
    }
  };

  const photoPickerBox = (
    <div className="rounded-2xl border-2 border-dashed border-brand/30 bg-brand-50/40 p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[13px] font-bold text-ink flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-brand" /> {uiText.photoHeading}
          </p>
          <p className="text-[11.5px] text-muted mt-0.5">{uiText.photoSub}</p>
        </div>
        <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-white border border-line text-brand shrink-0">
          {photos.length}/{MAX_PHOTOS}
        </span>
      </div>

      {/* 2 Clear Buttons: Take Photo & Choose from Gallery / Files */}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={photoBusy || photos.length >= MAX_PHOTOS}
          onClick={() => cameraRef.current?.click()}
        >
          <Camera className="w-4 h-4" /> {uiText.takePhoto}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={photoBusy || photos.length >= MAX_PHOTOS}
          onClick={() => galleryRef.current?.click()}
        >
          <ImagePlus className="w-4 h-4" /> {uiText.chooseGallery}
        </Button>
      </div>

      {photoBusy && (
        <div className="flex items-center gap-2 text-xs font-semibold text-brand">
          <Loader2 className="w-4 h-4 animate-spin" /> {uiText.detecting}
        </div>
      )}

      {autoFillBadge && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11.5px] text-emerald-900 flex flex-wrap items-center gap-2">
          <Sparkles className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span className="font-medium">{uiText.autoFilled}</span>
          <span className="font-bold px-2 py-0.5 rounded-full bg-white border border-emerald-300 text-emerald-800">
            {autoFillBadge}
          </span>
        </div>
      )}

      {photoErr && (
        <p role="alert" className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
          {photoErr}
        </p>
      )}

      {photos.length > 0 && (
        <div className="grid grid-cols-3 gap-3 pt-1">
          {photos.map((item) => (
            <div key={item.id} className="relative rounded-xl border border-line bg-white overflow-hidden">
              <img
                src={item.previewUrl}
                alt={item.fileName}
                className="w-full h-24 sm:h-28 object-cover"
              />
              <button
                type="button"
                aria-label={uiText.removePhoto}
                onClick={() => removePhoto(item.id)}
                className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-white/95 border border-rose-200 text-rose-600 shadow grid place-items-center hover:bg-rose-50 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
              <div className="px-2 py-1 text-[10px] text-muted truncate border-t border-line">
                {item.detectedCategory ? tCategory(item.detectedCategory) : item.fileName}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <CitizenShell>
      {/* Hidden File Inputs shared across Step 0 & Step 3 */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/jpeg,image/png"
        capture="environment"
        className="hidden"
        onChange={(e) => void handlePhotoFiles(e.target.files)}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/jpeg,image/png"
        multiple
        className="hidden"
        onChange={(e) => void handlePhotoFiles(e.target.files)}
      />

      {created ? (
        <div className="max-w-xl mx-auto">
          <Card className="p-8 text-center">
            <div className="w-16 h-16 rounded-2xl bg-ok-50 text-ok grid place-items-center mx-auto">
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <h1 className="font-display text-2xl mt-5">{uiText.successTitle}</h1>
            <p className="text-sm text-muted mt-1.5">{created.title}</p>
            {created.deduplicated && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-brand-50 border border-brand/20 px-3 py-1 text-[11px] font-semibold text-brand">
                Idempotent retry — returned existing DB ticket
              </p>
            )}

            <div className="mt-6 rounded-2xl border-2 border-dashed border-brand/30 bg-brand-50 p-5">
              <p className="text-[11px] uppercase tracking-wider font-bold text-brand">{t('yourToken')}</p>
              <p className="font-mono font-bold text-2xl text-brand mt-1 tracking-wide">{created.token}</p>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(created.token);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-bold text-brand hover:underline cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> {copied ? 'Copied!' : 'Copy token'}
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 text-left">
              <div className="rounded-xl border border-line p-3">
                <p className="text-[11px] uppercase tracking-wider text-muted font-bold">{t('department')}</p>
                <p className="text-[13px] font-semibold mt-0.5">
                  {created.department_name || (dept ? dept[`name_${lang}` as 'name_en'] : '—')}
                </p>
              </div>
              <div className="rounded-xl border border-line p-3">
                <p className="text-[11px] uppercase tracking-wider text-muted font-bold">{t('slaPromise')}</p>
                <p className="text-[13px] font-semibold mt-0.5">{fmtDate(created.due_at)}</p>
              </div>
            </div>

            {photos.length > 0 && (
              <div className="mt-4 text-left">
                <p className="text-[11px] uppercase tracking-wider text-muted font-bold mb-1.5">
                  {uiText.photosCount}: {photos.length}
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {photos.map((p) => (
                    <img key={p.id} src={p.previewUrl} alt={p.fileName} className="h-16 w-full rounded-lg border border-line object-cover" />
                  ))}
                </div>
              </div>
            )}

            <div className="flex gap-3 mt-6">
              <Link href={`/g/${created.id}`} className="flex-1">
                <Button className="w-full">
                  <FileCheck2 className="w-4 h-4" /> {t('view')}
                </Button>
              </Link>
              <Button variant="outline" className="flex-1" onClick={() => router.push('/my')}>
                {t('navMine')}
              </Button>
            </div>
          </Card>
        </div>
      ) : (
        <div className="max-w-3xl mx-auto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="font-display text-[30px] leading-tight">{t('navNew')}</h1>
              <p className="text-sm text-muted mt-1">{t('heroSub')}</p>
            </div>
            <div className="flex items-center gap-2">
              {draftSavedAt && activeTab === 'form' && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
                  <BookmarkCheck className="w-3.5 h-3.5" /> {uiText.draftAutoSaved} · {timeAgo(draftSavedAt, lang)}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-50 border border-brand/20 text-[11px] font-bold text-brand">
                Policy {activePolicyVersion}
              </span>
            </div>
          </div>

          {/* Sub-tabs inside File grievance: New Complaint | Saved Drafts */}
          <div className="mt-4 flex flex-wrap items-center gap-2 border-b border-line pb-3">
            <button
              type="button"
              onClick={() => setActiveTab('form')}
              className={cx(
                'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12.5px] font-bold transition cursor-pointer',
                activeTab === 'form'
                  ? 'bg-night text-white shadow-xs'
                  : 'bg-white border border-line text-muted hover:text-ink'
              )}
            >
              <FileEdit className="w-4 h-4" /> {uiText.tabNew}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('drafts')}
              className={cx(
                'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12.5px] font-bold transition cursor-pointer',
                activeTab === 'drafts'
                  ? 'bg-night text-white shadow-xs'
                  : 'bg-white border border-line text-muted hover:text-ink'
              )}
            >
              <Clock className="w-4 h-4" /> {uiText.tabDrafts}
              <span
                className={cx(
                  'px-1.5 py-0.5 rounded-full text-[10.5px] font-bold',
                  activeTab === 'drafts'
                    ? 'bg-accent text-[#2B1B03]'
                    : savedDrafts.length > 0
                      ? 'bg-emerald-600 text-white'
                      : 'bg-paper text-muted'
                )}
              >
                {savedDrafts.length}
              </span>
            </button>
          </div>

          {draftToast && (
            <div className="mt-4 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-900 px-4 py-2.5 text-[12.5px] font-semibold flex items-center gap-2">
              <BookmarkCheck className="w-4 h-4 shrink-0 text-emerald-700" />
              <span>{draftToast}</span>
            </div>
          )}

          {activeTab === 'form' &&
            savedDrafts.length > 0 &&
            !hasMeaningfulDraftContent({ category, title, description, wardId, address, landmark, photos, dynamicAnswers }) && (
              <div className="mt-4 rounded-xl border-2 border-amber-300 bg-amber-50 px-4 py-3 text-[12.5px] text-amber-950 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                    {uiText.resumeBanner} ({savedDrafts.length})
                  </p>
                  <p className="text-[11.5px] text-amber-900/80 truncate mt-0.5">
                    Latest: <strong>{savedDrafts[0].title.trim() || savedDrafts[0].description.trim().slice(0, 60) || savedDrafts[0].category || uiText.untitledDraft}</strong> · {timeAgo(savedDrafts[0].savedAt, lang)}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button type="button" size="sm" onClick={() => handleResumeDraft(savedDrafts[0])}>
                    {uiText.continueDraft} <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                  {savedDrafts.length > 1 && (
                    <Button type="button" size="sm" variant="outline" onClick={() => setActiveTab('drafts')}>
                      {uiText.viewDrafts}
                    </Button>
                  )}
                </div>
              </div>
            )}

          {!user && (
            <div className="mt-4 rounded-xl border border-[#E7D8B6] bg-[#FDF8EC] px-4 py-3 text-sm text-[#6E4F12] flex flex-wrap items-center justify-between gap-3">
              <span>{uiText.loginFirst}</span>
              <Link href="/login">
                <Button size="sm">{t('login')}</Button>
              </Link>
            </div>
          )}

          {activeTab === 'drafts' ? (
            <div className="mt-5 space-y-3">
              {savedDrafts.length === 0 ? (
                <Card className="p-8 text-center">
                  <Clock className="w-8 h-8 text-muted mx-auto mb-2 opacity-70" />
                  <p className="font-display text-lg text-ink">{uiText.noDraftsTitle}</p>
                  <p className="text-[13px] text-muted mt-1 max-w-md mx-auto">{uiText.noDraftsSub}</p>
                  <Button type="button" className="mt-4" onClick={handleStartFresh}>
                    <FileEdit className="w-4 h-4" /> {uiText.tabNew}
                  </Button>
                </Card>
              ) : (
                <>
                  <div className="flex justify-end">
                    <Button type="button" size="sm" variant="outline" onClick={handleStartFresh}>
                      <FileEdit className="w-3.5 h-3.5" /> {uiText.startFresh}
                    </Button>
                  </div>
                  {savedDrafts.map((d) => {
                    const catLabel = d.category
                      ? CATEGORIES.find((c) => c.key === d.category)?.label[
                          lang === 'mr' ? 1 : lang === 'hi' ? 2 : 0
                        ] || d.category
                      : 'Draft';
                    const stepNum = Math.min(steps.length, Math.max(1, (Number(d.step) || 0) + 1));
                    return (
                      <Card key={d.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-line hover:border-brand/40 transition">
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10.5px] font-bold uppercase tracking-wide">
                              Draft
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-brand-50 border border-brand/20 text-brand text-[10.5px] font-bold">
                              {catLabel}
                            </span>
                            <span className="text-[11px] font-semibold text-muted">
                              {uiText.stepLabel} {stepNum} {uiText.ofLabel} {steps.length} · {steps[stepNum - 1]}
                            </span>
                            <span className="text-[11px] text-muted">
                              · {timeAgo(d.savedAt, lang)}
                            </span>
                          </div>
                          <p className="text-[14.5px] font-bold text-ink truncate">
                            {d.title.trim() || d.description.trim().slice(0, 70) || uiText.untitledDraft}
                          </p>
                          {(d.address.trim() || d.photos.length > 0) && (
                            <p className="text-[12px] text-muted flex flex-wrap gap-x-3 gap-y-0.5">
                              {d.address.trim() && (
                                <span className="inline-flex items-center gap-1 truncate max-w-xs">
                                  <MapPin className="w-3 h-3 shrink-0" /> {d.address}
                                </span>
                              )}
                              {d.photos.length > 0 && (
                                <span>{d.photos.length} photo(s) attached</span>
                              )}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Button type="button" size="sm" onClick={() => handleResumeDraft(d)}>
                            {uiText.continueDraft} <ArrowRight className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="text-danger border-[#EFC6BE]"
                            onClick={() => handleDeleteDraft(d.id)}
                          >
                            <Trash2 className="w-3.5 h-3.5" /> {uiText.deleteDraft}
                          </Button>
                        </div>
                      </Card>
                    );
                  })}
                </>
              )}
            </div>
          ) : (
            <>

          <div className="flex items-center gap-1 my-6 overflow-x-auto pb-1">
            {steps.map((s, i) => (
              <div key={s} className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => i < step && setStep(i)}
                  className={cx(
                    'flex items-center gap-2 px-3 py-2 rounded-xl text-[12px] font-bold transition',
                    i === step ? 'bg-night text-white' : i < step ? 'bg-brand-50 text-brand' : 'bg-white border border-line text-muted'
                  )}
                >
                  <span
                    className={cx(
                      'w-5 h-5 rounded-full grid place-items-center text-[10px]',
                      i === step ? 'bg-accent text-[#2B1B03]' : i < step ? 'bg-brand text-white' : 'bg-paper'
                    )}
                  >
                    {i < step ? <CheckCircle2 className="w-3 h-3" /> : i + 1}
                  </span>
                  <span className="hidden sm:inline">{s}</span>
                </button>
                {i < steps.length - 1 && <span className="w-4 h-px bg-line" />}
              </div>
            ))}
          </div>

          <Card className="p-5 sm:p-7">
            <AnimatePresence mode="wait">
              <motion.div key={step}>
                {step === 0 && (
                  <div className="space-y-5">
                    {photoPickerBox}

                    <div>
                      <h2 className="font-display text-xl mb-3">{t('stepCategory')}</h2>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {CATEGORIES.map((c) => {
                          const Icon = CATEGORY_ICONS[c.icon] || CircleHelp;
                          const active = category === c.key;
                          return (
                            <button
                              key={c.key}
                              type="button"
                              onClick={() => setCategory(c.key)}
                              className={cx(
                                'p-4 rounded-2xl border-2 text-left transition-all duration-200 hover:-translate-y-0.5',
                                active ? 'border-brand bg-brand-50 shadow-md' : 'border-line bg-white hover:border-brand-400'
                              )}
                            >
                              <Icon className={cx('w-6 h-6 mb-2', active ? 'text-brand' : 'text-muted')} />
                              <p className={cx('text-[13px] font-bold leading-tight', active && 'text-brand')}>
                                {c.label[lang === 'mr' ? 1 : lang === 'hi' ? 2 : 0]}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {step === 1 && (
                  <div className="space-y-4">
                    <h2 className="font-display text-xl">{t('stepDetails')}</h2>
                    <Field label={t('titleLabel')} required hint="min 6 characters">
                      <Input
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="Overflowing drain near bus stand"
                        maxLength={110}
                      />
                    </Field>
                    <Field label={t('descLabel')} required hint="min 10 characters">
                      <Textarea
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Describe what is wrong, since when, and how it affects residents."
                        maxLength={900}
                      />
                    </Field>
                    <Field label={t('priority')} hint="Auto-suggested — you can change it">
                      <div className="flex flex-wrap items-center gap-2">
                        <Select value={priority} onChange={(e) => setPriority(e.target.value)} className="flex-1 min-w-[180px]">
                          <option value="low">Low / कमी / कम</option>
                          <option value="medium">Medium / मध्यम</option>
                          <option value="high">High / जास्त / उच्च</option>
                          <option value="critical">Critical / अतितात्काळ</option>
                        </Select>
                        <Button
                          type="button"
                          variant="outline"
                          loading={analyzingSeverity}
                          disabled={title.trim().length < 4 && description.trim().length < 8}
                          onClick={() => void runSeverityAnalysis(true)}
                        >
                          Analyse Severity (AI)
                        </Button>
                      </div>
                      {severityAnalysis && (
                        <div
                          className={cx(
                            'mt-2.5 rounded-xl border px-3.5 py-2.5 text-[11.5px] space-y-1',
                            severityAnalysis.severity === 'CRITICAL'
                              ? 'bg-red-50 border-red-300 text-red-900'
                              : severityAnalysis.severity === 'HIGH'
                                ? 'bg-orange-50 border-orange-300 text-orange-900'
                                : severityAnalysis.severity === 'MEDIUM'
                                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          )}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <SeverityPill severity={severityAnalysis.severity} />
                            <span className="px-2 py-0.5 rounded-full bg-white/90 border border-current/20 font-bold text-[10.5px]">
                              SLA: {severityAnalysis.slaHours || (severityAnalysis.severity === 'CRITICAL' ? 4 : severityAnalysis.severity === 'HIGH' ? 12 : severityAnalysis.severity === 'MEDIUM' ? 24 : 48)} hrs
                            </span>
                            <span className="font-semibold">
                              {Math.round(severityAnalysis.confidence * 100)}% confidence
                            </span>
                            {severityAnalysis.evidenceRequired && (
                              <span className="font-bold text-red-700">· Photo mandatory</span>
                            )}
                            {severityAnalysis.severity === 'HIGH' && (
                              <span className="font-bold text-orange-800">· Photo recommended</span>
                            )}
                          </div>
                          <p className="leading-snug">{severityAnalysis.reason}</p>
                        </div>
                      )}
                    </Field>

                    {activeRequiredFields.length > 0 && (
                      <div className="rounded-xl border border-brand/25 bg-brand-50/60 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-bold text-brand uppercase tracking-wide">
                            Additional Policy Questions ({activePolicyVersion})
                          </p>
                          <span className="text-[11px] text-brand/80">
                            {activeMasterCategory?.category_id} · {activeMasterCategory?.sla_days}d SLA
                          </span>
                        </div>
                        {activeRequiredFields.map((f) => {
                          const val = dynamicAnswers[f.field_id];
                          if (f.field_type === 'boolean') {
                            return (
                              <label key={f.field_id} className="flex items-center gap-2.5 text-[13px] font-medium text-ink cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(val)}
                                  onChange={(e) => setDynamicAnswers((prev) => ({ ...prev, [f.field_id]: e.target.checked }))}
                                  className="w-4 h-4 accent-[#0D5C56]"
                                />
                                <span>{f.prompt}</span>
                              </label>
                            );
                          }
                          if (f.field_type === 'enum') {
                            const choices = (f.constraint || '')
                              .split('|')
                              .map((c) => c.trim())
                              .filter(Boolean);
                            return (
                              <Field key={f.field_id} label={f.prompt} hint={f.field_id}>
                                <Select
                                  value={String(val ?? '')}
                                  onChange={(e) => setDynamicAnswers((prev) => ({ ...prev, [f.field_id]: e.target.value }))}
                                >
                                  <option value="">Select…</option>
                                  {choices.map((ch) => (
                                    <option key={ch} value={ch}>
                                      {ch}
                                    </option>
                                  ))}
                                </Select>
                              </Field>
                            );
                          }
                          if (f.field_type === 'integer') {
                            return (
                              <Field key={f.field_id} label={f.prompt} hint={f.constraint ? `Range: ${f.constraint}` : 'Whole number'}>
                                <Input
                                  type="number"
                                  step={1}
                                  value={val === undefined ? '' : String(val)}
                                  onChange={(e) => setDynamicAnswers((prev) => ({ ...prev, [f.field_id]: e.target.value }))}
                                />
                              </Field>
                            );
                          }
                          return (
                            <Field key={f.field_id} label={f.prompt} hint={f.field_id}>
                              <Input
                                value={String(val ?? '')}
                                onChange={(e) => setDynamicAnswers((prev) => ({ ...prev, [f.field_id]: e.target.value }))}
                              />
                            </Field>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {step === 2 && (
                  <div className="space-y-4">
                    <h2 className="font-display text-xl">{t('stepLocation')}</h2>
                    <div className="grid sm:grid-cols-2 gap-4">
                      <Field label={t('ward')} required>
                        <Select value={wardId} onChange={(e) => setWardId(e.target.value)}>
                          <option value="">{t('selectWard')}</option>
                          {meta.wards.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.code} · {w[`name_${lang}` as 'name_en']}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Taluka / तालुका" hint="Local SLA rule lookup">
                        <Input value={taluka} onChange={(e) => setTaluka(e.target.value)} placeholder="Nanded" />
                      </Field>
                    </div>
                    <Field label={t('addressLabel')} required>
                      <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Shivaji Chowk to Market Road" />
                    </Field>
                    <Field label={t('landmarkLabel')} hint={t('optional')}>
                      <Input value={landmark} onChange={(e) => setLandmark(e.target.value)} placeholder="Opposite Zilla Parishad school" />
                    </Field>

                    <CitizenMapPicker
                      latitude={latitude}
                      longitude={longitude}
                      onChange={(nextLat, nextLng, resolvedAddress) => {
                        setLatitude(nextLat);
                        setLongitude(nextLng);
                        if (resolvedAddress && !address.trim()) {
                          setAddress(resolvedAddress);
                        }
                      }}
                    />

                    <div className="flex items-start gap-2.5 rounded-xl bg-brand-50 border border-[#C6E0D9] p-3.5">
                      <MapPin className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                      <p className="text-[12.5px] text-brand leading-relaxed">
                        Accurate ward, taluka, and map pin details help route your complaint to the right field officer under Policy {activePolicyVersion}.
                      </p>
                    </div>
                  </div>
                )}

                {step === 3 && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-display text-xl">{t('stepEvidence')}</h2>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        loading={analyzingSeverity}
                        onClick={() => void runSeverityAnalysis(true)}
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Re-run AI Severity
                      </Button>
                    </div>

                    {severityAnalysis && (
                      <div
                        className={cx(
                          'rounded-xl border px-3.5 py-2.5 text-xs space-y-1',
                          severityAnalysis.severity === 'CRITICAL'
                            ? 'bg-red-50 border-red-300 text-red-900'
                            : severityAnalysis.severity === 'HIGH'
                              ? 'bg-orange-50 border-orange-300 text-orange-900'
                              : severityAnalysis.severity === 'MEDIUM'
                                ? 'bg-amber-50 border-amber-300 text-amber-900'
                                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        )}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <SeverityPill severity={severityAnalysis.severity} />
                          <span className="px-2 py-0.5 rounded-full bg-white/90 border border-current/20 font-bold text-[10.5px]">
                            SLA: {severityAnalysis.slaHours || (severityAnalysis.severity === 'CRITICAL' ? 4 : severityAnalysis.severity === 'HIGH' ? 12 : severityAnalysis.severity === 'MEDIUM' ? 24 : 48)} hrs
                          </span>
                          <span className="font-bold">
                            Severity Assessment ({Math.round(severityAnalysis.confidence * 100)}%)
                          </span>
                        </div>
                        <p>{severityAnalysis.reason}</p>
                        <p className="text-[11px] font-semibold">
                          {severityAnalysis.severity === 'CRITICAL'
                            ? 'Photo is MANDATORY for CRITICAL safety complaints.'
                            : severityAnalysis.severity === 'HIGH'
                              ? 'Photo is strongly recommended for HIGH priority complaints.'
                              : 'Photo optional — attaching a clear photo increases confidence and helps officers act faster.'}
                        </p>
                      </div>
                    )}

                    {photoPickerBox}

                    {criticalEvidenceMissing && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2 text-xs text-amber-950">
                        <label className="flex items-start gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={manualBypass}
                            onChange={(e) => setManualBypass(e.target.checked)}
                            className="mt-0.5 w-4 h-4 accent-amber-700"
                          />
                          <span>
                            <strong className="block">Emergency / Cannot Upload Photo — Request Manual Verification</strong>
                            <span className="text-[11px] text-amber-900">
                              Ticket routes directly to an authorised officer for urgent manual review.
                            </span>
                          </span>
                        </label>
                        {manualBypass && (
                          <input
                            value={manualBypassReason}
                            onChange={(e) => setManualBypassReason(e.target.value)}
                            placeholder="Briefly explain why photo could not be attached"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white text-xs text-slate-900"
                            maxLength={250}
                          />
                        )}
                      </div>
                    )}

                    {err && <ErrorNote message={err} />}

                    <label className="flex items-start gap-3 rounded-xl border border-line p-3.5 cursor-pointer hover:border-brand-400 transition">
                      <input
                        type="checkbox"
                        checked={isPublic}
                        onChange={(e) => setIsPublic(e.target.checked)}
                        className="mt-1 w-4 h-4 accent-[#0D5C56]"
                      />
                      <span>
                        <span className="block text-[13px] font-bold flex items-center gap-1.5">
                          <Globe className="w-4 h-4 text-brand" /> {t('makePublic')}
                        </span>
                        <span className="block text-[12px] text-muted mt-0.5">
                          Other residents can view this civic issue on the transparency board.
                        </span>
                      </span>
                    </label>
                  </div>
                )}

                {step === 4 && (
                  <div className="space-y-4">
                    <h2 className="font-display text-xl">{t('stepReview')}</h2>
                    <div className="rounded-2xl border border-line divide-y divide-[#EFE9DD]">
                      {[
                        [t('category'), CATEGORIES.find((c) => c.key === category)?.label[lang === 'mr' ? 1 : lang === 'hi' ? 2 : 0] || '—'],
                        [t('titleLabel'), title],
                        [t('descLabel'), description],
                        [t('priority'), priority],
                        [t('ward'), meta.wards.find((w) => w.id === wardIdResolved)?.[`name_${lang}` as 'name_en'] || '—'],
                        ['Taluka', taluka || 'Nanded'],
                        [t('addressLabel'), address],
                        [t('landmarkLabel'), landmark || '—'],
                        ['Coordinates', latitude !== null && longitude !== null ? `${latitude.toFixed(5)}, ${longitude.toFixed(5)}` : '—'],
                        [t('department'), activeMasterCategory?.responsible_department || (dept ? dept[`name_${lang}` as 'name_en'] : '—')],
                        [
                          t('slaPromise'),
                          severityAnalysis?.severity === 'CRITICAL'
                            ? '4 hours (CRITICAL)'
                            : severityAnalysis?.severity === 'HIGH'
                              ? '12 hours (HIGH)'
                              : activeMasterCategory
                                ? `${activeMasterCategory.sla_days} days (${activePolicyVersion})`
                                : `${dept?.sla_hours || 48} hours`,
                        ],
                      ].map(([k, v]) => (
                        <div key={k as string} className="flex gap-4 px-4 py-2.5">
                          <span className="text-[12px] font-bold text-muted w-32 shrink-0 uppercase tracking-wide">{k}</span>
                          <span className="text-[13.5px] flex-1 break-words">{v}</span>
                        </div>
                      ))}
                      {activeRequiredFields.map((f) => (
                        <div key={f.field_id} className="flex gap-4 px-4 py-2.5 bg-brand-50/30">
                          <span className="text-[12px] font-bold text-brand w-32 shrink-0 uppercase tracking-wide">{f.field_id}</span>
                          <span className="text-[13.5px] flex-1 break-words">
                            {dynamicAnswers[f.field_id] !== undefined && dynamicAnswers[f.field_id] !== ''
                              ? String(dynamicAnswers[f.field_id])
                              : 'Not provided (flagged for follow-up)'}
                          </span>
                        </div>
                      ))}
                    </div>
                    {photos.length > 0 && (
                      <div className="grid grid-cols-3 gap-2">
                        {photos.map((p) => (
                          <img key={p.id} src={p.previewUrl} alt={p.fileName} className="h-24 w-full rounded-xl border border-line object-cover" />
                        ))}
                      </div>
                    )}
                    {err && <ErrorNote message={err} />}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            <div className="flex flex-wrap items-center justify-between gap-3 mt-7 pt-5 border-t border-line">
              <div className="flex items-center gap-2">
                <Button variant="ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
                  <ArrowLeft className="w-4 h-4" /> {t('back')}
                </Button>
                {hasMeaningfulDraftContent({ category, title, description, address, landmark, photos, dynamicAnswers }) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleSaveDraftNow}
                  >
                    <BookmarkCheck className="w-3.5 h-3.5 text-emerald-700" /> {uiText.saveDraft}
                  </Button>
                )}
              </div>
              {step < steps.length - 1 ? (
                <Button onClick={() => setStep((s) => s + 1)} disabled={!canNext()}>
                  {t('next')} <ArrowRight className="w-4 h-4" />
                </Button>
              ) : (
                <Button variant="accent" size="lg" loading={busy} onClick={() => void submit()}>
                  <CheckCircle2 className="w-4 h-4" /> {t('submitGrievance')}
                </Button>
              )}
            </div>
          </Card>
          </>
          )}
        </div>
      )}
    </CitizenShell>
  );
}
