import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { mapRawStatusToSimple, mapRawStatusToStage } from '@/lib/gov-ui-helpers';
import crypto from 'crypto';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const section = searchParams.get('section');

    const [departments, zones, officers, users, slaRules, categoryMasters] = await Promise.all([
      prisma.department.findMany({ include: { zones: true }, orderBy: { code: 'asc' } }),
      prisma.departmentZone.findMany({ include: { department: true }, orderBy: { zone_code: 'asc' } }),
      prisma.officer.findMany({ include: { user: true, department: true } }),
      prisma.user.findMany({ orderBy: { created_at: 'desc' } }),
      prisma.slaRule.findMany({ include: { department: true, category: true } }),
      prisma.grievanceCategoryMaster.findMany({ orderBy: { category_id: 'asc' } }),
    ]);

    const mappedSlaRules = categoryMasters.slice(0, 12).map((c) => ({
      id: c.category_id,
      category: c.category,
      label_en: `${c.category} — ${c.subcategory}`,
      hours: c.sla_days * 24,
      owner_role: c.sensitive ? 'Senior Officer' : 'Field JE',
      emergency: c.default_priority === 'CRITICAL' || c.sensitive,
      pause_on_holiday: !c.sensitive,
    }));

    if (section === 'charter') {
      return NextResponse.json({ slaRules: mappedSlaRules });
    }

    const [complaints, inspections, approvals, auditLogs, rootIncidents, humanReviews] = await Promise.all([
      prisma.complaint.findMany({
        include: {
          department: true,
          zone: true,
          citizen: true,
          assigned_officer: { include: { user: true } },
          root_incident: true,
          inspection_reports: { orderBy: { created_at: 'desc' }, take: 1 },
          approvals: { orderBy: { created_at: 'desc' }, take: 1 },
        },
        orderBy: { created_at: 'desc' },
        take: 300,
      }),
      prisma.inspectionReport.findMany({
        include: {
          complaint: { select: { id: true, complaint_id: true, category: true, description: true, status: true } },
          inspector: { select: { id: true, name: true } },
        },
        orderBy: { created_at: 'desc' },
        take: 100,
      }),
      prisma.approval.findMany({
        include: {
          complaint: { select: { id: true, complaint_id: true, category: true, description: true, status: true } },
          approver: { select: { id: true, name: true } },
        },
        orderBy: { created_at: 'desc' },
        take: 100,
      }),
      prisma.auditLog.findMany({
        include: { user: { select: { id: true, name: true, role: true } } },
        orderBy: { created_at: 'desc' },
        take: 150,
      }),
      prisma.rootIncident.findMany({
        include: { department: true, _count: { select: { complaints: true } } },
        orderBy: { created_at: 'desc' },
      }),
      prisma.humanReview.findMany({
        include: { complaint: true, reviewer: true },
        orderBy: { created_at: 'desc' },
        take: 50,
      }),
    ]);

    const grievances = complaints.map((c) => {
      const latestInsp = c.inspection_reports?.[0];
      const latestApp = c.approvals?.[0];
      const slaHrs = Math.max(
        6,
        Math.round((new Date(c.sla_deadline).getTime() - new Date(c.created_at).getTime()) / 3600000)
      );
      return {
        id: c.id,
        token: c.complaint_id,
        title: c.description.length > 90 ? `${c.description.slice(0, 87)}...` : c.description,
        description: c.description,
        category: c.category,
        subcategory: c.subcategory,
        status: mapRawStatusToSimple(c.status),
        rawStatus: c.status,
        stage: mapRawStatusToStage(c.status),
        priority: c.priority.toLowerCase(),
        urgency: c.urgency,
        department_id: c.department_id,
        department_code: c.department?.code || 'GEN',
        department_name: c.department?.name || 'General',
        ward_id: c.zone_id || '',
        ward_code: c.zone?.zone_code || 'WARD-01',
        ward_name: c.zone?.name || c.location,
        location_text: c.location,
        citizen_id: c.citizen_id,
        citizen_name: c.citizen?.name || 'Citizen',
        citizen_phone: c.citizen?.phone || '+91 98220 11001',
        assigned_to: c.assigned_officer?.user?.name || null,
        sensitive_flag: c.sensitive_flag,
        identity_protection_flag: c.identity_protection_flag,
        confidence_score: c.confidence_score ?? 0.88,
        sla_hours: slaHrs,
        due_at: c.sla_deadline.toISOString(),
        created_at: c.created_at.toISOString(),
        updated_at: c.updated_at.toISOString(),
        resolved_at: ['RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED', 'CLOSED'].includes(c.status) ? c.updated_at.toISOString() : null,
        closed_at: c.status === 'CLOSED' ? c.updated_at.toISOString() : null,
        estimated_cost: latestInsp?.estimated_cost || (c.status === 'APPROVAL_PENDING' ? 185000 : 0),
        root_incident_code: c.root_incident?.incident_code || null,
        escalation_level: c.status === 'ESCALATED' ? 1 : 0,
        upvotes: c.root_incident ? 4 : 1,
        channel: 'web',
        approval_status: latestApp?.status || null,
      };
    });

    const now = Date.now();
    const total = grievances.length;
    const closed = grievances.filter((g) => g.rawStatus === 'CLOSED').length;
    const resolved = grievances.filter((g) => ['RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED'].includes(g.rawStatus)).length;
    const open = grievances.filter((g) => ['REGISTERED', 'DRAFT', 'HUMAN_REVIEW_REQUIRED'].includes(g.rawStatus)).length;
    const inProgress = grievances.filter((g) => !['CLOSED', 'CANCELLED_WITH_REASON', 'RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED'].includes(g.rawStatus)).length;
    const breached = grievances.filter(
      (g) => !['CLOSED', 'RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED', 'CANCELLED_WITH_REASON'].includes(g.rawStatus) && new Date(g.due_at).getTime() < now
    ).length;
    const atRisk = grievances.filter((g) => {
      const hrs = (new Date(g.due_at).getTime() - now) / 3600000;
      return !['CLOSED', 'RESOLUTION_REPORTED', 'CANCELLED_WITH_REASON'].includes(g.rawStatus) && hrs >= 0 && hrs <= 24;
    }).length;
    const pendingSanctionList = grievances.filter((g) => g.rawStatus === 'APPROVAL_PENDING');
    const pendingSanctionAbove25kList = pendingSanctionList.filter((g) => (g.estimated_cost || 0) >= 25000);
    const activeWorks = grievances.filter((g) => ['WORK_ASSIGNED', 'VERIFICATION_PENDING', 'ACTION_PLANNED', 'APPROVAL_PENDING'].includes(g.rawStatus)).length;
    const reopenedCount = grievances.filter((g) => g.rawStatus === 'REOPENED').length;

    const byDept = departments.map((d) => {
      const rows = grievances.filter((g) => g.department_id === d.id);
      const done = rows.filter((g) => ['resolved', 'closed'].includes(g.status));
      const dBreached = rows.filter((g) => !['resolved', 'closed', 'rejected'].includes(g.status) && new Date(g.due_at).getTime() < now).length;
      const rate = rows.length ? Math.round((done.length / rows.length) * 100) : 100;
      return {
        department_id: d.id,
        code: d.code,
        name_en: d.name,
        sla_hours: 48,
        total: rows.length,
        resolved: done.length,
        breached: dBreached,
        open: rows.length - done.length,
        rate,
      };
    });

    const byWard = zones.map((z) => {
      const rows = grievances.filter((g) => g.ward_id === z.id);
      const done = rows.filter((g) => ['resolved', 'closed'].includes(g.status));
      const wBreached = rows.filter((g) => !['resolved', 'closed', 'rejected'].includes(g.status) && new Date(g.due_at).getTime() < now).length;
      return {
        ward_id: z.id,
        code: z.zone_code,
        name_en: z.name,
        total: rows.length,
        resolved: done.length,
        breached: wBreached,
        rate: rows.length ? Math.round((done.length / rows.length) * 100) : 100,
      };
    });

    const byCategory: Record<string, number> = {};
    grievances.forEach((g) => {
      byCategory[g.category] = (byCategory[g.category] || 0) + 1;
    });

    let prevHash = '0000000000000000';
    const chainedLogs = [...auditLogs].reverse().map((l) => {
      const hash = crypto
        .createHash('sha256')
        .update(`${prevHash}|${l.id}|${l.action}|${l.entity_id}`)
        .digest('hex')
        .slice(0, 16);
      const row = {
        id: l.id,
        entity: l.entity_type,
        entity_id: l.entity_id,
        action: l.action,
        actor_name: l.user?.name || 'System Agent',
        actor_role: l.user?.role || 'SYSTEM',
        details: l.new_values || l.old_values || l.action,
        ip_hint: l.ip_address || 'nagarpalika-lan',
        prev_hash: prevHash,
        hash,
        created_at: l.created_at.toISOString(),
      };
      prevHash = hash;
      return row;
    }).reverse();

    const staff = users
      .filter((u) => u.role !== 'CITIZEN')
      .map((u) => {
        const off = officers.find((o) => o.user_id === u.id);
        return {
          id: u.id,
          name: u.name,
          email: u.email,
          phone: u.phone || off?.phone || '+91 98220 00000',
          role: u.role,
          designation: off?.designation || u.role,
          department_name: off?.department?.name || 'Administration',
          department_code: off?.department?.code || 'ADM',
          badge_no: off?.badge_no || 'MC-001',
          is_available: off?.is_available ?? true,
        };
      });

    const announcements = [
      {
        id: 'ann-1',
        category: 'Water Supply',
        title_en: 'Scheduled booster valve replacement in Ward 4 Market Yard tomorrow 6:00 AM – 9:00 AM',
        title_mr: 'प्रभाग ४ मार्केट यार्ड येथे उद्या सकाळी ६ ते ९ पाणी पुरवठा बंद राहील',
        title_hi: 'वार्ड 4 मार्केट यार्ड में कल सुबह 6 से 9 बजे तक जल आपूर्ति बंद रहेगी',
        body_en: 'Water supply department engineers will replace the 300mm main sluice valve. Tanker support is on standby.',
        created_at: new Date().toISOString(),
      },
      {
        id: 'ann-2',
        category: 'Citizen Charter',
        title_en: 'JanSahayak AI Multilingual Voice & WhatsApp Grievance Desk now live across all 6 Wards',
        title_mr: 'जनसहाय्यक AI बहुभाषिक तक्रार निवारण कक्ष सर्व ६ प्रभागांत कार्यान्वित',
        title_hi: 'जनसहायक AI बहुभाषी शिकायत डेस्क सभी 6 वार्डों में सक्रिय',
        body_en: 'Citizens can lodge grievances in Marathi, Hindi, or English and receive instant tracking tokens.',
        created_at: new Date(Date.now() - 86400000).toISOString(),
      },
      {
        id: 'ann-3',
        category: 'Monsoon Drive',
        title_en: 'Pre-monsoon storm drain desilting & pothole repair drive active in Shivaji Nagar & MIDC',
        title_mr: 'शिवाजी नगर व एमआयडीसी भागात पावसाळी नालेसफाई व रस्ते दुरुस्ती मोहीम सुरू',
        title_hi: 'शिवाजी नगर और एमआईडीसी में नाला सफाई और सड़क मरम्मत अभियान शुरू',
        body_en: 'Report blocked drains or open potholes via the portal for 24-hour emergency SLA dispatch.',
        created_at: new Date(Date.now() - 172800000).toISOString(),
      },
    ];

    return NextResponse.json({
      grievances,
      analytics: {
        total,
        open,
        resolved,
        closed,
        inProgress,
        pendingSanction: pendingSanctionList.length,
        pendingSanctionAbove25k: pendingSanctionAbove25kList.length,
        pendingSanctionAbove25kValue: pendingSanctionAbove25kList.reduce((acc, x) => acc + (x.estimated_cost || 0), 0),
        breached,
        atRisk,
        slaCompliance: total ? Math.max(0, Math.round(((total - breached) / total) * 100)) : 100,
        avgResolutionHours: 28,
        satisfaction: 4.4,
        sanctionedBudget: approvals.filter((a) => a.status === 'APPROVED').length * 145000 + 425000,
        reopenedCount,
        reopenedPct: closed ? Math.round((reopenedCount / closed) * 100) : 0,
        activeWorks,
        emergency: grievances.filter((g) => g.urgency === 'EMERGENCY').length,
        deltas: { lodged: 18, closed: 12 },
        byDept,
        byWard,
        byCategory,
      },
      departments: departments.map((d) => ({ id: d.id, code: d.code, name: d.name, contact_email: d.contact_email })),
      wards: zones.map((z) => ({ id: z.id, code: z.zone_code, name: z.name, department_id: z.department_id })),
      staff,
      slaRules: mappedSlaRules,
      auditLogs: chainedLogs,
      inspections,
      approvals,
      rootIncidents,
      humanReviews,
      announcements,
    });
  } catch (error: any) {
    console.error('Error in /api/gov GET:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action } = body;

    if (action === 'CREATE_CITIZEN_ACCOUNT') {
      const { full_name, email, phone, password } = body;
      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) return NextResponse.json({ error: 'Account already exists for this email.' }, { status: 400 });

      const user = await prisma.user.create({
        data: {
          name: full_name || 'Citizen User',
          email,
          phone: phone || null,
          role: 'CITIZEN',
          password_hash: password || 'demo1234',
        },
      });
      return NextResponse.json({ success: true, user });
    }

    if (action === 'CREATE_STAFF_ACCOUNT') {
      const { full_name, email, phone, post, department_code, password, actorName } = body;
      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) return NextResponse.json({ error: 'Staff email already exists.' }, { status: 400 });

      const dept = await prisma.department.findFirst({ where: { code: department_code || 'SWM' } });
      const user = await prisma.user.create({
        data: {
          name: full_name,
          email,
          phone: phone || '+91 98220 99000',
          role: post === 'AUDITOR' ? 'SENIOR_OFFICER' : post,
          password_hash: password || 'demo1234',
          department_id: dept?.id || null,
        },
      });

      if (dept) {
        await prisma.officer.create({
          data: {
            user_id: user.id,
            department_id: dept.id,
            designation: post,
            employee_id: `EMP-${Date.now().toString().slice(-5)}`,
            phone: phone || '+91 98220 99000',
            badge_no: `MH-${dept.code}-${Math.floor(100 + Math.random() * 899)}`,
          },
        });
      }

      await prisma.auditLog.create({
        data: {
          action: 'ACCOUNT_PROVISIONED',
          entity_type: 'staff_account',
          entity_id: email,
          new_values: `Provisioned ${full_name} as ${post} by ${actorName || 'Administrator'}`,
        },
      });

      return NextResponse.json({ success: true, user });
    }

    if (action === 'BULK_REASSIGN') {
      const { ids, officerId, note } = body;
      if (!Array.isArray(ids) || !ids.length) {
        return NextResponse.json({ error: 'No complaints selected' }, { status: 400 });
      }
      await prisma.complaint.updateMany({
        where: { id: { in: ids } },
        data: { assigned_officer_id: officerId || null, status: 'ASSIGNED' },
      });
      await prisma.auditLog.create({
        data: {
          action: 'BULK_REASSIGN',
          entity_type: 'grievance',
          entity_id: `${ids.length} files`,
          new_values: `Bulk reassigned ${ids.length} grievances. ${note || ''}`,
        },
      });
      return NextResponse.json({ success: true, count: ids.length });
    }

    if (action === 'EXTEND_SLA') {
      const { ids, addHours, note } = body;
      const hours = Number(addHours) || 24;
      const list = await prisma.complaint.findMany({ where: { id: { in: ids } } });
      for (const c of list) {
        const nextDue = new Date(new Date(c.sla_deadline).getTime() + hours * 3600000);
        await prisma.complaint.update({ where: { id: c.id }, data: { sla_deadline: nextDue } });
      }
      await prisma.auditLog.create({
        data: {
          action: 'SLA_EXTENSION',
          entity_type: 'grievance',
          entity_id: `${ids.length} files`,
          new_values: `Extended SLA by +${hours}h on ${ids.length} cases. ${note || ''}`,
        },
      });
      return NextResponse.json({ success: true, count: list.length });
    }

    return NextResponse.json({ error: 'Unsupported action' }, { status: 400 });
  } catch (error: any) {
    console.error('Error in /api/gov POST:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
