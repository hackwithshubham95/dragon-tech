import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { mapRoleToDesignation } from '@/lib/roles';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const email = searchParams.get('email');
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
    const b = await req.json();
    if (!b.user_id) return NextResponse.json({ error: 'user_id required' }, { status: 400 });
    const updated = await prisma.user.update({
      where: { id: String(b.user_id) },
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
