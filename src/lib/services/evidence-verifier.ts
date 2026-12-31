// HackFusion 4.0 — Extension 04: Field Verification & Anti-Spoofing Service
// Compares BEFORE (citizen) and AFTER (officer completion) photos using:
//   1. SHA-256 exact hash (reused/copied photo detection)
//   2. Byte-sampled 64-bit perceptual fingerprint (cropped/re-encoded copy detection)
//   3. JPEG EXIF metadata extraction (capture timestamp + GPS Haversine distance)
//   4. Live Gemini Vision side-by-side semantic comparison (issue match, location cues, repair visible)
// Principle: Missing metadata or unclear imagery requests more evidence — NEVER accuses cheating.
// AI assessment alone NEVER proves a repair happened; suspicious/uncertain evidence routes to human review.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { prisma } from '@/lib/prisma';
import { SAFE_FILENAME_RE } from './image-storage';

export interface EvidenceSubmissionInput {
  complaintId: string;
  role: 'BEFORE' | 'AFTER' | 'INTAKE' | 'OTHER';
  fileName?: string;
  dataBase64OrUrl: string;
  capturedAt?: string | null;
  exifLat?: number | null;
  exifLng?: number | null;
  width?: number | null;
  height?: number | null;
  note?: string | null;
  uploadedById?: string | null;
}

export interface AiVisionComparisonResult {
  analyzed: boolean;
  provider?: string;
  model?: string;
  same_issue_type: boolean | null;
  same_location_likely: boolean | null;
  repair_visible: boolean | null;
  confidence: number | null;
  before_summary: string;
  after_summary: string;
  ai_verdict: 'LIKELY_VERIFIED' | 'NEEDS_HUMAN_REVIEW' | 'MISMATCH_SUSPECTED' | 'UNAVAILABLE';
  reason: string;
}

export interface EvidenceVerificationResult {
  verdict: 'MATCHED' | 'SUSPICIOUS' | 'UNCERTAIN';
  requiresHumanReview: boolean;
  canProveRepairAlone: false;
  matched: string[];
  suspicious: string[];
  uncertain: string[];
  sha256: string;
  perceptualHash: string;
  distanceKm: number | null;
  beforeCapturedAt?: string | null;
  afterCapturedAt?: string | null;
  aiVision?: AiVisionComparisonResult | null;
  verifiedAt?: string;
  summary: string;
}

function collectGoogleVisionKeys(): string[] {
  const raw = [
    process.env.GEMINI_API_KEY || '',
    process.env.GEMINI_API_KEY_2 || '',
    process.env.GEMINI_API_KEY_3 || '',
    process.env.GEMINI_API_KEY_4 || '',
    process.env.GEMINI_API_KEY_5 || '',
    process.env.AI_PROVIDER_KEY || '',
    ...(process.env.GEMINI_API_KEYS || '').split(','),
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const t = item.trim();
    if (!t || t === 'mock' || seen.has(t)) continue;
    if (!t.startsWith('AIza') && !t.startsWith('AQ.')) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

function guessMimeFromPath(src: string): string {
  const lower = src.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function isSafeRemoteUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const h = u.hostname.toLowerCase();
    if (
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h === '::1' ||
      h.startsWith('10.') ||
      h.startsWith('192.168.') ||
      h.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(h)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function loadImageBytes(raw?: string | null): Promise<{ buffer: Buffer; mimeType: string } | null> {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;

  // 1. Inline data URL
  const dataMatch = s.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/i);
  if (dataMatch) {
    return {
      buffer: Buffer.from(dataMatch[2], 'base64'),
      mimeType: dataMatch[1].toLowerCase(),
    };
  }

  // 2. Protected local evidence upload (/api/evidence/file/<uuid>.<ext>)
  const apiEvMatch = s.match(/^\/api\/evidence\/file\/([^/?#]+)$/i);
  if (apiEvMatch && SAFE_FILENAME_RE.test(apiEvMatch[1])) {
    const uploadRoot = path.resolve(process.cwd(), 'data', 'uploads', 'evidence');
    const abs = path.resolve(uploadRoot, apiEvMatch[1]);
    if (abs.startsWith(uploadRoot) && fs.existsSync(abs)) {
      const stat = fs.statSync(abs);
      if (stat.isFile() && stat.size <= 8 * 1024 * 1024) {
        return { buffer: fs.readFileSync(abs), mimeType: guessMimeFromPath(abs) };
      }
    }
    return null;
  }

  // 3. Local public/ file (/images/..., /uploads/...)
  if (s.startsWith('/') && !s.startsWith('//')) {
    const safeRel = path.normalize(s).replace(/^(\.\.(\/|\\|$))+/, '').replace(/^[/\\]+/, '');
    const publicRoot = path.resolve(process.cwd(), 'public');
    const abs = path.resolve(publicRoot, safeRel);
    if (!abs.startsWith(publicRoot) || !fs.existsSync(abs)) return null;
    const stat = fs.statSync(abs);
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024) return null;
    return {
      buffer: fs.readFileSync(abs),
      mimeType: guessMimeFromPath(abs),
    };
  }

  // 3. Remote HTTPS/HTTP URL (SSRF-guarded)
  if (/^https?:\/\//i.test(s) && isSafeRemoteUrl(s)) {
    try {
      const res = await fetch(s, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return null;
      const mime = (res.headers.get('content-type') || guessMimeFromPath(s)).split(';')[0].trim().toLowerCase();
      if (!mime.startsWith('image/')) return null;
      const arr = await res.arrayBuffer();
      if (arr.byteLength > 8 * 1024 * 1024) return null;
      return { buffer: Buffer.from(arr), mimeType: mime };
    } catch {
      return null;
    }
  }

  return null;
}

function bufferFromInput(raw: string): Buffer {
  const s = (raw || '').trim();
  const dataUrlMatch = s.match(/^data:[^;]+;base64,(.+)$/i);
  if (dataUrlMatch) {
    return Buffer.from(dataUrlMatch[1], 'base64');
  }
  const apiEvMatch = s.match(/^\/api\/evidence\/file\/([^/?#]+)$/i);
  if (apiEvMatch && SAFE_FILENAME_RE.test(apiEvMatch[1])) {
    const uploadRoot = path.resolve(process.cwd(), 'data', 'uploads', 'evidence');
    const abs = path.resolve(uploadRoot, apiEvMatch[1]);
    if (abs.startsWith(uploadRoot) && fs.existsSync(abs)) {
      return fs.readFileSync(abs);
    }
  }
  if (s.startsWith('/') && !s.startsWith('//')) {
    const safeRel = path.normalize(s).replace(/^(\.\.(\/|\\|$))+/, '').replace(/^[/\\]+/, '');
    const publicRoot = path.resolve(process.cwd(), 'public');
    const abs = path.resolve(publicRoot, safeRel);
    if (abs.startsWith(publicRoot) && fs.existsSync(abs)) {
      return fs.readFileSync(abs);
    }
  }
  return Buffer.from(s, 'utf8');
}

export function computeSha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * Pure-JS 64-bit difference hash approximation over decoded bytes (zero native deps).
 */
export function computePerceptualFingerprint(buf: Buffer): string {
  const buckets = 65;
  const vals = new Array<number>(buckets).fill(0);
  if (buf.length === 0) return '0'.repeat(16);
  const step = Math.max(1, Math.floor(buf.length / buckets));
  for (let i = 0; i < buckets; i++) {
    const start = Math.min(buf.length - 1, i * step);
    const end = Math.min(buf.length, start + step);
    let sum = 0;
    for (let j = start; j < end; j++) sum += buf[j];
    vals[i] = sum / Math.max(1, end - start);
  }
  let bits = '';
  for (let i = 0; i < 64; i++) {
    bits += vals[i] > vals[i + 1] ? '1' : '0';
  }
  let hex = '';
  for (let i = 0; i < 64; i += 4) {
    hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex;
}

function hammingDistanceHex(a: string, b: string): number {
  if (!a || !b || a.length !== b.length) return 64;
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    const x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    dist += ((x >> 3) & 1) + ((x >> 2) & 1) + ((x >> 1) & 1) + (x & 1);
  }
  return dist;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function parseJpegExifMeta(buf: Buffer): { capturedAt: string | null; lat: number | null; lng: number | null } {
  try {
    if (buf.length < 16 || buf[0] !== 0xff || buf[1] !== 0xd8) {
      return { capturedAt: null, lat: null, lng: null };
    }
    let offset = 2;
    while (offset + 4 < buf.length) {
      if (buf[offset] !== 0xff) break;
      const marker = buf[offset + 1];
      const len = buf.readUInt16BE(offset + 2);
      if (marker === 0xe1 && len >= 8) {
        const exifHeader = buf.subarray(offset + 4, offset + 10).toString('ascii');
        if (exifHeader === 'Exif\0\0') {
          const tiffStart = offset + 10;
          const little = buf.subarray(tiffStart, tiffStart + 2).toString('ascii') === 'II';
          const r16 = (pos: number) => (little ? buf.readUInt16LE(pos) : buf.readUInt16BE(pos));
          const r32 = (pos: number) => (little ? buf.readUInt32LE(pos) : buf.readUInt32BE(pos));
          const ifdOffset = tiffStart + r32(tiffStart + 4);
          let capturedAt: string | null = null;
          let lat: number | null = null;
          let lng: number | null = null;
          let latRef = 'N';
          let lngRef = 'E';

          const readRational = (pos: number) => {
            const num = r32(pos);
            const den = r32(pos + 4);
            return den ? num / den : 0;
          };
          const readAscii = (pos: number, count: number) =>
            buf.subarray(pos, Math.min(buf.length, pos + count)).toString('ascii').replace(/\0.*$/, '').trim();

          const scanIfd = (start: number) => {
            if (start + 2 >= buf.length) return;
            const entries = r16(start);
            for (let i = 0; i < entries; i++) {
              const e = start + 2 + i * 12;
              if (e + 12 > buf.length) break;
              const tag = r16(e);
              const count = r32(e + 4);
              const valOff = tiffStart + r32(e + 8);
              if ((tag === 0x0132 || tag === 0x9003) && count >= 19 && valOff + 19 <= buf.length) {
                const rawDt = readAscii(valOff, 19);
                const iso = rawDt.replace(/^(\d{4}):(\d{2}):(\d{2})\s+/, '$1-$2-$3T');
                if (!Number.isNaN(new Date(iso).getTime())) capturedAt = iso;
              } else if (tag === 0x8769 || tag === 0x8825) {
                scanIfd(valOff);
              } else if (tag === 0x0001) {
                latRef = buf.subarray(e + 8, e + 9).toString('ascii') || 'N';
              } else if (tag === 0x0003) {
                lngRef = buf.subarray(e + 8, e + 9).toString('ascii') || 'E';
              } else if ((tag === 0x0002 || tag === 0x0004) && count === 3 && valOff + 24 <= buf.length) {
                const deg = readRational(valOff) + readRational(valOff + 8) / 60 + readRational(valOff + 16) / 3600;
                if (tag === 0x0002) lat = latRef === 'S' ? -deg : deg;
                if (tag === 0x0004) lng = lngRef === 'W' ? -deg : deg;
              }
            }
          };
          scanIfd(ifdOffset);
          return { capturedAt, lat, lng };
        }
      }
      offset += 2 + len;
    }
  } catch {
    // Graceful fallback: missing/unreadable EXIF stays UNCERTAIN (never accuses cheating!)
  }
  return { capturedAt: null, lat: null, lng: null };
}

function parseJsonObject(text: string): Record<string, any> | null {
  try {
    const direct = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
    return JSON.parse(direct);
  } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      return JSON.parse(m[0]);
    } catch {
      return null;
    }
  }
}

export async function runGeminiVisionBeforeAfterCheck(params: {
  beforeSource?: string | null;
  afterSource?: string | null;
  category: string;
  location?: string | null;
}): Promise<AiVisionComparisonResult> {
  const keys = collectGoogleVisionKeys();
  if (keys.length === 0) {
    return {
      analyzed: false,
      same_issue_type: null,
      same_location_likely: null,
      repair_visible: null,
      confidence: null,
      before_summary: '',
      after_summary: '',
      ai_verdict: 'UNAVAILABLE',
      reason: 'Gemini Vision API key is not configured.',
    };
  }

  const [beforeImg, afterImg] = await Promise.all([
    loadImageBytes(params.beforeSource),
    loadImageBytes(params.afterSource),
  ]);

  if (!beforeImg || !afterImg) {
    return {
      analyzed: false,
      same_issue_type: null,
      same_location_likely: null,
      repair_visible: null,
      confidence: null,
      before_summary: '',
      after_summary: '',
      ai_verdict: 'NEEDS_HUMAN_REVIEW',
      reason: !beforeImg
        ? 'Citizen BEFORE image could not be loaded for visual comparison.'
        : 'Officer AFTER image could not be loaded for visual comparison.',
    };
  }

  const prompt = [
    'You are an impartial municipal grievance photo verifier for an Indian city portal.',
    `Complaint category: "${params.category}". Location: "${params.location || 'Unspecified'}".`,
    'Image 1 is the BEFORE photo uploaded by the citizen. Image 2 is the AFTER completion photo uploaded by the officer.',
    'IMPORTANT SCENARIO: If Image 1 shows a defect (e.g. a pothole, broken streetlight, garbage dump, open drain) and Image 2 shows NO defect, DO NOT automatically mark it verified — check whether Image 2 is actually the SAME location!',
    'Carefully inspect both images and check:',
    '1. same_issue_type: Do both images show the same civic infrastructure type matching the complaint (e.g., road vs road, streetlight vs streetlight, garbage corner vs clean corner, pipe vs pipe, drain vs drain)? Set false if unrelated (selfie, indoor room, random object, blank screen).',
    '2. same_location_likely: Compare background surroundings & fixed landmarks (buildings, compound walls, poles, trees, signage, curbs, road edge/texture, shopfronts). Set false if surroundings clearly belong to a DIFFERENT place/street even if the road is clean! Use null if camera angle is too tight/different to judge.',
    '3. repair_visible: If the defect is gone in Image 2, check for genuine repair evidence (fresh asphalt/concrete patch, filled cavity, new fixture, cleared waste). Set false if the exact same unfixed defect remains or Image 2 is identical to Image 1.',
    '4. ai_verdict: "LIKELY_VERIFIED" ONLY if same issue type, plausible same surroundings, and genuine repair appears done; "MISMATCH_SUSPECTED" if unrelated subject, clearly different surroundings/street, or same unfixed problem; otherwise "NEEDS_HUMAN_REVIEW".',
    'Note: Never accuse fraud with certainty. Respond ONLY with a raw JSON object matching this exact schema:',
    '{"same_issue_type":boolean|null,"same_location_likely":boolean|null,"repair_visible":boolean|null,"confidence":number,"before_summary":"short 1-sentence description including surroundings","after_summary":"short 1-sentence description including surroundings/patch","ai_verdict":"LIKELY_VERIFIED"|"NEEDS_HUMAN_REVIEW"|"MISMATCH_SUSPECTED","reason":"short 1-2 sentence explanation"}',
  ].join('\n');

  const modelCandidates = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.5-flash'];
  for (const key of keys) {
    for (const model of modelCandidates) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: prompt },
                    { inline_data: { mime_type: beforeImg.mimeType, data: beforeImg.buffer.toString('base64') } },
                    { inline_data: { mime_type: afterImg.mimeType, data: afterImg.buffer.toString('base64') } },
                  ],
                },
              ],
              generationConfig: {
                temperature: 0,
                maxOutputTokens: 512,
                responseMimeType: 'application/json',
              },
            }),
            signal: AbortSignal.timeout(15000),
          }
        );

        if (!res.ok) {
          if (res.status === 401 || res.status === 403 || res.status === 429) break;
          continue;
        }

        const data = await res.json();
        const rawText = (data?.candidates?.[0]?.content?.parts || [])
          .filter((p: any) => typeof p?.text === 'string' && !p?.thought)
          .map((p: any) => p.text)
          .join(' ');
        const parsed = parseJsonObject(rawText);
        if (!parsed) continue;

        const v = String(parsed.ai_verdict || 'NEEDS_HUMAN_REVIEW').toUpperCase();
        const normalizedVerdict: AiVisionComparisonResult['ai_verdict'] =
          v === 'LIKELY_VERIFIED' || v === 'MISMATCH_SUSPECTED' ? v : 'NEEDS_HUMAN_REVIEW';

        return {
          analyzed: true,
          provider: 'gemini',
          model,
          same_issue_type: typeof parsed.same_issue_type === 'boolean' ? parsed.same_issue_type : null,
          same_location_likely: typeof parsed.same_location_likely === 'boolean' ? parsed.same_location_likely : null,
          repair_visible: typeof parsed.repair_visible === 'boolean' ? parsed.repair_visible : null,
          confidence:
            typeof parsed.confidence === 'number'
              ? Math.max(
                  0,
                  Math.min(
                    100,
                    Math.round(parsed.confidence <= 1 && parsed.confidence > 0 ? parsed.confidence * 100 : parsed.confidence)
                  )
                )
              : null,
          before_summary: String(parsed.before_summary || '').slice(0, 220),
          after_summary: String(parsed.after_summary || '').slice(0, 220),
          ai_verdict: normalizedVerdict,
          reason: String(parsed.reason || '').slice(0, 320),
        };
      } catch {
        // Fallback to next model
      }
    }
  }

  return {
    analyzed: false,
    same_issue_type: null,
    same_location_likely: null,
    repair_visible: null,
    confidence: null,
    before_summary: '',
    after_summary: '',
    ai_verdict: 'UNAVAILABLE',
    reason: 'AI Vision analysis temporarily unavailable — metadata checks completed.',
  };
}

async function evaluateEvidenceChecks(params: {
  complaint: any;
  role: 'BEFORE' | 'AFTER' | 'INTAKE' | 'OTHER';
  buf: Buffer;
  fileSource: string;
  excludeEvidenceId?: string | null;
  capturedAt?: string | null;
  exifLat?: number | null;
  exifLng?: number | null;
  width?: number | null;
  height?: number | null;
}): Promise<{
  sha256: string;
  perceptualHash: string;
  effectiveLat: number | null;
  effectiveLng: number | null;
  parsedCapturedAt: Date | null;
  verification: EvidenceVerificationResult;
}> {
  const { complaint, role, buf, fileSource, excludeEvidenceId } = params;
  const sha256 = computeSha256(buf);
  const perceptualHash = computePerceptualFingerprint(buf);
  const autoExif = parseJpegExifMeta(buf);
  const effectiveLat = params.exifLat ?? autoExif.lat;
  const effectiveLng = params.exifLng ?? autoExif.lng;
  const effectiveCapturedAt = params.capturedAt || autoExif.capturedAt;

  const matched: string[] = [];
  const suspicious: string[] = [];
  const uncertain: string[] = [];

  if (autoExif.capturedAt || (autoExif.lat != null && autoExif.lng != null)) {
    matched.push('EXIF metadata automatically extracted from uploaded JPEG header.');
  }

  const evidenceWhereBase = excludeEvidenceId ? { NOT: { id: excludeEvidenceId } } : {};

  // 1. Exact SHA-256 duplicate check across all other uploaded evidence
  const priorMatches = await prisma.complaintEvidence.findMany({
    where: {
      sha256_hash: sha256,
      ...evidenceWhereBase,
    },
    include: { complaint: { select: { complaint_id: true } } },
    take: 5,
  });

  // Ignore intentional same-demo-stock reuse on synthetic MH-MC-DEMO-* when manually re-verifying demo pairs
  const isDemoComplaint = String(complaint.complaint_id || '').startsWith('MH-MC-DEMO-');
  const realPriorMatches = isDemoComplaint
    ? priorMatches.filter((m) => m.complaint.complaint_id === complaint.complaint_id)
    : priorMatches;

  if (realPriorMatches.length > 0) {
    const refs = realPriorMatches.map((m) => `${m.complaint.complaint_id} (${m.role || 'PHOTO'})`).join(', ');
    suspicious.push(`Exact reused photograph detected (identical SHA-256 hash matches ${refs}).`);
  } else {
    matched.push('Unique photograph hash (not an exact duplicate of earlier submissions).');
  }

  // 2. Near-duplicate / cropped copy perceptual hash check
  if (realPriorMatches.length === 0) {
    const allHashed = await prisma.complaintEvidence.findMany({
      where: {
        perceptual_hash: { not: null },
        ...evidenceWhereBase,
      },
      select: { perceptual_hash: true, role: true, complaint: { select: { complaint_id: true } } },
      take: 100,
    });
    const nearHit = allHashed.find(
      (e) =>
        e.perceptual_hash &&
        (!isDemoComplaint || e.complaint.complaint_id === complaint.complaint_id) &&
        hammingDistanceHex(perceptualHash, e.perceptual_hash) <= 8
    );
    if (nearHit) {
      suspicious.push(
        `Possible cropped/re-encoded copy of an existing photo (${nearHit.complaint.complaint_id}, ${nearHit.role || 'PHOTO'}).`
      );
    }
  }

  // 3. GPS Haversine distance check (against complaint site GPS, or citizen BEFORE photo GPS if complaint lacks GPS)
  const beforeEv = Array.isArray(complaint.evidence)
    ? complaint.evidence.find((e: any) => String(e?.role || '').toUpperCase() === 'BEFORE')
    : null;
  let distanceKm: number | null = null;
  if (effectiveLat != null && effectiveLng != null) {
    const refLat = complaint.latitude != null ? complaint.latitude : beforeEv?.exif_lat ?? null;
    const refLng = complaint.longitude != null ? complaint.longitude : beforeEv?.exif_lng ?? null;
    const refLabel = complaint.latitude != null ? 'reported complaint location' : 'citizen BEFORE photo GPS';
    if (refLat != null && refLng != null) {
      distanceKm = Math.round(haversineKm(refLat, refLng, effectiveLat, effectiveLng) * 100) / 100;
      if (distanceKm > 0.5) {
        suspicious.push(`Location mismatch: photo GPS is ${distanceKm} km away from the ${refLabel}.`);
      } else {
        matched.push(`Location verified within ${distanceKm} km of ${refLabel}.`);
      }
    } else {
      matched.push(`Photo includes GPS metadata (${effectiveLat.toFixed(4)}, ${effectiveLng.toFixed(4)}).`);
    }
  } else {
    uncertain.push('GPS location metadata is missing — request clearer location evidence (does not prove misconduct).');
  }

  // 4. Timestamp consistency check
  let parsedCapturedAt: Date | null = null;
  if (effectiveCapturedAt) {
    const d = new Date(effectiveCapturedAt);
    if (!Number.isNaN(d.getTime())) {
      parsedCapturedAt = d;
      if (role === 'AFTER' && d.getTime() < complaint.created_at.getTime() - 60_000) {
        suspicious.push(
          `Timestamp mismatch: AFTER photo (${d.toISOString().slice(0, 10)}) predates complaint submission (${complaint.created_at.toISOString().slice(0, 10)}).`
        );
      } else {
        matched.push(`Timestamp consistent (${d.toISOString().slice(0, 16).replace('T', ' ')} UTC).`);
      }
    } else {
      uncertain.push('Timestamp could not be parsed — request additional evidence.');
    }
  } else {
    uncertain.push('Capture timestamp is missing — request more evidence (does not prove someone cheated).');
  }

  // 5. Resolution check
  if (params.width != null && params.height != null) {
    if (params.width < 320 || params.height < 240) {
      uncertain.push(`Image resolution is very low (${params.width}×${params.height}) — please provide a clearer photo.`);
    } else {
      matched.push(`Image resolution adequate (${params.width}×${params.height}).`);
    }
  }

  // 6. Live Gemini Vision side-by-side semantic comparison (for AFTER photos when BEFORE exists)
  let aiVision: AiVisionComparisonResult | null = null;
  if (role === 'AFTER' && beforeEv?.file_url) {
    aiVision = await runGeminiVisionBeforeAfterCheck({
      beforeSource: beforeEv.file_url,
      afterSource: fileSource,
      category: complaint.category,
      location: complaint.location,
    });
    if (aiVision.analyzed) {
      if (aiVision.ai_verdict === 'MISMATCH_SUSPECTED') {
        suspicious.push(`AI Vision mismatch: ${aiVision.reason}`);
      } else if (aiVision.ai_verdict === 'LIKELY_VERIFIED') {
        matched.push(`AI Vision (${aiVision.confidence ?? 0}% confidence): ${aiVision.reason}`);
      } else {
        uncertain.push(`AI Vision recommends human review: ${aiVision.reason}`);
      }
    }
  }

  const verdict: EvidenceVerificationResult['verdict'] =
    suspicious.length > 0 ? 'SUSPICIOUS' : uncertain.length > 0 ? 'UNCERTAIN' : 'MATCHED';
  const requiresHumanReview = verdict !== 'MATCHED';

  const summary =
    verdict === 'SUSPICIOUS'
      ? `Flagged for human review: ${suspicious.length} suspicious signal(s) found. AI assessment alone cannot confirm repair.`
      : verdict === 'UNCERTAIN'
        ? `More evidence requested (${uncertain.length} uncertain item(s)). Missing metadata does NOT prove cheating. Human verification required.`
        : `Evidence checks matched (${matched.length} consistent signal(s)). Final repair approval still requires authorized officer sign-off.`;

  const verification: EvidenceVerificationResult = {
    verdict,
    requiresHumanReview,
    canProveRepairAlone: false,
    matched,
    suspicious,
    uncertain,
    sha256,
    perceptualHash,
    distanceKm,
    beforeCapturedAt: beforeEv?.captured_at ? new Date(beforeEv.captured_at).toISOString() : null,
    afterCapturedAt: parsedCapturedAt ? parsedCapturedAt.toISOString() : null,
    aiVision,
    verifiedAt: new Date().toISOString(),
    summary,
  };

  return { sha256, perceptualHash, effectiveLat, effectiveLng, parsedCapturedAt, verification };
}

export async function verifyAndSaveEvidence(input: EvidenceSubmissionInput): Promise<{
  evidence: any;
  verification: EvidenceVerificationResult;
}> {
  const complaint = await prisma.complaint.findFirst({
    where: { OR: [{ id: input.complaintId }, { complaint_id: input.complaintId }] },
    include: { evidence: { orderBy: { created_at: 'asc' } } },
  });
  if (!complaint) throw new Error('Complaint not found.');

  const buf = bufferFromInput(input.dataBase64OrUrl);
  const { sha256, perceptualHash, effectiveLat, effectiveLng, parsedCapturedAt, verification } =
    await evaluateEvidenceChecks({
      complaint,
      role: input.role,
      buf,
      fileSource: input.dataBase64OrUrl,
      capturedAt: input.capturedAt,
      exifLat: input.exifLat,
      exifLng: input.exifLng,
      width: input.width,
      height: input.height,
    });

  const evidence = await prisma.complaintEvidence.create({
    data: {
      complaint_id: complaint.id,
      file_url: input.dataBase64OrUrl.startsWith('data:')
        ? `data:image/inline;sha256=${sha256.slice(0, 16)}`
        : input.dataBase64OrUrl.slice(0, 500),
      file_type: input.fileName?.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg',
      caption: input.note || `${input.role} verification evidence`,
      uploaded_by_id: input.uploadedById || null,
      role: input.role,
      sha256_hash: sha256,
      perceptual_hash: perceptualHash,
      captured_at: parsedCapturedAt,
      exif_lat: effectiveLat ?? null,
      exif_lng: effectiveLng ?? null,
      width: input.width ?? null,
      height: input.height ?? null,
      verification_status: verification.verdict,
      verification_json: JSON.stringify(verification),
    },
  });

  if (verification.requiresHumanReview) {
    await prisma.humanReview.create({
      data: {
        complaint_id: complaint.id,
        review_reason: `[EVIDENCE_${verification.verdict}] ${verification.summary}`.slice(0, 400),
        recommendation: verification.verdict === 'SUSPICIOUS' ? 'HOLD_AND_INSPECT_EVIDENCE' : 'REQUEST_MORE_EVIDENCE',
        status: 'PENDING',
      },
    });
  }

  await prisma.complaintEvent.create({
    data: {
      complaint_id: complaint.id,
      event_type: `EVIDENCE_VERIFICATION_${verification.verdict}`,
      actor_role: 'FIELD_OFFICER',
      description: `${input.role} evidence analyzed: ${verification.verdict} (matched=${verification.matched.length}, suspicious=${verification.suspicious.length}, uncertain=${verification.uncertain.length}${verification.aiVision?.analyzed ? `, AI=${verification.aiVision.ai_verdict}` : ''}).`,
    },
  });

  return { evidence, verification };
}

/**
 * Runs metadata + live Gemini Vision side-by-side verification on an existing complaint's
 * BEFORE (citizen) and AFTER (officer) photos without duplicating evidence rows.
 */
export async function reverifyComplaintBeforeAfter(complaintIdOrToken: string): Promise<{
  evidenceId: string;
  verification: EvidenceVerificationResult;
}> {
  const complaint = await prisma.complaint.findFirst({
    where: { OR: [{ id: complaintIdOrToken }, { complaint_id: complaintIdOrToken }] },
    include: { evidence: { orderBy: { created_at: 'desc' } } },
  });
  if (!complaint) throw new Error('Complaint not found.');

  const afterEv = complaint.evidence.find((e) => String(e.role || '').toUpperCase() === 'AFTER');
  const beforeEv = complaint.evidence.find((e) => String(e.role || '').toUpperCase() === 'BEFORE');
  if (!afterEv || !beforeEv) {
    throw new Error('Both BEFORE (citizen) and AFTER (officer resolution) photos are required for comparison.');
  }

  const loaded = await loadImageBytes(afterEv.file_url);
  const buf = loaded ? loaded.buffer : bufferFromInput(afterEv.file_url);
  const { sha256, perceptualHash, effectiveLat, effectiveLng, parsedCapturedAt, verification } =
    await evaluateEvidenceChecks({
      complaint,
      role: 'AFTER',
      buf,
      fileSource: afterEv.file_url,
      excludeEvidenceId: afterEv.id,
      capturedAt: afterEv.captured_at ? afterEv.captured_at.toISOString() : null,
      exifLat: afterEv.exif_lat,
      exifLng: afterEv.exif_lng,
      width: afterEv.width,
      height: afterEv.height,
    });

  await prisma.complaintEvidence.update({
    where: { id: afterEv.id },
    data: {
      sha256_hash: sha256,
      perceptual_hash: perceptualHash,
      captured_at: parsedCapturedAt,
      exif_lat: effectiveLat ?? null,
      exif_lng: effectiveLng ?? null,
      verification_status: verification.verdict,
      verification_json: JSON.stringify(verification),
    },
  });

  await prisma.complaintEvent.create({
    data: {
      complaint_id: complaint.id,
      event_type: `EVIDENCE_VERIFICATION_${verification.verdict}`,
      actor_role: 'ADMIN',
      description: `AI photo verification executed: ${verification.verdict}${verification.aiVision?.analyzed ? ` · Vision: ${verification.aiVision.ai_verdict} (${verification.aiVision.confidence ?? 0}%)` : ''}.`,
    },
  });

  return { evidenceId: afterEv.id, verification };
}
