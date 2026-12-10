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

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json({ error: 'An account with this email already exists' }, { status: 409 });
    }

    const roleName = mapDesignationToRole(b.post);
    const created = await prisma.user.create({
      data: {
        name: String(b.full_name).trim(),
        email,
        phone: b.phone ? String(b.phone).trim() : null,
        role: roleName,
        department_id: b.department_id ? String(b.department_id) : null,
        password_hash: hashPassword(rawPassword),
      },
    });

    if (b.department_id && ['FIELD_OFFICER', 'DEPARTMENT_SUPERVISOR'].includes(roleName)) {
      await prisma.officer.create({
        data: {
          user_id: created.id,
          department_id: String(b.department_id),
          designation: b.post || roleName,
          employee_id: `EMP-${Date.now().toString().slice(-6)}`,
          phone: created.phone || '+91 98220 00000',
          badge_no: `BDG-${Math.floor(100 + Math.random() * 899)}`,
        },
      });
    }

    return NextResponse.json({ ok: true, id: created.id, email: created.email }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
