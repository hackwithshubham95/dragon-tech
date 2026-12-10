import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readGovStore, writeGovStore } from '@/lib/gov-store';
import { mapCategoryToUiKey } from '@/lib/prisma-mappers';
import { requirePermission, requireStaff } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = requireStaff(req);
    if ('response' in auth) return auth.response;
    const categories = await prisma.complaintCategory.findMany({
      include: { department: true },
      orderBy: { name: 'asc' },
    });
    const store = readGovStore();

    const rules = categories.map((c) => ({
      id: c.id,
      category: mapCategoryToUiKey(c.name, c.department?.code),
      label_en: c.name,
      label_mr: c.name,
      label_hi: c.name,
      hours: c.default_sla_hours,
      is_emergency: c.default_priority === 'CRITICAL' || c.default_sla_hours <= 12,
      pause_on_holiday: c.default_priority !== 'CRITICAL',
      owner_role: 'field_je',
      updated_at: c.updated_at.toISOString(),
    }));

    return NextResponse.json({ rules, tiers: store.tiers, holidays: store.holidays });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const auth = requirePermission(req, 'CONFIG_MANAGE');
    if ('response' in auth) return auth.response;

    const b = await req.json();
    const store = readGovStore();

    if (b.kind === 'tier') {
      const idx = store.tiers.findIndex((t) => String(t.id) === String(b.id));
      if (idx >= 0) {
        store.tiers[idx] = { ...store.tiers[idx], ...b };
        writeGovStore(store);
        return NextResponse.json(store.tiers[idx]);
      }
      return NextResponse.json({ error: 'Tier not found' }, { status: 404 });
    }

    const updated = await prisma.complaintCategory.update({
      where: { id: String(b.id) },
      data: {
        ...(b.hours !== undefined ? { default_sla_hours: Number(b.hours) } : {}),
        ...(b.is_emergency !== undefined ? { default_priority: b.is_emergency ? 'CRITICAL' : 'MEDIUM' } : {}),
      },
    });
    return NextResponse.json(updated);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = requirePermission(req, 'CONFIG_MANAGE');
    if ('response' in auth) return auth.response;

    const b = await req.json();
    const store = readGovStore();

    if (b.kind === 'holiday') {
      const entry = {
        id: Date.now(),
        name_en: b.name_en,
        name_mr: b.name_mr || b.name_en,
        holiday_date: b.holiday_date,
        pauses_sla: b.pauses_sla !== false,
        kind: b.kind_label || 'public',
      };
      store.holidays.push(entry);
      writeGovStore(store);
      return NextResponse.json(entry, { status: 201 });
    }

    const dept = await prisma.department.findFirst({ where: { is_active: true } });
    if (!dept) return NextResponse.json({ error: 'No active department' }, { status: 400 });

    const created = await prisma.complaintCategory.create({
      data: {
        department_id: dept.id,
        name: b.label_en || b.category,
        slug: `${String(b.category || 'custom').toLowerCase()}-${Date.now()}`,
        description: b.label_en || 'Custom SLA category',
        default_priority: b.is_emergency ? 'CRITICAL' : 'MEDIUM',
        default_sla_hours: Number(b.hours) || 48,
      },
    });
    return NextResponse.json(created, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const b = await req.json();
    const store = readGovStore();
    if (b.kind === 'holiday') {
      store.holidays = store.holidays.filter((h) => String(h.id) !== String(b.id));
      writeGovStore(store);
    }
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
