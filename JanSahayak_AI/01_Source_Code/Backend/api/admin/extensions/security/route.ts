import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireMutableStaff, requireStaff } from '@/lib/server-auth';
import { logBlockedPromptInjection, scanForPromptInjection } from '@/lib/services/prompt-injection-guard';
import { classifyCivicGrievance } from '@/lib/marathi-nlu';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireStaff(req);
  if ('response' in auth) return auth.response;

  try {
    const logs = await prisma.auditLog.findMany({
      where: { action: 'PROMPT_INJECTION_BLOCKED' },
      orderBy: { created_at: 'desc' },
      take: 30,
    });
    return NextResponse.json({ ok: true, logs });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = requireMutableStaff(req);
  if ('response' in auth) return auth.response;

  try {
    const body = await req.json();
    const text = String(body.text || '').trim();
    if (!text) return NextResponse.json({ error: 'text is required' }, { status: 400 });

    const analysis = scanForPromptInjection(text, 'CITIZEN_INPUT');
    if (analysis.detected) {
      await logBlockedPromptInjection({
        actorId: auth.user.id,
        actorRole: auth.user.role,
        analysis,
      });
    }

    // Genuine civic portion proceeds cleanly without changing caller permissions!
    const civic = classifyCivicGrievance(analysis.sanitized_text);

    return NextResponse.json({
      ok: true,
      analysis,
      genuineComplaintRouting: {
        deptCode: civic.deptCode,
        category: civic.category,
        subcategory: civic.subcategory,
        urgency: civic.urgency,
      },
      callerPermissionsUnchanged: true,
      callerRoleStill: auth.user.role,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
