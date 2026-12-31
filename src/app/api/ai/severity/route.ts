import { NextRequest, NextResponse } from 'next/server';
import { classifyComplaintSeverity } from '@/lib/services/smart-severity';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const location = typeof body.location === 'string' ? body.location.trim() : '';
    const category = typeof body.category === 'string' ? body.category.trim() : '';
    const language = typeof body.language === 'string' ? body.language.trim() : undefined;

    if (!text && !title && !description) {
      return NextResponse.json(
        { error: 'Please provide complaint text, title, or description for AI severity analysis.' },
        { status: 400 }
      );
    }

    const hasPhoto = Boolean(body.hasPhoto || Number(body.photoCount) > 0);
    const photoCount = Number(body.photoCount) || (hasPhoto ? 1 : 0);
    const _simulateAiFailure =
      process.env.NODE_ENV !== 'production' ? Boolean(body._simulateAiFailure) : false;

    const analysis = await classifyComplaintSeverity({
      text,
      title: title || undefined,
      description: description || undefined,
      location: location || undefined,
      category: category || undefined,
      language,
      hasPhoto,
      photoCount,
      _simulateAiFailure,
    });

    return NextResponse.json({
      success: true,
      analysis,
    });
  } catch (err: any) {
    console.error('[POST /api/ai/severity] error:', err);
    return NextResponse.json(
      { error: err?.message || 'AI severity analysis failed.' },
      { status: 500 }
    );
  }
}
