import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { DEMO_ACCOUNTS } from '@/lib/auth';
import { getDefaultDashboardPath, resolveEffectiveStaffRole, UserRole } from '@/lib/permissions';
import {
  hashPassword,
  isDemoMode,
  matchConfiguredJudgeAccount,
  setAuthCookies,
  ServerSessionUser,
  verifyPassword,
} from '@/lib/server-auth';
import {
  EmailService,
  isSyntheticNonRoutableEmail,
  isValidEmailAddress,
} from '@/lib/services/email-service';
import {
  hasUserCompletedFirstOtp,
  invalidateOtpChallenge,
  issueOtpChallenge,
  OTP_TTL_MINUTES,
  type OtpPortal,
} from '@/lib/services/otp-service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawEmail = String(body?.email || '').trim().toLowerCase();
    const rawPassword = typeof body?.password === 'string' ? body.password : '';
    const portal: OtpPortal = body?.portal === 'admin' ? 'admin' : 'citizen';
    const staffPosition = body?.staffPosition;
    const isSignup = Boolean(body?.signup);
    const fullName = String(body?.full_name || '').trim();
    const rawPhone = String(body?.phone || '').trim();
    const language = typeof body?.language === 'string' ? body.language : 'en';
    const demoEnabled = isDemoMode();

    if (!isValidEmailAddress(rawEmail)) {
      return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 });
    }

    // =========================================================================
    // MODE A: NEW CITIZEN SIGNUP (Full info -> OTP verification -> create user)
    // =========================================================================
    if (isSignup) {
      if (portal !== 'citizen') {
        return NextResponse.json(
          { error: 'Self-registration is only available on the Citizen Portal.' },
          { status: 403 }
        );
      }
      if (fullName.length < 2) {
        return NextResponse.json({ error: 'Please enter your full name.' }, { status: 400 });
      }
      const phoneDigits = rawPhone.replace(/\D/g, '');
      if (phoneDigits.length < 10) {
        return NextResponse.json({ error: 'Please enter a valid 10-digit phone number.' }, { status: 400 });
      }
      if (rawPassword.trim().length < 6) {
        return NextResponse.json(
          { error: 'Password must be at least 6 characters.' },
          { status: 400 }
        );
      }
      if (isSyntheticNonRoutableEmail(rawEmail)) {
        return NextResponse.json(
          { error: 'Please use a real email address (e.g. Gmail) so we can send your verification OTP.' },
          { status: 400 }
        );
      }

      const existing = await prisma.user.findFirst({
        where: { OR: [{ email: { equals: rawEmail } }, { email: { equals: String(body?.email || '').trim() } }] },
        select: { id: true },
      });
      if (existing) {
        return NextResponse.json(
          { error: 'An account already exists with this email. Please sign in instead.' },
          { status: 409 }
        );
      }

      const issued = await issueOtpChallenge({
        email: rawEmail,
        portal: 'citizen',
        userId: 'SIGNUP_PENDING',
        signupPayload: {
          name: fullName,
          phone: rawPhone,
          password_hash: hashPassword(rawPassword.trim()),
          language,
        },
      });

      if (!issued.ok) {
        return NextResponse.json(
          {
            error: `Please wait ${issued.retryAfterSeconds}s before requesting another OTP.`,
            retryAfterSeconds: issued.retryAfterSeconds,
          },
          { status: 429 }
        );
      }

      const sendResult = await EmailService.sendLoginOtpEmail({
        recipientEmail: rawEmail,
        recipientName: fullName,
        otpCode: issued.otpCode,
        expiresMinutes: OTP_TTL_MINUTES,
        portalLabel: 'Citizen Registration',
        language,
      });

      if (!sendResult.success) {
        await invalidateOtpChallenge(issued.id);
        return NextResponse.json(
          { error: sendResult.error || 'Failed to send verification OTP email.' },
          { status: 502 }
        );
      }

      const exposeDevPreview =
        sendResult.status === 'SIMULATED' && process.env.NODE_ENV !== 'production';

      return NextResponse.json({
        success: true,
        otpRequired: true,
        isSignup: true,
        status: sendResult.status,
        expiresInMinutes: OTP_TTL_MINUTES,
        cooldownSeconds: 60,
        message:
          sendResult.status === 'SENT'
            ? `Verification code sent to ${rawEmail}.`
            : `Email is in simulated mode; OTP challenge created for ${rawEmail}.`,
        ...(exposeDevPreview ? { simulatedPreviewCode: issued.otpCode } : {}),
      });
    }

    // =========================================================================
    // MODE B: 2-STEP SIGN-IN (Verify Email + Password FIRST, then send OTP)
    // =========================================================================
    if (!rawPassword) {
      return NextResponse.json({ error: 'Please enter your email and password.' }, { status: 400 });
    }

    let user: any = null;
    const judge = matchConfiguredJudgeAccount(rawEmail, rawPassword);
    if (judge) {
      user = await prisma.user.findUnique({
        where: { email: judge.email },
        include: { officer: true },
      });
      if (!user) {
        user = await prisma.user.create({
          data: {
            name: judge.name,
            email: judge.email,
            phone: judge.phone || null,
            role: judge.role,
            password_hash: hashPassword(rawPassword),
          },
          include: { officer: true },
        });
      }
    } else {
      user = await prisma.user.findFirst({
        where: {
          OR: [{ email: { equals: rawEmail } }, { email: { equals: String(body?.email || '').trim() } }],
        },
        include: { officer: true },
      });

      if (!user && demoEnabled) {
        const fallback = DEMO_ACCOUNTS.find((a) => a.email.toLowerCase() === rawEmail);
        if (fallback) user = fallback as any;
      }

      if (!user) {
        return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
      }

      if (!user.password_hash) {
        return NextResponse.json(
          {
            error:
              'Account is pending activation. Please open the activation link sent to your email to set your password.',
          },
          { status: 401 }
        );
      }

      const isKnownDemoPassAttempt = ['demo123', 'demo1234', 'admin123'].includes(rawPassword.trim());
      const isSeededDemoAccount = DEMO_ACCOUNTS.some(
        (a) => a.email.toLowerCase() === String(user.email || '').toLowerCase()
      );
      if (!demoEnabled && isKnownDemoPassAttempt && isSeededDemoAccount) {
        return NextResponse.json(
          { error: 'Demo passwords are disabled unless DEMO_MODE=true.' },
          { status: 401 }
        );
      }

      const isDemoPassword =
        demoEnabled &&
        isKnownDemoPassAttempt &&
        (!user.password_hash ||
          ['demo123', 'demo1234', 'admin123'].includes(user.password_hash) ||
          verifyPassword(rawPassword.trim(), user.password_hash));

      const isVerifiedHash = verifyPassword(rawPassword.trim(), user.password_hash, {
        allowLegacyPlaintext: demoEnabled,
      });

      if (!isDemoPassword && !isVerifiedHash) {
        return NextResponse.json(
          {
            error: demoEnabled
              ? 'Invalid password. (Demo mode hint: demo123 or your account password)'
              : 'Invalid email or password.',
          },
          { status: 401 }
        );
      }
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

    // OTP runs ONLY for new accounts / first-time sign-in.
    // Returning users who already verified their email once (and non-routable @jansahayak.gov.in demo accounts)
    // sign in directly after password verification with no OTP step.
    const isSyntheticDemo = isSyntheticNonRoutableEmail(user.email);
    const verifiedOnce = isSyntheticDemo
      ? false
      : await hasUserCompletedFirstOtp(user.id, user.email);

    if (isSyntheticDemo || verifiedOnce) {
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
        otpRequired: false,
        demoBypass: isSyntheticDemo,
        user: sessionData,
        redirectUrl,
        authMode: resolvedRole.scopedFromAdmin
          ? 'ADMIN_SCOPED_POSITION_SESSION'
          : isSyntheticDemo
          ? 'DEMO_NON_ROUTABLE_PASSWORD_SESSION'
          : 'PASSWORD_SESSION',
        demoMode: demoEnabled,
      });
      setAuthCookies(response, sessionData);
      return response;
    }

    const issued = await issueOtpChallenge({
      email: user.email,
      portal,
      userId: user.id,
    });

    if (!issued.ok) {
      return NextResponse.json(
        {
          error: `Please wait ${issued.retryAfterSeconds}s before requesting another OTP.`,
          retryAfterSeconds: issued.retryAfterSeconds,
        },
        { status: 429 }
      );
    }

    const portalLabel = portal === 'admin' ? 'Administration Portal' : 'Citizen Portal';
    const sendResult = await EmailService.sendLoginOtpEmail({
      recipientEmail: user.email,
      recipientName: user.name,
      otpCode: issued.otpCode,
      expiresMinutes: OTP_TTL_MINUTES,
      portalLabel,
      language,
    });

    if (!sendResult.success) {
      await invalidateOtpChallenge(issued.id);
      return NextResponse.json(
        {
          error: sendResult.error || 'Failed to send OTP email. Please try again shortly.',
        },
        { status: 502 }
      );
    }

    const exposeDevPreview =
      sendResult.status === 'SIMULATED' && process.env.NODE_ENV !== 'production';

    return NextResponse.json({
      success: true,
      otpRequired: true,
      status: sendResult.status,
      expiresInMinutes: OTP_TTL_MINUTES,
      cooldownSeconds: 60,
      message:
        sendResult.status === 'SENT'
          ? `A 6-digit verification code has been sent to ${user.email}.`
          : `Email is in simulated mode; OTP challenge created for ${user.email}.`,
      ...(exposeDevPreview ? { simulatedPreviewCode: issued.otpCode } : {}),
    });
  } catch (err: any) {
    console.error('OTP send error:', err?.message || err);
    return NextResponse.json({ error: 'Could not process login request right now.' }, { status: 500 });
  }
}
