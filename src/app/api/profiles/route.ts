import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { mapRoleToDesignation } from '@/lib/roles';
import { isStaffRole, requireAuth } from '@/lib/server-auth';

export async function GET(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    const { searchParams } = new URL(req.url);
    const email = searchParams.get('email');

    if (!isStaffRole(auth.user.role)) {
      if (email && email.toLowerCase() !== auth.user.email.toLowerCase()) {
        return NextResponse.json({ error: 'Forbidden: cannot read another user profile.' }, { status: 403 });
      }
      const self = await prisma.user.findUnique({ where: { id: auth.user.id } });
      if (!self) return NextResponse.json([]);
      return NextResponse.json([
        {
          id: self.id,
          user_id: self.id,
          email: self.email,
          full_name: self.name,
          phone: self.phone || '',
          ward_id: null,
          role: self.role === 'CITIZEN' ? 'citizen' : 'admin',
          designation: mapRoleToDesignation(self.role),
          lang: 'en',
          created_at: self.created_at.toISOString(),
        },
      ]);
    }

    const users = await prisma.user.findMany({
      where: email ? { email } : undefined,
      take: 20,
    });
    return NextResponse.json(
      users.map((u) => ({
        id: u.id,
        user_id: u.id,
        email: u.email,
        full_name: u.name,
        phone: u.phone || '',
        ward_id: null,
        role: u.role === 'CITIZEN' ? 'citizen' : 'admin',
        designation: mapRoleToDesignation(u.role),
        lang: 'en',
        created_at: u.created_at.toISOString(),
      }))
    );
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;

    const b = await req.json();
    const targetUserId = b.user_id ? String(b.user_id) : auth.user.id;
    if (targetUserId !== auth.user.id && auth.user.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Forbidden: cannot modify another user profile.' }, { status: 403 });
    }

    const updated = await prisma.user.update({
      where: { id: targetUserId },
      data: {
        ...(b.full_name ? { name: String(b.full_name).trim() } : {}),
        ...(b.phone !== undefined ? { phone: String(b.phone).trim() } : {}),
      },
    });
    return NextResponse.json({
      id: updated.id,
      user_id: updated.id,
      email: updated.email,
      full_name: updated.name,
      phone: updated.phone || '',
      ward_id: b.ward_id || null,
      role: updated.role === 'CITIZEN' ? 'citizen' : 'admin',
      designation: mapRoleToDesignation(updated.role),
      lang: b.lang || 'en',
      created_at: updated.created_at.toISOString(),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
