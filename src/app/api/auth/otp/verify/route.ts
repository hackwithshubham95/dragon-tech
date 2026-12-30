import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getDefaultDashboardPath, UserRole } from '@/lib/permissions';
import { isDemoMode, setAuthCookies, ServerSessionUser } from '@/lib/server-auth';
import { isValidEmailAddress } from '@/lib/services/email-service';
import { verifyAndConsumeOtp, type OtpPortal } from '@/lib/services/otp-service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const rawEmail = String(body?.email || '').trim().toLowerCase();
    const otp = String(body?.otp || '').replace(/\s+/g, '');
    const portal: OtpPortal = body?.portal === 'admin' ? 'admin' : 'citizen';

    if (!isValidEmailAddress(rawEmail)) {
      return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 });
    }

    const check = await verifyAndConsumeOtp({
      email: rawEmail,
      portal,
      otpCode: otp,
    });

    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: check.status });
    }

    const user = await prisma.user.findUnique({
      where: { id: check.userId },
      include: { officer: true },
    });

    if (!user) {
      return NextResponse.json({ error: 'Account no longer exists.' }, { status: 404 });
    }

    if (portal === 'admin' && user.role === 'CITIZEN') {
      return NextResponse.json(
        { error: 'This email belongs to a Citizen account. Please use the Citizen Portal.' },
        { status: 403 }
      );
    }

    const sessionData: ServerSessionUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role as UserRole,
      phone: user.phone || null,
      department_id: user.department_id || null,
      officer_id: user.officer?.id || null,
    };

    const redirectUrl = getDefaultDashboardPath(user.role);
    const response = NextResponse.json({
      success: true,
      user: sessionData,
      redirectUrl,
      authMode: 'EMAIL_OTP_SESSION',
      demoMode: isDemoMode(),
    });

    setAuthCookies(response, sessionData);
    return response;
  } catch (err: any) {
    console.error('OTP verify error:', err?.message || err);
    return NextResponse.json({ error: 'Could not verify OTP right now.' }, { status: 500 });
  }
}
