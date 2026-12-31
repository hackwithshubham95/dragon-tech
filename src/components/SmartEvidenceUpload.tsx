'use client';

import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';

export type SmartSeverityLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export interface SmartSeverityAnalysis {
  severity: SmartSeverityLevel;
  slaHours?: number;
  reason: string;
  confidence: number;
  evidenceRequired: boolean;
  recommendedDepartment: string;
  recommendedDepartmentName: string;
  suggestedPriority: 'IMMEDIATE' | 'STANDARD' | 'ROUTINE' | 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  evidencePolicy: 'MANDATORY' | 'RECOMMENDED' | 'NOT_REQUIRED';
  matchedKeywords?: string[];
  provider: string;
  modelUsed: string;
  aiFailed: boolean;
  fallbackReason?: string;
}

export interface ClientImageVerification {
  status: 'VERIFIED' | 'FAILED' | 'MANUAL_REVIEW';
  matchesComplaint: boolean | null;
  issueVisible: boolean | null;
  isBlurry: boolean | null;
  isIrrelevant: boolean | null;
  isDuplicate: boolean;
  duplicateRefs?: string[];
  detectedSubject?: string;
  confidence: number;
  reason: string;
  provider?: string;
  modelUsed?: string;
  aiFailed?: boolean;
  allowReupload?: boolean;
  allowManualReview?: boolean;
}

const ALLOWED_EXTENSIONS = /\.(jpe?g|png|webp)$/i;
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_BYTES = 5 * 1024 * 1024;

export function validateClientImageFile(file: File): string | null {
  const mime = (file.type || '').toLowerCase();
  if (!ALLOWED_MIMES.has(mime) && !ALLOWED_EXTENSIONS.test(file.name)) {
    return 'Only JPG, JPEG, PNG, and WEBP images are supported.';
  }
  if (file.size === 0) {
    return 'Selected file is empty.';
  }
  if (file.size > MAX_BYTES) {
    return 'Image exceeds the 5 MB limit.';
  }
  return null;
}

export async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      resolve(res.includes(',') ? res.split(',')[1] : res);
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

export function SeverityPill({ severity }: { severity: SmartSeverityLevel }) {
  const cls =
    severity === 'CRITICAL'
      ? 'bg-red-100 text-red-800 border-red-300'
      : severity === 'HIGH'
      ? 'bg-orange-100 text-orange-800 border-orange-300'
      : severity === 'MEDIUM'
      ? 'bg-amber-100 text-amber-800 border-amber-300'
      : 'bg-emerald-100 text-emerald-800 border-emerald-300';
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wide ${cls}`}>
      {(severity === 'CRITICAL' || severity === 'HIGH') && <ShieldAlert className="w-3 h-3" />}
      {severity === 'MEDIUM' && <AlertTriangle className="w-3 h-3" />}
      {severity === 'LOW' && <CheckCircle2 className="w-3 h-3" />}
      {severity}
    </span>
  );
}

interface SmartEvidenceUploadProps {
  severityAnalysis: SmartSeverityAnalysis | null;
  analyzingSeverity: boolean;
  photoUrl: string;
  onPhotoChange: (url: string) => void;
  verification: ClientImageVerification | null;
  onVerificationChange: (v: ClientImageVerification | null) => void;
  complaintText: string;
  category?: string;
  manualBypass: boolean;
  onManualBypassChange: (checked: boolean) => void;
  manualBypassReason: string;
  onManualBypassReasonChange: (reason: string) => void;
  compact?: boolean;
}

export default function SmartEvidenceUpload({
  severityAnalysis,
  analyzingSeverity,
  photoUrl,
  onPhotoChange,
  verification,
  onVerificationChange,
  complaintText,
  category,
  manualBypass,
  onManualBypassChange,
  manualBypassReason,
  onManualBypassReasonChange,
  compact = false,
}: SmartEvidenceUploadProps) {
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const severity: SmartSeverityLevel = severityAnalysis?.severity || 'MEDIUM';

  const handleFile = async (file: File) => {
    setError('');
    const validationErr = validateClientImageFile(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }

    setBusy(true);
    try {
      const base64 = await fileToBase64(file);
      const res = await fetch('/api/evidence/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileBase64: base64,
          contentType: file.type || 'image/jpeg',
          fileName: file.name,
          complaintText: complaintText || category || 'Civic grievance',
          category,
          severity,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        // If user is not authenticated yet or upload failed, surface cleanly
        throw new Error(data.error || 'Image upload & AI verification failed.');
      }
      onPhotoChange(data.fileUrl);
      onVerificationChange(data.verification || null);
      if (data.verification?.status === 'VERIFIED') {
        onManualBypassChange(false);
      }
    } catch (e: any) {
      setError(e?.message || 'Upload failed.');
    } finally {
      setBusy(false);
      if (galleryRef.current) galleryRef.current.value = '';
      if (cameraRef.current) cameraRef.current.value = '';
    }
  };

  const bannerCls =
    severity === 'CRITICAL'
      ? 'bg-red-50 border-red-300 text-red-900'
      : severity === 'HIGH'
      ? 'bg-orange-50 border-orange-300 text-orange-900'
      : severity === 'MEDIUM'
      ? 'bg-amber-50 border-amber-300 text-amber-900'
      : 'bg-emerald-50 border-emerald-200 text-emerald-900';

  const evidenceBannerText =
    severity === 'CRITICAL'
      ? 'Photo MANDATORY for CRITICAL safety complaints (SLA: 4 hours). Upload a clear photo or use Emergency Manual Verification below.'
      : severity === 'HIGH'
      ? 'Photo strongly recommended for HIGH priority complaints (SLA: 12 hours) to speed up emergency field response.'
      : severity === 'MEDIUM'
      ? 'Photo optional, but recommended so field officers can inspect and resolve faster.'
      : 'Photo optional for LOW severity complaints (SLA: 48 hours).';

  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      {/* AI Severity Analysis Card */}
      {analyzingSeverity ? (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
          <Loader2 className="w-4 h-4 animate-spin text-brand shrink-0" />
          <span className="font-medium">AI is analysing full complaint context to detect severity…</span>
        </div>
      ) : severityAnalysis ? (
        <div className={`rounded-xl border px-3.5 py-2.5 space-y-1.5 text-xs ${bannerCls}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SeverityPill severity={severityAnalysis.severity} />
              <span className="font-bold">
                AI Severity Assessment ({Math.round((severityAnalysis.confidence || 0) * 100)}% confidence)
              </span>
            </div>
            <span className="text-[10px] font-mono opacity-80">
              {severityAnalysis.recommendedDepartment} · {severityAnalysis.aiFailed ? 'Fallback (Review)' : severityAnalysis.provider}
            </span>
          </div>
          <p className="leading-snug">{severityAnalysis.reason}</p>
          <p className="text-[11px] font-semibold">{evidenceBannerText}</p>
        </div>
      ) : null}

      {/* Hidden File Inputs: Camera & Gallery */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
        }}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
        }}
      />

      {/* Preview OR Upload Actions */}
      {photoUrl ? (
        <div className="rounded-xl border border-line bg-surface p-3 space-y-2.5">
          <div className="flex items-start gap-3">
            <div className="relative shrink-0">
              <img
                src={photoUrl}
                alt="Complaint evidence preview"
                className={compact ? 'h-20 w-20 rounded-lg border border-line object-cover' : 'h-28 w-28 rounded-xl border border-line object-cover'}
              />
              <button
                type="button"
                onClick={() => {
                  onPhotoChange('');
                  onVerificationChange(null);
                }}
                aria-label="Remove image"
                className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-white border border-rose-200 shadow-xs grid place-items-center text-rose-600 hover:bg-rose-50 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 min-w-0 space-y-1.5 text-xs">
              {busy ? (
                <div className="flex items-center gap-1.5 text-brand font-semibold">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> AI verifying uploaded image…
                </div>
              ) : verification ? (
                <>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {verification.status === 'VERIFIED' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-bold">
                        <ShieldCheck className="w-3 h-3" /> VERIFIED
                      </span>
                    ) : verification.status === 'FAILED' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-bold">
                        <XCircle className="w-3 h-3" /> VERIFICATION FAILED
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-bold">
                        <AlertTriangle className="w-3 h-3" /> MANUAL REVIEW
                      </span>
                    )}
                    {verification.confidence > 0 && (
                      <span className="text-[10px] text-slate-500">
                        {Math.round(verification.confidence * 100)}% conf.
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-700 leading-snug">{verification.reason}</p>
                  <div className="flex flex-wrap gap-1 pt-0.5 text-[10px]">
                    {verification.matchesComplaint !== null && (
                      <span className={`px-1.5 py-0.5 rounded border ${verification.matchesComplaint ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'}`}>
                        {verification.matchesComplaint ? '✓ Matches Complaint' : '✗ Mismatch'}
                      </span>
                    )}
                    {verification.issueVisible !== null && (
                      <span className={`px-1.5 py-0.5 rounded border ${verification.issueVisible ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'}`}>
                        {verification.issueVisible ? '✓ Issue Visible' : '✗ Not Visible'}
                      </span>
                    )}
                    {verification.isBlurry !== null && (
                      <span className={`px-1.5 py-0.5 rounded border ${!verification.isBlurry ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'}`}>
                        {!verification.isBlurry ? '✓ Clear Photo' : '✗ Blurry/Dark'}
                      </span>
                    )}
                    <span className={`px-1.5 py-0.5 rounded border ${!verification.isDuplicate ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'}`}>
                      {!verification.isDuplicate ? '✓ Unique' : '✗ Duplicate'}
                    </span>
                  </div>
                  {verification.status !== 'VERIFIED' && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => galleryRef.current?.click()}
                        className="px-2 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[10.5px] font-semibold text-slate-800 cursor-pointer"
                      >
                        Upload Another Photo
                      </button>
                      <button
                        type="button"
                        onClick={() => onManualBypassChange(true)}
                        className="px-2 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-[10.5px] font-semibold text-amber-900 cursor-pointer"
                      >
                        Send for Manual Review
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-[11px] text-slate-600">Photo attached. Ready for backend verification.</p>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div
          className={`rounded-xl border-2 border-dashed p-3.5 text-center space-y-2.5 ${
            severity === 'CRITICAL'
              ? 'border-red-300 bg-red-50/40'
              : 'border-line bg-paper/40'
          }`}
        >
          {busy ? (
            <div className="flex items-center justify-center gap-2 py-3 text-xs font-semibold text-brand">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Uploading securely &amp; running AI image verification…</span>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => cameraRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" /> Take Photo (Camera)
                </button>
                <button
                  type="button"
                  onClick={() => galleryRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5" /> Choose from Gallery
                </button>
              </div>
              <p className="text-[10.5px] text-slate-500">
                JPG, JPEG, PNG, or WEBP · max 5 MB · checked by AI Vision &amp; duplicate detector
              </p>
            </>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="text-[11px] text-rose-700 font-medium bg-rose-50 border border-rose-200 rounded-lg px-3 py-1.5">
          {error}
        </p>
      )}

      {/* CRITICAL Manual Verification / Emergency Reporting Alternative */}
      {severity === 'CRITICAL' && (!photoUrl || (verification && verification.status !== 'VERIFIED')) && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2 text-xs text-amber-950">
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={manualBypass}
              onChange={(e) => onManualBypassChange(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-amber-700"
            />
            <span>
              <strong className="block">Emergency / Cannot Upload Photo — Request Manual Verification</strong>
              <span className="text-[11px] text-amber-900">
                Use only when it is unsafe or impossible to capture a photo right now. Ticket will route straight to an authorised officer for urgent manual review.
              </span>
            </span>
          </label>
          {manualBypass && (
            <input
              value={manualBypassReason}
              onChange={(e) => onManualBypassReasonChange(e.target.value)}
              placeholder="Briefly explain why photo could not be attached (e.g., nighttime hazard / battery low)"
              className="w-full px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white text-xs text-slate-900"
              maxLength={250}
            />
          )}
        </div>
      )}
    </div>
  );
}
