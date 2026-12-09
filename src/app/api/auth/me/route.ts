import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { DEMO_ACCOUNTS } from '@/lib/auth';
import { getAuthenticatedUser, setAuthCookies, ServerSessionUser } from '@/lib/server-auth';

export async function GET(req: NextRequest) {
  try {
    const verifiedUser = getAuthenticatedUser(req);
    if (verifiedUser) {
      return NextResponse.json({ user: verifiedUser });
    }

    // Default unauthenticated arrival safely receives CITIZEN demo identity only (never staff/admin)
    const defaultUser = await prisma.user.findFirst({
      where: { role: 'CITIZEN' },
      include: { officer: true },
    });

    const sessionUser: ServerSessionUser = defaultUser
      ? {
          id: defaultUser.id,
          name: defaultUser.name,
          email: defaultUser.email,
          role: 'CITIZEN',
          phone: defaultUser.phone,
          department_id: defaultUser.department_id,
          officer_id: defaultUser.officer?.id || null,
        }
      : {
          ...DEMO_ACCOUNTS[0],
          role: 'CITIZEN',
        };

    const res = NextResponse.json({ user: sessionUser });
    setAuthCookies(res, sessionUser);
    return res;
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
