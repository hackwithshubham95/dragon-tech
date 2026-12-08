import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { DEMO_ACCOUNTS } from '@/lib/auth';
import { getDefaultDashboardPath } from '@/lib/permissions';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { email, role, phone, identifier, password, signup, full_name } = body;

    const queryTarget = (identifier || email || phone || '').toString().trim();
    let user: any = null;

    if (signup && queryTarget) {
      const existing = await prisma.user.findFirst({ where: { email: queryTarget.toLowerCase() } });
      if (existing) {
        return NextResponse.json({ error: 'Account already exists with this email' }, { status: 409 });
      }
      user = await prisma.user.create({
        data: {
          name: (full_name || queryTarget.split('@')[0] || 'Citizen').trim(),
          email: queryTarget.toLowerCase(),
          role: 'CITIZEN',
          password_hash: password || 'demo1234',
        },
        include: { officer: true },
      });
    }

    if (!user && queryTarget) {
      user = await prisma.user.findFirst({
        where: {
          OR: [
            { email: { equals: queryTarget } },
            { phone: { equals: queryTarget } },
            { email: { contains: queryTarget } },
            { phone: { contains: queryTarget } },
          ],
        },
        include: { officer: true },
      });
    }

    if (!user && role) {
      user = await prisma.user.findFirst({
        where: { role },
        include: { officer: true },
      });
    }

    if (!user) {
      const fallback = DEMO_ACCOUNTS.find(
        (a) =>
          (queryTarget &&
            (a.email.toLowerCase() === queryTarget.toLowerCase() ||
              (a.phone && a.phone.replace(/\s+/g, '').includes(queryTarget.replace(/\s+/g, ''))))) ||
          (role && a.role === role)
      );
      if (fallback) {
        user = fallback as any;
      }
    }

    if (!user) {
      return NextResponse.json(
        { error: 'Account not found. Please verify your Email, Mobile Number, or select a demo role.' },
        { status: 404 }
      );
    }

    if (
      password &&
      password.trim() !== 'demo123' &&
      password.trim() !== 'demo1234' &&
      password.trim() !== 'admin123' &&
      user.password_hash !== password.trim()
    ) {
      return NextResponse.json(
        { error: 'Invalid password. (Hint: demo password for all accounts is demo123 or demo1234)' },
        { status: 401 }
      );
    }

    const sessionData = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      phone: user.phone || null,
      department_id: user.department_id || null,
      officer_id: user.officer?.id || null,
    };

    const redirectUrl = getDefaultDashboardPath(user.role);

    const response = NextResponse.json({
      success: true,
      user: sessionData,
      redirectUrl,
    });

    response.cookies.set('jansahayak_user', JSON.stringify(sessionData), {
      httpOnly: false,
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
    });

    return response;
  } catch (error: any) {
    console.error('Login error:', error);
    return NextResponse.json({ error: error.message || 'Authentication failed' }, { status: 500 });
  }
}
