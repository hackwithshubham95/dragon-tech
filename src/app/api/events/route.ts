import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { mapPrismaStatusToStage } from '@/lib/prisma-mappers';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const grievanceId = searchParams.get('grievance_id');
    if (!grievanceId) return NextResponse.json([]);

    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id: grievanceId }, { complaint_id: grievanceId }] },
    });
    if (!complaint) return NextResponse.json([]);

    const events = await prisma.complaintEvent.findMany({
      where: { complaint_id: complaint.id },
      orderBy: { created_at: 'asc' },
    });

    const mapped = events.map((e) => {
      let extra: any = {};
      try {
        extra = e.payload_json ? JSON.parse(e.payload_json) : {};
      } catch {
        extra = {};
      }
      return {
        id: e.id,
        grievance_id: e.complaint_id,
        stage: mapPrismaStatusToStage(complaint.status),
        action: e.event_type.toLowerCase(),
        actor_name: extra.actor_name || e.actor_role || 'Municipal System',
        actor_role: (e.actor_role || 'system').toLowerCase(),
        remarks: e.description,
        remarks_mr: extra.remarks_mr || '',
        attachment_url: extra.attachment_url || null,
        created_at: e.created_at.toISOString(),
      };
    });

    return NextResponse.json(mapped);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const b = await req.json();
    const complaint = await prisma.complaint.findFirst({
      where: { OR: [{ id: String(b.grievance_id) }, { complaint_id: String(b.grievance_id) }] },
    });
    if (!complaint) return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });

    const created = await prisma.complaintEvent.create({
      data: {
        complaint_id: complaint.id,
        event_type: String(b.action || 'NOTE').toUpperCase(),
        actor_role: String(b.actor_role || 'ADMIN').toUpperCase(),
        description: b.remarks || '',
        payload_json: JSON.stringify({
          actor_name: b.actor_name || 'Official',
          remarks_mr: b.remarks_mr || '',
          attachment_url: b.attachment_url || null,
        }),
      },
    });

    return NextResponse.json({
      id: created.id,
      grievance_id: created.complaint_id,
      stage: b.stage || mapPrismaStatusToStage(complaint.status),
      action: b.action || 'note',
      actor_name: b.actor_name || 'Official',
      actor_role: b.actor_role || 'admin',
      remarks: created.description,
      remarks_mr: b.remarks_mr || '',
      attachment_url: b.attachment_url || null,
      created_at: created.created_at.toISOString(),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
