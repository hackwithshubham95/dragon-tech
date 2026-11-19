import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { DEMO_ACCOUNTS } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const cookie = req.cookies.get('jansahayak_user');
    let sessionUser = null;

    if (cookie?.value) {
      try {
        sessionUser = JSON.parse(cookie.value);
      } catch (e) {
        // Invalid cookie
      }
    }

    if (!sessionUser) {
      // Default to Citizen Demo for initial arrival
      const defaultUser = await prisma.user.findFirst({
        where: { role: 'CITIZEN' },
        include: { officer: true },
      });

      if (defaultUser) {
        sessionUser = {
          id: defaultUser.id,
          name: defaultUser.name,
          email: defaultUser.email,
          role: defaultUser.role,
          phone: defaultUser.phone,
          department_id: defaultUser.department_id,
          officer_id: defaultUser.officer?.id,
        };
      } else {
        sessionUser = DEMO_ACCOUNTS[0];
      }
    }

    return NextResponse.json({ user: sessionUser });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

