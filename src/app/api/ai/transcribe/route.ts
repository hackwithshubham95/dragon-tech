import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const MAX_AUDIO_BYTES = 12 * 1024 * 1024; // 12 MB safety limit

const ALLOWED_LANGS = new Set(['auto', 'mr', 'hi', 'en']);

let cachedSttHealth: { available: boolean; reason: string; checkedAt: number } | null = null;
const STT_HEALTH_TTL_MS = 5 * 60 * 1000;

function markCloudSttUnavailable(reason: string) {
  cachedSttHealth = { available: false, reason, checkedAt: Date.now() };
}

function markCloudSttAvailable(reason: string) {
  cachedSttHealth = { available: true, reason, checkedAt: Date.now() };
}

export async function GET() {
  if (cachedSttHealth && Date.now() - cachedSttHealth.checkedAt < STT_HEALTH_TTL_MS) {
    return NextResponse.json({
      cloudAvailable: cachedSttHealth.available,
      mode: cachedSttHealth.available ? 'cloud' : 'browser',
      reason: cachedSttHealth.reason,
    });
  }

  // If Groq key exists (GROQ_API_KEY or GROK_API_KEY), trust it directly without burning quota
  if (getGroqKey()) {
    markCloudSttAvailable('groq_configured');
    return NextResponse.json({ cloudAvailable: true, mode: 'cloud', reason: 'groq_configured' });
  }

  const googleKeys = collectGoogleKeys();
  for (const key of googleKeys) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite?key=${encodeURIComponent(key)}`,
        { method: 'GET', signal: AbortSignal.timeout(4000) }
      );
      if (res.ok) {
        markCloudSttAvailable('gemini_ok');
        return NextResponse.json({ cloudAvailable: true, mode: 'cloud', reason: 'gemini_ok' });
      }
    } catch {
      // try next key
    }
  }

  markCloudSttUnavailable('no_working_cloud_stt_key');
  return NextResponse.json({
    cloudAvailable: false,
    mode: 'browser',
    reason: 'no_working_cloud_stt_key',
  });
}

function collectGoogleKeys(): string[] {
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
    const trimmed = item.trim();
    if (!trimmed || trimmed === 'mock' || seen.has(trimmed)) continue;
    // Support both classic AIza... keys and newer Google AQ.... keys
    if (!trimmed.startsWith('AIza') && !trimmed.startsWith('AQ.')) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function getGroqKey(): string {
  const candidates = [
    process.env.GROQ_API_KEY || '',
    process.env.GROK_API_KEY || '',
  ];
  for (const raw of candidates) {
    const k = raw.trim();
    if (k && k.startsWith('gsk_')) return k;
  }
  return '';
}

function buildTranscriptionPrompt(language: string): string {
  const langHint =
    language === 'mr'
      ? 'Language hint: Marathi (write Marathi words accurately in Devanagari script; keep spoken English words in English).'
      : language === 'hi'
        ? 'Language hint: Hindi (write Hindi words accurately in Devanagari script; keep spoken English words in English).'
        : language === 'en'
          ? 'Language hint: Indian English.'
          : 'Auto-detect language (Marathi in Devanagari, Hindi in Devanagari, English, or code-mixed).';

  return [
    'Transcribe verbatim the exact human speech in this audio clip.',
    langHint,
    'Never invent, guess, or fabricate words or sentences.',
    'Output ONLY the spoken transcript with proper spacing and punctuation (no quotes, no explanations).',
    'If the audio contains silence, hum, clicks, or no clearly audible human speech, output exactly: __SILENCE__',
  ].join(' ');
}

function cleanTranscript(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || /^(__SILENCE__|\[silence\]|silence|\.+)$/i.test(cleaned)) {
    return '';
  }
  return cleaned;
}

function normalizeAudioMime(rawMime?: string | null, fileName?: string | null): string {
  const base = String(rawMime || '').split(';')[0].trim().toLowerCase();
  if (
    base === 'audio/webm' ||
    base === 'audio/mp4' ||
    base === 'audio/mpeg' ||
    base === 'audio/mp3' ||
    base === 'audio/ogg' ||
    base === 'audio/wav' ||
    base === 'audio/x-wav' ||
    base === 'audio/aac' ||
    base === 'audio/flac'
  ) {
    return base === 'audio/x-wav' ? 'audio/wav' : base;
  }
  const lowerName = String(fileName || '').toLowerCase();
  if (lowerName.endsWith('.mp4') || lowerName.endsWith('.m4a')) return 'audio/mp4';
  if (lowerName.endsWith('.ogg')) return 'audio/ogg';
  if (lowerName.endsWith('.wav')) return 'audio/wav';
  if (lowerName.endsWith('.mp3')) return 'audio/mpeg';
  return 'audio/webm';
}

async function transcribeWithGemini(
  buffer: Buffer,
  mimeType: string,
  language: string
): Promise<{ transcript: string; model: string } | null> {
  const keys = collectGoogleKeys();
  if (keys.length === 0) return null;

  const configuredModel = (process.env.GEMINI_MODEL || '').trim();
  const modelCandidates = Array.from(
    new Set(
      [
        'gemini-3.5-flash-lite',
        'gemini-3.1-flash-lite',
        configuredModel,
        'gemini-3.5-flash',
        'gemini-3.6-flash',
      ].filter(Boolean)
    )
  );
  const prompt = buildTranscriptionPrompt(language);
  const base64Audio = buffer.toString('base64');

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
                    { inline_data: { mime_type: mimeType, data: base64Audio } },
                  ],
                },
              ],
              generationConfig: {
                temperature: 0,
                maxOutputTokens: 512,
              },
            }),
            signal: AbortSignal.timeout(10000),
          }
        );

        if (!res.ok) {
          // On 401/403/429 try next key; on 404/503 try next model
          if (res.status === 401 || res.status === 403 || res.status === 429) break;
          continue;
        }

        const data = await res.json();
        const text = (data?.candidates?.[0]?.content?.parts || [])
          .filter((p: any) => typeof p?.text === 'string' && !p?.thought)
          .map((p: any) => p.text)
          .join(' ');
        const cleaned = cleanTranscript(text);
        return { transcript: cleaned, model };
      } catch {
        // Try next candidate cleanly
      }
    }
  }
  return null;
}

async function transcribeWithMistral(
  buffer: Buffer,
  mimeType: string,
  fileName: string,
  language: string
): Promise<{ transcript: string; model: string } | null> {
  const apiKey = (process.env.MISTRAL_API_KEY || '').trim();
  if (!apiKey) return null;

  for (const model of ['voxtral-mini-latest', 'voxtral-mini-transcribe-3']) {
    try {
      const form = new FormData();
      const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
      form.append('file', blob, fileName || 'voice.webm');
      form.append('model', model);
      if (language !== 'auto') {
        form.append('language', language);
      }

      const res = await fetch('https://api.mistral.ai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(18000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      if (typeof data?.text === 'string') {
        return { transcript: cleanTranscript(data.text), model };
      }
    } catch {
      // Try next fallback
    }
  }
  return null;
}

async function transcribeWithGroq(
  buffer: Buffer,
  mimeType: string,
  fileName: string,
  language: string
): Promise<{ transcript: string; model: string } | null> {
  const apiKey = getGroqKey();
  if (!apiKey) return null;

  for (const model of ['whisper-large-v3-turbo', 'whisper-large-v3']) {
    try {
      const form = new FormData();
      const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
      form.append('file', blob, fileName || 'voice.webm');
      form.append('model', model);
      form.append('temperature', '0');
      if (language !== 'auto') {
        form.append('language', language);
      }
      const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(18000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      if (typeof data?.text === 'string') {
        return { transcript: cleanTranscript(data.text), model };
      }
    } catch {
      // Try next Whisper model
    }
  }
  return null;
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json({ error: 'Invalid audio upload payload.' }, { status: 400 });
    }

    const audioEntry = formData.get('audio');
    if (!audioEntry || typeof audioEntry === 'string') {
      return NextResponse.json({ error: 'Audio recording file is required.' }, { status: 400 });
    }

    const rawLang = String(formData.get('language') || 'auto').trim().toLowerCase();
    const language = ALLOWED_LANGS.has(rawLang) ? rawLang : 'auto';

    const fileSize = audioEntry.size || 0;
    if (fileSize < 250) {
      return NextResponse.json(
        { ok: false, error: 'Recording was too short. Please speak for at least 1 second.' },
        { status: 400 }
      );
    }
    if (fileSize > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { ok: false, error: 'Audio recording exceeds 12 MB limit.' },
        { status: 413 }
      );
    }

    const buffer = Buffer.from(await audioEntry.arrayBuffer());
    const fileName = (audioEntry as File).name || 'voice.webm';
    const mimeType = normalizeAudioMime(audioEntry.type, fileName);

    // Reject pure PCM digital silence WAV clips immediately before calling any AI model
    if (mimeType === 'audio/wav' && buffer.length > 44) {
      let peak = 0;
      for (let i = 44; i + 1 < buffer.length; i += 2) {
        const sample = Math.abs(buffer.readInt16LE(i));
        if (sample > peak) peak = sample;
        if (peak > 150) break;
      }
      if (peak <= 150) {
        return NextResponse.json({
          ok: true,
          transcript: '',
          provider: 'silence-gate',
          model: 'rms-gate',
          language,
        });
      }
    }

    // 1. Primary: Groq Whisper (fastest & supports Marathi/Hindi/English via GROQ_API_KEY / GROK_API_KEY)
    const groqRes = await transcribeWithGroq(buffer, mimeType, fileName, language);
    if (groqRes) {
      markCloudSttAvailable('groq_ok');
      return NextResponse.json({
        ok: true,
        transcript: groqRes.transcript,
        provider: 'groq',
        model: groqRes.model,
        language,
      });
    }

    // 2. Fallback: Gemini Multimodal Audio (supports Marathi + Hindi + mixed Minglish)
    const geminiRes = await transcribeWithGemini(buffer, mimeType, language);
    if (geminiRes) {
      markCloudSttAvailable('gemini_ok');
      return NextResponse.json({
        ok: true,
        transcript: geminiRes.transcript,
        provider: 'gemini',
        model: geminiRes.model,
        language,
      });
    }

    // 3. Fallback: Mistral Voxtral Transcribe
    const mistralRes = await transcribeWithMistral(buffer, mimeType, fileName, language);
    if (mistralRes) {
      markCloudSttAvailable('mistral_ok');
      return NextResponse.json({
        ok: true,
        transcript: mistralRes.transcript,
        provider: 'mistral',
        model: mistralRes.model,
        language,
      });
    }

    markCloudSttUnavailable('all_cloud_providers_failed');
    return NextResponse.json(
      {
        ok: false,
        fallback: true,
        error: 'Cloud voice transcription is temporarily unavailable. Using browser voice fallback.',
      },
      { status: 503 }
    );
  } catch (err: any) {
    console.error('Voice transcribe error:', err?.message || err);
    return NextResponse.json(
      { ok: false, fallback: true, error: 'Could not transcribe audio right now.' },
      { status: 500 }
    );
  }
}
