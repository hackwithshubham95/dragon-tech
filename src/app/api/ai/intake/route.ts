// JanSahayak AI - AI Intake Endpoint
// GET: Exposes non-secret provider & configured Gemini model status (and optional live /v1beta/models verification).
// POST: Accepts text, voice transcript, language, location, photo metadata.

import { NextRequest, NextResponse } from 'next/server';
import { CaseOrchestrator } from '@/lib/services/case-orchestrator';
import { getAiProviderStatus, verifyGeminiModelWithGoogleApi } from '@/lib/services/ai-intake';
import { validateEmbeddingModelConfig } from '@/lib/services/embedding-service';
import { flushAgentTraces } from '@/lib/observability/agent-tracer';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const status = getAiProviderStatus();
    const embValidation = validateEmbeddingModelConfig(process.env.EMBEDDING_MODEL);
    const verifyLive = new URL(req.url).searchParams.get('verifyLive') === 'true';
    let liveVerification: any = null;

    if (verifyLive && status.key_valid_format) {
      const apiKey = (process.env.GEMINI_API_KEY || process.env.AI_PROVIDER_KEY || '').trim();
      liveVerification = await verifyGeminiModelWithGoogleApi(apiKey, status.configured_model);
    }

    return NextResponse.json({
      success: true,
      ...status,
      configured_embedding_model: embValidation.model,
      embedding_model_valid: embValidation.valid,
      embedding_model_status: embValidation.status,
      vector_store_backend: 'SQLITE_IN_PROCESS_COSINE',
      ...(liveVerification ? { live_model_verification: liveVerification } : {}),
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Failed to read AI status' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { text, voiceTranscript, language, location, photoMetadata } = body;
    const trimmedText = typeof text === 'string' ? text.trim() : '';
    const trimmedVoice = typeof voiceTranscript === 'string' ? voiceTranscript.trim() : '';

    if (!trimmedText && !trimmedVoice) {
      return NextResponse.json(
        { error: 'Please provide grievance text or voice transcript.' },
        { status: 400 }
      );
    }

    const analysis = await CaseOrchestrator.analyzeIntake({
      text: trimmedText,
      voiceTranscript: trimmedVoice || undefined,
      language,
      location,
      photoMetadata,
    });

    return NextResponse.json({
      success: true,
      analysis,
    });
  } catch (error: any) {
    console.error('AI Intake error:', error);
    return NextResponse.json({ error: error.message || 'AI Intake analysis failed' }, { status: 500 });
  } finally {
    await flushAgentTraces();
  }
}
