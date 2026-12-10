// JanSahayak AI - AI Intake Endpoint
// Accepts text, voice transcript, language, location, photo metadata.
// Returns structured JSON extraction, missing details, policy evaluation,
// RAG historical precedents, and duplicate analysis for citizen confirmation.

import { NextRequest, NextResponse } from 'next/server';
import { CaseOrchestrator } from '@/lib/services/case-orchestrator';
import { flushAgentTraces } from '@/lib/observability/agent-tracer';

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
