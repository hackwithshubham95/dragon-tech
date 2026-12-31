import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isReadOnlyStaffRole } from '@/lib/server-auth';
import { EmailService } from '@/lib/services/email-service';
import { WorkProgressService, type StageStatus } from '@/lib/services/work-progress-service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    const result = await WorkProgressService.getWorkProgress(params.id, auth.user);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ success: true, ...result.data });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to load work progress' },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    const body = await req.json().catch(() => ({}));

    // Optional manual trigger for complaints already sitting at the final Feedback awaited stage
    if (body?.action === 'SEND_FEEDBACK_EMAIL') {
      if (auth.user.role === 'CITIZEN' || isReadOnlyStaffRole(auth.user.role)) {
        return NextResponse.json({ error: 'Forbidden: Staff write access required.' }, { status: 403 });
      }
      const prog = await WorkProgressService.getWorkProgress(params.id, auth.user);
      if (!prog.ok) {
        return NextResponse.json({ error: prog.error }, { status: prog.status });
      }
      const emailRes = await EmailService.notifyCitizenFeedbackRequest(
        prog.data.complaint.id,
        prog.data.summary.active_cycle_number || 1
      );
      return NextResponse.json({
        success: emailRes.success,
        status: emailRes.status,
        deduplicated: Boolean(emailRes.deduplicated),
        error: emailRes.error,
      });
    }

    const stageNumber = Number(body.stageNumber);
    const newStatus = String(body.newStatus || '').toUpperCase() as StageStatus;

    const VALID_STATUSES: StageStatus[] = [
      'PENDING',
      'IN_PROGRESS',
      'COMPLETED',
      'NOT_REQUIRED',
      'RETURNED',
      'REJECTED',
      'BLOCKED',
    ];
    if (!Number.isInteger(stageNumber) || !VALID_STATUSES.includes(newStatus)) {
      return NextResponse.json(
        { error: 'Valid stageNumber (3-8) and newStatus are required.' },
        { status: 400 }
      );
    }

    const result = await WorkProgressService.updateStage({
      idOrToken: params.id,
      stageNumber,
      newStatus,
      expectedVersion:
        body.expectedVersion !== undefined ? Number(body.expectedVersion) : undefined,
      remark: typeof body.remark === 'string' ? body.remark : undefined,
      reason: typeof body.reason === 'string' ? body.reason : undefined,
      approvalAmount:
        body.approvalAmount !== undefined && body.approvalAmount !== null
          ? Number(body.approvalAmount)
          : undefined,
      approvalReference:
        typeof body.approvalReference === 'string' ? body.approvalReference : undefined,
      isInternal: Boolean(body.isInternal),
      actor: auth.user,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    const refreshed = await WorkProgressService.getWorkProgress(params.id, auth.user);
    return NextResponse.json({
      success: true,
      stage: result.stage,
      feedbackEmailTriggered: Boolean(result.feedbackEmailTriggered),
      ...(refreshed.ok ? refreshed.data : {}),
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to update work progress' },
      { status: 500 }
    );
  }
}
