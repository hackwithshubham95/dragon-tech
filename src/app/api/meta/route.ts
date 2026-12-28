import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { listPortalAnnouncements } from '@/lib/portal-store';
import { mapRoleToDesignation } from '@/lib/roles';
import { getAuthenticatedUser, isStaffRole } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

const WARD_MR: Record<string, { mr: string; hi: string }> = {
  'WARD-01': { mr: 'प्रभाग १ - शिवाजी नगर व जुने शहर', hi: 'वार्ड 1 - शिवाजी नगर व पुराना शहर' },
  'WARD-02': { mr: 'प्रभाग २ - सिडको सेक्टर ४', hi: 'वार्ड 2 - सिडको सेक्टर 4' },
  'WARD-03': { mr: 'प्रभाग ३ - क्रांती चौक व रुग्णालय परिसर', hi: 'वार्ड 3 - क्रांति चौक व अस्पताल क्षेत्र' },
  'WARD-04': { mr: 'प्रभाग ४ - स्टेशन रोड व मार्केट यार्ड', hi: 'वार्ड 4 - स्टेशन रोड व मार्केट यार्ड' },
  'WARD-05': { mr: 'प्रभाग ५ - एमआयडीसी औद्योगिक परिसर', hi: 'वार्ड 5 - एमआईडीसी औद्योगिक क्षेत्र' },
  'WARD-06': { mr: 'प्रभाग ६ - गारखेडा परिसर', hi: 'वार्ड 6 - गारखेड़ा क्षेत्र' },
};

const DEPT_MR: Record<string, { mr: string; hi: string; sla: number; tone: string }> = {
  SWM: { mr: 'घनकचरा व्यवस्थापन विभाग', hi: 'ठोस कचरा प्रबंधन विभाग', sla: 24, tone: 'green' },
  SAN: { mr: 'स्वच्छता व मलनिस्सारण विभाग', hi: 'स्वच्छता एवं जल निकासी विभाग', sla: 24, tone: 'amber' },
  WTR: { mr: 'पाणीपुरवठा विभाग', hi: 'जल आपूर्ति विभाग', sla: 12, tone: 'indigo' },
  PWD: { mr: 'सार्वजनिक बांधकाम विभाग (PWD)', hi: 'लोक निर्माण विभाग (PWD)', sla: 48, tone: 'red' },
  ELE: { mr: 'विद्युत व पथदिवे विभाग', hi: 'विद्युत एवं स्ट्रीटलाइट विभाग', sla: 12, tone: 'amber' },
};

export async function GET(req: NextRequest) {
  try {
    const sessionUser = getAuthenticatedUser(req);
    const staffAuthorized = isStaffRole(sessionUser?.role);
    const [zones, departments, users, activeCounts] = await Promise.all([
      prisma.departmentZone.findMany({ orderBy: { zone_code: 'asc' } }),
      prisma.department.findMany({ where: { is_active: true }, orderBy: { code: 'asc' } }),
      prisma.user.findMany({
        where: { role: { not: 'CITIZEN' } },
        include: { officer: true },
        orderBy: { name: 'asc' },
      }),
      prisma.complaint.groupBy({
        by: ['assigned_officer_id'],
        where: { status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON'] }, assigned_officer_id: { not: null } },
        _count: { _all: true },
      }),
    ]);

    const countByOfficer = new Map(activeCounts.map((c) => [c.assigned_officer_id, c._count._all]));
    const announcements = await listPortalAnnouncements();

    const wards = zones.map((z, idx) => ({
      id: z.id,
      code: z.zone_code,
      name_en: z.name,
      name_mr: WARD_MR[z.zone_code]?.mr || z.name,
      name_hi: WARD_MR[z.zone_code]?.hi || z.name,
      population: 28000 + idx * 4500,
      corporator: `Ward Member ${idx + 1}`,
    }));

    const mappedDepts = departments.map((d) => ({
      id: d.id,
      code: d.code,
      name_en: d.name,
      name_mr: DEPT_MR[d.code]?.mr || d.name,
      name_hi: DEPT_MR[d.code]?.hi || d.name,
      sla_hours: DEPT_MR[d.code]?.sla || 48,
      head_name: users.find((u) => u.department_id === d.id && u.role === 'DEPARTMENT_SUPERVISOR')?.name || 'Department Head',
      tone: DEPT_MR[d.code]?.tone || 'slate',
    }));

    const staff = staffAuthorized
      ? users.map((u) => ({
          id: u.id,
          name_en: u.name,
          name_mr: u.name,
          designation: mapRoleToDesignation(u.role),
          department_id: u.department_id || null,
          ward_id: wards[0]?.id || null,
          phone: u.phone || '',
          email: u.email,
          active_cases: u.officer?.id ? countByOfficer.get(u.officer.id) || 0 : 0,
          officer_id: u.officer?.id || null,
        }))
      : [];

    return NextResponse.json({
      wards,
      departments: mappedDepts,
      staff,
      announcements,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
