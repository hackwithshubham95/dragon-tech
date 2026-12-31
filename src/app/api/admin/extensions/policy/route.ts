import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePermission, requireStaff } from '@/lib/server-auth';
import {
  activatePolicyBundle,
  getActivePolicyVersion,
  getVersionedPolicyInventory,
  loadSuppliedPolicyBundle,
  validateDynamicAnswers,
} from '@/lib/services/live-policy-engine';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireStaff(req);
  if ('response' in auth) return auth.response;

  try {
    const [activeVersion, snapshots, versionInventory, logs, fields, localRuleCount, openComplaints, historyCount] = await Promise.all([
      getActivePolicyVersion(),
      prisma.policySnapshot.findMany({ orderBy: { activated_at: 'desc' }, take: 10 }),
      getVersionedPolicyInventory(),
      prisma.policyActivationLog.findMany({ orderBy: { created_at: 'desc' }, take: 30 }),
      prisma.policyFieldDef.findMany({ orderBy: { field_id: 'asc' } }),
      prisma.policyLocalRule.count(),
      prisma.complaint.findMany({
        where: { status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON', 'DRAFT'] } },
        orderBy: { created_at: 'desc' },
        take: 15,
        include: {
          department: { select: { name: true, code: true } },
          work_orders: { select: { id: true, order_code: true, policy_version_tag: true } },
        },
      }),
      prisma.mockGrievanceHistory.count(),
    ]);

    return NextResponse.json({
      activeVersion,
      historyCountPreserved: historyCount,
      localRuleCount,
      fields,
      snapshots,
      versionInventory,
      logs: logs.map((l) => {
        let errors: Array<{ file: string; row: number; field?: string; reason: string }> = [];
        if (l.errors_json) {
          try {
            const parsed = JSON.parse(l.errors_json);
            if (Array.isArray(parsed)) errors = parsed;
          } catch {}
        }
        return { ...l, errors };
      }),
      openComplaints: openComplaints.map((c) => ({
        id: c.id,
        complaint_id: c.complaint_id,
        category: c.category,
        category_master_id: c.category_master_id,
        taluka: c.taluka,
        location: c.location,
        status: c.status,
        policy_version: c.policy_version,
        department_name: c.master_department_name || c.department?.name || c.department_id,
        master_department_id: c.master_department_id,
        submitted_at: c.created_at.toISOString(),
        sla_deadline: c.sla_deadline.toISOString(),
        effective_sla_days: c.effective_sla_days,
        missing_fields: c.missing_fields_json ? JSON.parse(c.missing_fields_json) : [],
        evidence_mode: c.evidence_mode,
        answers: c.sensitive_flag || c.identity_protection_flag ? {} : c.answers_json ? JSON.parse(c.answers_json) : {},
        work_order_count: c.work_orders.length,
        work_orders: c.work_orders,
      })),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = requirePermission(req, 'CONFIG_MANAGE');
  if ('response' in auth) return auth.response;

  try {
    const body = await req.json();
    const { action, versionLabel, invalidFile, complaintId, answers } = body;

    if (action === 'SUBMIT_ANSWERS') {
      const c = await prisma.complaint.findFirst({
        where: { OR: [{ id: complaintId }, { complaint_id: complaintId }] },
      });
      if (!c) return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });

      const existingAnswers = c.answers_json ? JSON.parse(c.answers_json) : {};
      const merged = { ...existingAnswers, ...(answers || {}) };
      const fields = await prisma.policyFieldDef.findMany();
      const fieldMap = new Map(fields.map((f) => [f.field_id, f]));
      const master = c.category_master_id
        ? await prisma.grievanceCategoryMaster.findUnique({ where: { category_id: c.category_master_id } })
        : null;
      const reqIds = (master?.required_fields || '').split('|').map((x) => x.trim()).filter(Boolean);
      const fv = validateDynamicAnswers(reqIds, fieldMap, merged);
      const missingList = [
        ...fv.missing.map((x) => x.field_id),
        ...fv.invalid.map((x) => `${x.field_id} (invalid: ${x.reason})`),
      ];

      await prisma.complaint.update({
        where: { id: c.id },
        data: {
          answers_json: JSON.stringify(merged),
          missing_fields_json: JSON.stringify(missingList),
        },
      });
      return NextResponse.json({ ok: true, validation: fv, missing_fields: missingList, answers: merged });
    }

    if (action === 'RESTORE_V1') {
      const bundle = loadSuppliedPolicyBundle('V1');
      const result = await activatePolicyBundle(bundle, auth.user.name || 'Admin');
      return NextResponse.json(result, { status: result.ok ? 200 : 422 });
    }

    if (action === 'ACTIVATE_SUPPLIED') {
      if (!['V1', 'V2', 'V3', 'V4'].includes(versionLabel)) {
        return NextResponse.json({ error: 'versionLabel must be V1, V2, V3, or V4.' }, { status: 400 });
      }
      if (invalidFile && String(invalidFile).toLowerCase().includes('policy_cases')) {
        return NextResponse.json(
          { error: 'policy_cases.csv is read-only evaluation data and cannot be imported.' },
          { status: 400 }
        );
      }
      const allowedInvalid = [
        'duplicate_id.csv',
        'unknown_department.csv',
        'unknown_field.csv',
        'unsafe_closure.csv',
      ];
      if (invalidFile && !allowedInvalid.includes(invalidFile)) {
        return NextResponse.json({ error: 'Invalid invalidFile name.' }, { status: 400 });
      }
      const bundle = loadSuppliedPolicyBundle(versionLabel, invalidFile || undefined);
      const result = await activatePolicyBundle(bundle, auth.user.name || 'Admin');
      return NextResponse.json(result, { status: result.ok ? 200 : 422 });
    }

    if (action === 'CREATE_DEMO_POTHOLE') {
      const citizen = await prisma.user.findFirst({ where: { role: 'CITIZEN' } });
      const pwd = await prisma.department.findFirst({ where: { code: 'PWD' } });
      if (!citizen || !pwd) {
        return NextResponse.json({ error: 'Missing citizen or PWD department seed.' }, { status: 400 });
      }
      const count = await prisma.complaint.count();
      const token = `MH-MC-2026-P${String(count + 1).padStart(4, '0')}`;
      const submitted = new Date();
      const deadline = new Date(submitted.getTime() + 5 * 86400_000);
      const created = await prisma.complaint.create({
        data: {
          complaint_id: token,
          citizen_id: citizen.id,
          original_text: 'Deep pothole on Station Road near Nanded Main Market causing bike accidents.',
          language: 'en',
          category: 'Roads and Infrastructure',
          subcategory: 'Potholes / damaged roads',
          description: 'Deep pothole on Station Road near Nanded Main Market',
          location: 'Station Road, Nanded',
          taluka: 'Nanded',
          category_master_id: 'C001',
          master_department_id: 'D001',
          master_department_name: 'Public Works Department',
          policy_version: await getActivePolicyVersion(),
          effective_sla_days: 5,
          urgency: 'HIGH',
          priority: 'HIGH',
          status: 'REGISTERED',
          department_id: pwd.id,
          sla_deadline: deadline,
        },
      });
      await prisma.complaintEvent.create({
        data: {
          complaint_id: created.id,
          event_type: 'DEMO_V1_POTHOLE_CREATED',
          actor_role: 'CITIZEN',
          description: `Created open C001 pothole case ${token} in Nanded (initial PWD, 5-day SLA).`,
        },
      });
      return NextResponse.json({ ok: true, complaint: created }, { status: 201 });
    }

    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
