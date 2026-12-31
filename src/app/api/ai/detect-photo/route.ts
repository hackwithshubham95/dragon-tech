import { NextRequest, NextResponse } from 'next/server';
import { isReadOnlyStaffRole, requireAuth } from '@/lib/server-auth';
import { storeEvidenceImage } from '@/lib/services/image-storage';
import { getConfiguredGeminiKeys } from '@/lib/services/ai-intake';

export const dynamic = 'force-dynamic';

const STRICT_PHOTO_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png']);
const GEMINI_VISION_MODELS = ['gemini-flash-latest', 'gemini-3-flash-preview'];

export type DetectedCategoryKey = 'road' | 'garbage' | 'water' | 'streetlight' | 'drainage' | 'other';

interface PhotoDetectionResult {
  category: DetectedCategoryKey;
  categoryLabel: string;
  title: string;
  description: string;
  priority: 'low' | 'medium' | 'high' | 'critical';
  departmentCode: 'PWD' | 'SWM' | 'WTR' | 'ELE' | 'SAN' | 'GENERAL';
  confidence: number;
  detectedSubject: string;
  provider: string;
  modelUsed: string;
  aiFailed: boolean;
}

const CATEGORY_DEFAULTS: Record<
  DetectedCategoryKey,
  {
    label: string;
    departmentCode: 'PWD' | 'SWM' | 'WTR' | 'ELE' | 'SAN' | 'GENERAL';
    priority: 'low' | 'medium' | 'high' | 'critical';
    title: string;
    description: string;
  }
> = {
  road: {
    label: 'Pothole / Road Damage',
    departmentCode: 'PWD',
    priority: 'high',
    title: 'Road pothole / damaged road surface',
    description: 'Damaged road surface / pothole visible in uploaded photo requiring repair by PWD.',
  },
  garbage: {
    label: 'Garbage / Waste',
    departmentCode: 'SWM',
    priority: 'medium',
    title: 'Garbage accumulation / waste dumping',
    description: 'Uncollected garbage or waste dumping visible at the reported location requiring cleaning.',
  },
  water: {
    label: 'Water Leak / Supply',
    departmentCode: 'WTR',
    priority: 'high',
    title: 'Water pipeline leakage / water issue',
    description: 'Water leakage or supply issue visible in uploaded photo requiring urgent inspection by Water Supply.',
  },
  streetlight: {
    label: 'Streetlight Issue',
    departmentCode: 'ELE',
    priority: 'medium',
    title: 'Non-working or damaged streetlight',
    description: 'Faulty or damaged streetlight pole/fixture reported requiring Electrical department repair.',
  },
  drainage: {
    label: 'Drainage / Sewage',
    departmentCode: 'SAN',
    priority: 'high',
    title: 'Drainage overflow / blocked gutter',
    description: 'Drainage blockage or sewage overflow visible requiring Sanitation department clearing.',
  },
  other: {
    label: 'Civic Issue',
    departmentCode: 'GENERAL',
    priority: 'medium',
    title: 'Civic issue reported with photo evidence',
    description: 'Civic issue captured in photo — please verify category and add a short description.',
  },
};

function normalizeCategory(raw: unknown): DetectedCategoryKey {
  const v = String(raw || '').trim().toLowerCase();
  if (/pothole|road|footpath|asphalt|crater|pit|bridge|खड्डा|रस्ता|सड़क/.test(v)) return 'road';
  if (/garbage|waste|trash|dump|litter|rubbish|debris|कचरा|कचड़ा/.test(v)) return 'garbage';
  if (/water|pipe|leak|tap|supply|flood|पाणी|पानी|नळ/.test(v)) return 'water';
  if (/street\s*light|lamp|pole|light|bulb|wire|electric|पथदिवे|वीज|बिजली/.test(v)) return 'streetlight';
  if (/drain|sewage|gutter|manhole|sewer|overflow|गटार|नाली|मॅनहोल/.test(v)) return 'drainage';
  return 'other';
}

function normalizePriority(raw: unknown, fallback: 'low' | 'medium' | 'high' | 'critical'): 'low' | 'medium' | 'high' | 'critical' {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'critical' || v === 'emergency') return 'critical';
  if (v === 'high' || v === 'urgent') return 'high';
  if (v === 'medium' || v === 'moderate') return 'medium';
  if (v === 'low' || v === 'minor') return 'low';
  return fallback;
}

function parseJsonSafe(rawText: string): any {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

function fallbackDetectFromFilename(fileName: string): PhotoDetectionResult {
  const cat = normalizeCategory(fileName);
  const def = CATEGORY_DEFAULTS[cat];
  return {
    category: cat,
    categoryLabel: def.label,
    title: def.title,
    description: def.description,
    priority: def.priority,
    departmentCode: def.departmentCode,
    confidence: cat === 'other' ? 0.35 : 0.62,
    detectedSubject: cat === 'other' ? 'Uploaded civic photo' : `${def.label} (filename hint)`,
    provider: 'fallback',
    modelUsed: 'filename-heuristic',
    aiFailed: true,
  };
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;
    if (isReadOnlyStaffRole(auth.user.role)) {
      return NextResponse.json(
        { error: `Forbidden: Role '${auth.user.role}' is read-only and cannot upload photos.` },
        { status: 403 }
      );
    }

    const body = await req.json();
    const fileBase64 = String(body.fileBase64 || '').trim();
    const fileName = String(body.fileName || 'photo.jpg').trim();
    const contentType = String(body.contentType || 'image/jpeg').trim().toLowerCase();
    const language = String(body.language || 'en').trim().toLowerCase();

    if (!fileBase64) {
      return NextResponse.json({ error: 'Missing image payload.' }, { status: 400 });
    }
    if (!STRICT_PHOTO_MIMES.has(contentType) && !/\.(jpe?g|png)$/i.test(fileName)) {
      return NextResponse.json(
        { error: 'Only JPG and PNG images are allowed.' },
        { status: 400 }
      );
    }

    // Store real validated image (enforces magic bytes & 5 MB max limit)
    const normalizedMime = contentType === 'image/jpg' ? 'image/jpeg' : contentType;
    const stored = await storeEvidenceImage(fileBase64, STRICT_PHOTO_MIMES.has(normalizedMime) ? normalizedMime : undefined);

    // Strip data URL prefix if present for inline_data
    const dataUrlMatch = fileBase64.match(/^data:[^;]+;base64,(.+)$/i);
    const cleanBase64 = dataUrlMatch ? dataUrlMatch[1].trim() : fileBase64;

    const langInstruction =
      language === 'mr'
        ? 'Write title and description in simple Marathi.'
        : language === 'hi'
          ? 'Write title and description in simple Hindi.'
          : 'Write title and description in clear English.';

    const prompt = `You are JanSahayak AI municipal grievance photo triage assistant.
Look at this uploaded photo and classify the civic problem into EXACTLY ONE category:
- "road" (pothole, broken/cracked road, damaged footpath)
- "garbage" (garbage pile, overflowing dustbin, littering, waste dumping)
- "water" (water leakage, burst pipe, flooded drinking water line, waterlogging)
- "streetlight" (broken/fallen/unlit streetlight, hanging pole/wire)
- "drainage" (open manhole, blocked drain, sewage overflow, gutter)
- "other" (if none of the above clearly apply)

${langInstruction}

Return ONLY strict JSON:
{
  "category": "road" | "garbage" | "water" | "streetlight" | "drainage" | "other",
  "title": "short 4-9 word complaint title",
  "description": "1-2 concise sentences describing what is visible and its impact",
  "priority": "low" | "medium" | "high" | "critical",
  "confidence": 0.0 to 1.0,
  "detectedSubject": "3-8 word summary of what is shown"
}`;

    let detection: PhotoDetectionResult | null = null;
    const { validKeys } = getConfiguredGeminiKeys();

    for (const key of validKeys) {
      for (const model of GEMINI_VISION_MODELS) {
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 12000);
        try {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${key}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: controller.signal,
              body: JSON.stringify({
                contents: [
                  {
                    role: 'user',
                    parts: [
                      { text: prompt },
                      {
                        inline_data: {
                          mime_type: stored.contentType,
                          data: cleanBase64,
                        },
                      },
                    ],
                  },
                ],
                generationConfig: {
                  responseMimeType: 'application/json',
                  temperature: 0.1,
                },
              }),
            }
          );
          clearTimeout(tid);
          if (!res.ok) {
            if (res.status === 429 || res.status === 401 || res.status === 403) break;
            continue;
          }
          const data = await res.json();
          const textOut = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (!textOut) continue;
          const parsed = parseJsonSafe(textOut);
          const cat = normalizeCategory(parsed.category);
          const def = CATEGORY_DEFAULTS[cat];
          detection = {
            category: cat,
            categoryLabel: def.label,
            title: String(parsed.title || def.title).slice(0, 95),
            description: String(parsed.description || def.description).slice(0, 450),
            priority: normalizePriority(parsed.priority, def.priority),
            departmentCode: def.departmentCode,
            confidence: Math.max(0.2, Math.min(0.99, Number(parsed.confidence) || 0.78)),
            detectedSubject: String(parsed.detectedSubject || def.label).slice(0, 120),
            provider: 'gemini',
            modelUsed: model,
            aiFailed: false,
          };
          break;
        } catch {
          clearTimeout(tid);
        }
      }
      if (detection) break;
    }

    // Fallback: OpenRouter Vision if Gemini wasn't available
    if (!detection) {
      const openRouterKey = (process.env.OPENROUTER_API_KEY || '').trim();
      if (openRouterKey && openRouterKey !== 'mock') {
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 12000);
        try {
          const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${openRouterKey}`,
              'HTTP-Referer': process.env.APP_BASE_URL || 'http://localhost:3000',
              'X-Title': 'JanSahayak AI',
            },
            signal: controller.signal,
            body: JSON.stringify({
              model: (process.env.OPENROUTER_MODEL || 'openrouter/auto').trim() || 'openrouter/auto',
              temperature: 0.1,
              response_format: { type: 'json_object' },
              messages: [
                {
                  role: 'user',
                  content: [
                    { type: 'text', text: prompt },
                    {
                      type: 'image_url',
                      image_url: { url: `data:${stored.contentType};base64,${cleanBase64}` },
                    },
                  ],
                },
              ],
            }),
          });
          clearTimeout(tid);
          if (res.ok) {
            const data = await res.json();
            const content = data?.choices?.[0]?.message?.content;
            if (content) {
              const parsed = parseJsonSafe(content);
              const cat = normalizeCategory(parsed.category);
              const def = CATEGORY_DEFAULTS[cat];
              detection = {
                category: cat,
                categoryLabel: def.label,
                title: String(parsed.title || def.title).slice(0, 95),
                description: String(parsed.description || def.description).slice(0, 450),
                priority: normalizePriority(parsed.priority, def.priority),
                departmentCode: def.departmentCode,
                confidence: Math.max(0.2, Math.min(0.99, Number(parsed.confidence) || 0.75)),
                detectedSubject: String(parsed.detectedSubject || def.label).slice(0, 120),
                provider: 'openrouter',
                modelUsed: data?.model || 'openrouter/auto',
                aiFailed: false,
              };
            }
          }
        } catch {
          clearTimeout(tid);
        }
      }
    }

    if (!detection) {
      detection = fallbackDetectFromFilename(fileName);
    }

    return NextResponse.json({
      success: true,
      fileUrl: stored.url,
      contentType: stored.contentType,
      sizeBytes: stored.sizeBytes,
      sha256: stored.sha256,
      detection,
    });
  } catch (err: any) {
    const msg = err?.message || 'Photo upload/detection failed.';
    const isValidation = /only jpg|5 mb|corrupted|invalid image|missing image|empty/i.test(msg);
    return NextResponse.json({ error: msg }, { status: isValidation ? 400 : 500 });
  }
}
