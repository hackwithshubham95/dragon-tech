import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { DEMO_ACCOUNTS } from '@/lib/auth';
import { getDefaultDashboardPath } from '@/lib/permissions';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { email, role, phone, identifier, password } = body;

    const queryTarget = (identifier || email || phone || '').toString().trim();
    let user = null;

    // 1. Search in database by email or phone
    if (queryTarget) {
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

    // 2. Search by role if specified
    if (!user && role) {
      user = await prisma.user.findFirst({
        where: { role },
        include: { officer: true },
      });
    }

    // 3. Fallback to in-memory demo account list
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

    // 4. Validate password if provided (allow matching password_hash or demo passwords)
    const pwd = password ? password.trim() : '';
    if (
      pwd &&
      pwd !== 'demo123' &&
      pwd !== 'demo1234' &&
      pwd !== 'admin123' &&
      (user as any).password_hash !== pwd
    ) {
      return NextResponse.json(
        { error: 'Invalid password. (Hint: demo password is demo123)' },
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

    // Set persistent session cookie (7 days)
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
