import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readGovStore, writeGovStore } from '@/lib/gov-store';
import { mapComplaintToUiGrievance } from '@/lib/prisma-mappers';
import { PolicyService } from '@/lib/services/policy-service';
import { DuplicateService } from '@/lib/services/duplicate-service';
import { AgentToolExecutor } from '@/lib/services/agent-tool-executor';

function uiStageToPrismaStatus(stage?: string, status?: string, approvalStatus?: string): string | undefined {
  if (status === 'closed') return 'CLOSED';
  if (status === 'rejected') return 'CANCELLED_WITH_REASON';
  if (status === 'escalated') return 'ESCALATED';
  if (status === 'resolved') return 'RESOLUTION_REPORTED';
  if (approvalStatus === 'pending_sanction') return 'APPROVAL_PENDING';
  if (approvalStatus === 'sanctioned') return 'WORK_ASSIGNED';
  if (approvalStatus === 'revision_required') return 'INSPECTION_PENDING';
  switch (stage) {
    case 'registered':
      return 'REGISTERED';
    case 'triaged':
      return 'TRIAGED';
    case 'assigned':
      return 'ASSIGNED';
    case 'inspection':
      return 'INSPECTION_PENDING';
    case 'estimation':
      return 'ACTION_PLANNED';
    case 'approval':
      return 'APPROVAL_PENDING';
    case 'in_progress':
      return 'WORK_ASSIGNED';
    case 'resolved':
      return 'RESOLUTION_REPORTED';
    case 'closed':
      return 'CLOSED';
    default:
      return undefined;
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const token = searchParams.get('token');
    const citizenUserId = searchParams.get('citizen_user_id');
    const departmentId = searchParams.get('department_id');
    const wardId = searchParams.get('ward_id');
    const isPublic = searchParams.get('is_public');
    const limit = parseInt(searchParams.get('limit') || '400', 10);

    const where: any = {};
    if (id) {
      where.OR = [{ id }, { complaint_id: id }];
    }
    if (token) {
      where.complaint_id = { contains: token.toUpperCase() };
    }
    if (citizenUserId) {
      where.citizen_id = citizenUserId;
    }
    if (departmentId) {
      where.department_id = departmentId;
    }
    if (wardId) {
      where.zone_id = wardId;
    }
    if (isPublic === 'true') {
      where.sensitive_flag = false;
    }

    const complaints = await prisma.complaint.findMany({
      where,
      include: {
        department: true,
        zone: true,
        citizen: { select: { id: true, name: true, phone: true } },
        assigned_officer: { include: { user: { select: { name: true } } } },
        inspection_reports: { orderBy: { created_at: 'desc' }, take: 1 },
        approvals: { orderBy: { created_at: 'desc' }, take: 1 },
        evidence: { orderBy: { created_at: 'desc' }, take: 1 },
      },
      orderBy: { created_at: 'desc' },
      take: limit,
    });

    const store = readGovStore();
    const mapped = complaints.map((c) => mapComplaintToUiGrievance(c, store.upvotes));
    return NextResponse.json(mapped);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const b = await req.json();
    let citizenId = b.citizen_user_id;
    if (!citizenId) {
      const fallbackCitizen = await prisma.user.findFirst({ where: { role: 'CITIZEN' } });
      citizenId = fallbackCitizen?.id;
    }
    if (!citizenId) {
      return NextResponse.json({ error: 'Citizen user record missing' }, { status: 400 });
    }

    let departmentId = b.department_id;
    if (!departmentId) {
      const dept = await prisma.department.findFirst({ where: { is_active: true } });
      departmentId = dept?.id;
    }

    const slaHours = Number(b.sla_hours) || 48;
    const now = new Date();
    const due = new Date(now.getTime() + slaHours * 3600000);
    const pad = String(Math.floor(10000 + Math.random() * 89999));
    const token = `MH-MC-${now.getFullYear()}-${pad}`;

    const priorityMap: Record<string, string> = {
      low: 'LOW',
      medium: 'MEDIUM',
      high: 'HIGH',
      critical: 'CRITICAL',
    };
    const urgencyMap: Record<string, string> = {
      low: 'LOW',
      medium: 'MEDIUM',
      high: 'HIGH',
      critical: 'EMERGENCY',
    };

    const store = readGovStore();
    const rawText = `${b.title || ''} ${b.description || ''}`.trim();
    const textLower = rawText.toLowerCase();
    const keywordSensitive = store.keywords.some((k) => k.blocks_auto_close && textLower.includes(k.keyword));

    // Agent 02: Evaluate against GrievanceCategoryMaster datasheet
    const policyEval = await PolicyService.evaluateFromMaster({
      category: b.category || 'other',
      subcategory: b.landmark || '',
      description: rawText,
      location_text: b.location_text || '',
      urgency: (urgencyMap[b.priority] as any) || 'MEDIUM',
      affected_population: 'Ward residents',
      missing_details: [],
      language: b.language || 'en',
      sensitive: keywordSensitive,
      confidence: keywordSensitive ? 0.72 : 0.94,
      suggested_department_code: 'SWM',
      provider_mode: 'MOCK_FALLBACK',
      is_mock: true,
      model_used: 'grievance-post-intake',
      ai_failed: false,
    });

    const isSensitive = keywordSensitive || policyEval.sensitive_case;
    const effectiveDue = policyEval.default_sla_hours
      ? new Date(now.getTime() + policyEval.default_sla_hours * 3600000)
      : due;
    const resolvedDeptId = policyEval.department_id || departmentId;

    const created = await prisma.complaint.create({
      data: {
        complaint_id: token,
        citizen_id: citizenId,
        original_text: b.description || b.title || '',
        language: b.language || 'en',
        category: b.category || 'other',
        subcategory: b.landmark || null,
        description: b.title || b.description || '',
        location: `${b.location_text || ''}${b.landmark ? ` (${b.landmark})` : ''}`.trim() || 'Shivneri Municipal Area',
        urgency: isSensitive ? 'EMERGENCY' : urgencyMap[b.priority] || policyEval.urgency || 'MEDIUM',
        priority: isSensitive ? 'CRITICAL' : priorityMap[b.priority] || policyEval.priority || 'MEDIUM',
        status: isSensitive || policyEval.mandatory_human_review ? 'HUMAN_REVIEW_REQUIRED' : 'REGISTERED',
        department_id: resolvedDeptId,
        zone_id: b.ward_id || policyEval.zone_id || null,
        sensitive_flag: isSensitive,
        identity_protection_flag: isSensitive || policyEval.identity_protection_required,
        confidence_score: isSensitive ? 0.72 : 0.94,
        sla_deadline: effectiveDue,
        created_by: b.actor_role && b.actor_role !== 'citizen' ? b.actor_name || 'CFC Clerk' : citizenId,
      },
      include: {
        department: true,
        zone: true,
        citizen: { select: { id: true, name: true, phone: true } },
        assigned_officer: { include: { user: { select: { name: true } } } },
        inspection_reports: true,
        approvals: true,
        evidence: true,
      },
    });

    if (b.photo_url) {
      await prisma.complaintEvidence.create({
        data: {
          complaint_id: created.id,
          file_type: 'IMAGE',
          file_url: b.photo_url,
          caption: 'Citizen intake evidence',
          uploaded_by_id: citizenId,
        },
      });
    }

    await prisma.complaintEvent.create({
      data: {
        complaint_id: created.id,
        event_type: 'REGISTERED',
        actor_role: (b.actor_role || 'CITIZEN').toUpperCase(),
        description: `Grievance registered via ${b.channel || 'web'}. Token ${token} issued by ${b.actor_name || b.citizen_name || 'Citizen'}.`,
      },
    });

    await prisma.complaintStatusHistory.create({
      data: {
        complaint_id: created.id,
        from_status: 'DRAFT',
        to_status: created.status,
        changed_by_id: citizenId,
        remarks: `Registered via ${b.channel || 'web'}`,
      },
    });

    // Agent 04: Duplicate check & Zero-Silent-Drops RootIncident linking
    try {
      const dupCheck = await DuplicateService.detectDuplicates({
        department_id: created.department_id,
        category: created.category,
        location: created.location,
        description: created.description,
        currentComplaintId: created.id,
      });
      if (dupCheck.recommendation === 'GROUP_UNDER_ROOT_INCIDENT' && dupCheck.matched_complaints.length > 0) {
        await DuplicateService.linkToRootIncident({
          complaintId: created.id,
          departmentId: created.department_id,
          zoneId: created.zone_id,
          category: created.category,
          location: created.location,
          matchedComplaintIds: dupCheck.matched_complaints.map((m) => m.id),
          actorId: citizenId,
        });
      }
    } catch (dupErr) {
      console.warn('Non-blocking duplicate clustering notice:', dupErr);
    }

    // Agent 06: Dispatch mock webhook & real-time status notification
    try {
      await AgentToolExecutor.toolDispatchWebhook({
        complaintId: created.id,
        eventType: 'GRIEVANCE_REGISTERED',
        webhookTarget: 'mock',
      });
      await AgentToolExecutor.toolSendMultichannelNotification({
        complaintId: created.id,
        channels: ['WHATSAPP', 'EMAIL'],
      });
    } catch (toolErr) {
      console.warn('Non-blocking AgentToolExecutor notice:', toolErr);
    }

    const refreshed = await prisma.complaint.findUnique({
      where: { id: created.id },
      include: {
        department: true,
        zone: true,
        citizen: { select: { id: true, name: true, phone: true } },
        assigned_officer: { include: { user: { select: { name: true } } } },
        inspection_reports: true,
        approvals: true,
        evidence: true,
      },
    });

    return NextResponse.json(mapComplaintToUiGrievance(refreshed, store.upvotes), { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const b = await req.json();
    if (!b.id) return NextResponse.json({ error: 'id required' }, { status: 400 });

    const existing = await prisma.complaint.findFirst({
      where: { OR: [{ id: String(b.id) }, { complaint_id: String(b.id) }] },
    });
    if (!existing) return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });

    const data: any = {};
    if (b.department_id) data.department_id = String(b.department_id);
    if (b.ward_id) data.zone_id = String(b.ward_id);
    if (b.due_at) data.sla_deadline = new Date(b.due_at);
    if (b.priority) {
      const pMap: Record<string, string> = { low: 'LOW', medium: 'MEDIUM', high: 'HIGH', critical: 'CRITICAL' };
      const uMap: Record<string, string> = { low: 'LOW', medium: 'MEDIUM', high: 'HIGH', critical: 'EMERGENCY' };
      data.priority = pMap[b.priority] || existing.priority;
      data.urgency = uMap[b.priority] || existing.urgency;
    }

    if (b.assigned_to) {
      const officerUser = await prisma.user.findFirst({
        where: { name: { contains: String(b.assigned_to) } },
        include: { officer: true },
      });
      if (officerUser?.officer) {
        data.assigned_officer_id = officerUser.officer.id;
      }
    }

    const nextStatus = uiStageToPrismaStatus(b.stage, b.status, b.approval_status);
    if (nextStatus) data.status = nextStatus;

    if (b.upvotes !== undefined) {
      const store = readGovStore();
      store.upvotes[existing.id] = Number(b.upvotes);
      writeGovStore(store);
    }

    const updated = await prisma.complaint.update({
      where: { id: existing.id },
      data,
      include: {
        department: true,
        zone: true,
        citizen: { select: { id: true, name: true, phone: true } },
        assigned_officer: { include: { user: { select: { name: true } } } },
        inspection_reports: { orderBy: { created_at: 'desc' }, take: 1 },
        approvals: { orderBy: { created_at: 'desc' }, take: 1 },
        evidence: { orderBy: { created_at: 'desc' }, take: 1 },
      },
    });

    if (b.event) {
      await prisma.complaintEvent.create({
        data: {
          complaint_id: existing.id,
          event_type: String(b.event.action || 'UPDATED').toUpperCase(),
          actor_role: String(b.event.actor_role || 'ADMIN').toUpperCase(),
          description: b.event.remarks || 'Case updated',
          payload_json: JSON.stringify({ actor_name: b.event.actor_name, remarks_mr: b.event.remarks_mr }),
        },
      });
    }

    if (nextStatus && nextStatus !== existing.status) {
      await prisma.complaintStatusHistory.create({
        data: {
          complaint_id: existing.id,
          from_status: existing.status,
          to_status: nextStatus,
          remarks: b.event?.remarks || `Status updated to ${nextStatus}`,
        },
      });
    }

    return NextResponse.json(mapComplaintToUiGrievance(updated));
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
