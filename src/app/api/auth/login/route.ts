import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { DEMO_ACCOUNTS } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { email, role } = body;

    let user = null;

    if (email) {
      user = await prisma.user.findUnique({
        where: { email },
        include: { officer: true },
      });
    } else if (role) {
      // Find or match demo role
      user = await prisma.user.findFirst({
        where: { role },
        include: { officer: true },
      });
    }

    if (!user) {
      // Fallback to demo account list
      const fallback = DEMO_ACCOUNTS.find((a) => a.email === email || a.role === role);
      if (fallback) {
        user = fallback as any;
      } else {
        return NextResponse.json({ error: 'User account not found' }, { status: 404 });
      }
    }

    const sessionData = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      phone: user.phone,
      department_id: user.department_id,
      officer_id: user.officer?.id,
    };

    const response = NextResponse.json({ success: true, user: sessionData });

    // Set HTTP cookie for authentication
    response.cookies.set('jansahayak_user', JSON.stringify(sessionData), {
      httpOnly: false, // Accessible to client-side scripts for easy demo switching
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 7, // 7 days
    });

    return response;
  } catch (error: any) {
    console.error('Login error:', error);
    return NextResponse.json({ error: error.message || 'Authentication failed' }, { status: 500 });
  }
}

