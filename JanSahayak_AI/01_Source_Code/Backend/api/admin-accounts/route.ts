import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { mapDesignationToRole } from '@/lib/prisma-mappers';
import { hashPassword, requireRoles } from '@/lib/server-auth';

export async function POST(req: NextRequest) {
  try {
    const auth = requireRoles(req, ['ADMIN']);
    if ('response' in auth) return auth.response;

    const b = await req.json();
    const email = String(b.email || '').trim().toLowerCase();
    const rawPassword = typeof b.password === 'string' ? b.password.trim() : '';
    if (!email || !b.full_name) {
      return NextResponse.json({ error: 'Name and official email are required' }, { status: 400 });
    }
    if (rawPassword.length < 8) {
      return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 });
    }

    const existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true, role: true, officer: { select: { id: true } } },
    });
    if (existing) {
      const isIncompleteOfficer =
        ['FIELD_OFFICER', 'DEPARTMENT_SUPERVISOR'].includes(existing.role) && !existing.officer;
      return NextResponse.json(
        {
          error: isIncompleteOfficer
            ? 'An incomplete account with this email already exists (missing officer record). Remove that user row or use a different email.'
            : 'An account with this email already exists',
        },
        { status: 409 }
      );
    }

    const roleName = mapDesignationToRole(b.post);
    const rawDeptId = b.department_id ? String(b.department_id).trim() : '';
    let resolvedDeptId: string | null = null;
    if (rawDeptId) {
      const dept = await prisma.department.findFirst({
        where: { OR: [{ id: rawDeptId }, { code: rawDeptId.toUpperCase() }] },
        select: { id: true },
      });
      if (!dept) {
        return NextResponse.json(
          { error: 'Selected department was not found in the database. Please refresh the page and select it again.' },
          { status: 400 }
        );
      }
      resolvedDeptId = dept.id;
    }

    const result = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          name: String(b.full_name).trim(),
          email,
          phone: b.phone ? String(b.phone).trim() : null,
          role: roleName,
          department_id: resolvedDeptId,
          password_hash: hashPassword(rawPassword),
        },
      });

      let officerId: string | null = null;
      if (resolvedDeptId && ['FIELD_OFFICER', 'DEPARTMENT_SUPERVISOR'].includes(roleName)) {
        const officer = await tx.officer.create({
          data: {
            user_id: created.id,
            department_id: resolvedDeptId,
            designation: b.post || roleName,
            employee_id: `EMP-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 89)}`,
            phone: created.phone || '+91 98220 00000',
            badge_no: `BDG-${Math.floor(100 + Math.random() * 899)}`,
          },
        });
        officerId = officer.id;
      }

      return { user: created, officerId };
    });

    return NextResponse.json(
      { ok: true, id: result.user.id, email: result.user.email, officer_id: result.officerId },
      { status: 201 }
    );
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return NextResponse.json({ error: 'An account with this email or employee ID already exists.' }, { status: 409 });
    }
    if (err?.code === 'P2003') {
      return NextResponse.json(
        { error: 'Selected department was not found in the database. Please refresh the page and try again.' },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
