import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getDefaultDashboardPath, resolveEffectiveStaffRole, UserRole } from '@/lib/permissions';
import { isDemoMode, setAuthCookies, ServerSessionUser } from '@/lib/server-auth';
import { EmailService, isValidEmailAddress } from '@/lib/services/email-service';
import {
  markUserOtpVerified,
  verifyAndConsumeOtp,
  type OtpPortal,
} from '@/lib/services/otp-service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawEmail = String(body?.email || '').trim().toLowerCase();
    const otp = String(body?.otp || '').replace(/\s+/g, '');
    const portal: OtpPortal = body?.portal === 'admin' ? 'admin' : 'citizen';
    const staffPosition = body?.staffPosition;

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

    let user: any = null;

    if (check.userId === 'SIGNUP_PENDING' && check.signupPayload) {
      if (portal !== 'citizen') {
        return NextResponse.json(
          { error: 'Self-registration is only available on the Citizen Portal.' },
          { status: 403 }
        );
      }

      const existing = await prisma.user.findFirst({
        where: { email: rawEmail },
        include: { officer: true },
      });
      if (existing) {
        return NextResponse.json(
          { error: 'An account already exists with this email. Please sign in.' },
          { status: 409 }
        );
      }

      user = await prisma.user.create({
        data: {
          name: check.signupPayload.name,
          email: rawEmail,
          phone: check.signupPayload.phone || null,
          role: 'CITIZEN',
          password_hash: check.signupPayload.password_hash,
        },
        include: { officer: true },
      });

      await EmailService.notifyCitizenRegistered(
        user.id,
        typeof check.signupPayload.language === 'string' ? check.signupPayload.language : null
      ).catch(() => {});
    } else {
      user = await prisma.user.findUnique({
        where: { id: check.userId },
        include: { officer: true },
      });
    }

    if (!user) {
      return NextResponse.json({ error: 'Account no longer exists.' }, { status: 404 });
    }

    if (portal === 'admin' && user.role === 'CITIZEN') {
      return NextResponse.json(
        { error: 'This email belongs to a Citizen account. Please use the Citizen Portal.' },
        { status: 403 }
      );
    }

    const resolvedRole =
      portal === 'admin'
        ? resolveEffectiveStaffRole(user.role as UserRole, staffPosition)
        : ({ ok: true as const, role: 'CITIZEN' as UserRole, scopedFromAdmin: false });
    if (!resolvedRole.ok) {
      return NextResponse.json({ error: resolvedRole.error }, { status: resolvedRole.status });
    }

    // Record one-time OTP completion so future regular logins skip OTP
    await markUserOtpVerified(user.id, user.email);

    const sessionData: ServerSessionUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: resolvedRole.role,
      phone: user.phone || null,
      department_id: resolvedRole.role === 'CITIZEN' ? null : user.department_id || null,
      officer_id: resolvedRole.role === 'CITIZEN' ? null : user.officer?.id || null,
    };

    const redirectUrl = getDefaultDashboardPath(resolvedRole.role);
    const response = NextResponse.json({
      success: true,
      user: sessionData,
      redirectUrl,
      authMode:
        check.userId === 'SIGNUP_PENDING'
          ? 'VERIFIED_OTP_SIGNUP_SESSION'
          : resolvedRole.scopedFromAdmin
          ? 'ADMIN_SCOPED_OTP_SESSION'
          : 'EMAIL_OTP_2STEP_SESSION',
      demoMode: isDemoMode(),
    });

    setAuthCookies(response, sessionData);
    return response;
  } catch (err: any) {
    console.error('OTP verify error:', err?.message || err);
    return NextResponse.json({ error: 'Could not verify OTP right now.' }, { status: 500 });
  }
}
