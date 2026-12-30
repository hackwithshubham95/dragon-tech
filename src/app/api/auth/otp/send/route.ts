import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  EmailService,
  isSyntheticNonRoutableEmail,
  isValidEmailAddress,
} from '@/lib/services/email-service';
import {
  invalidateOtpChallenge,
  issueOtpChallenge,
  OTP_TTL_MINUTES,
  type OtpPortal,
} from '@/lib/services/otp-service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const rawEmail = String(body?.email || '').trim().toLowerCase();
    const portal: OtpPortal = body?.portal === 'admin' ? 'admin' : 'citizen';
    const language = typeof body?.language === 'string' ? body.language : 'en';

    if (!isValidEmailAddress(rawEmail)) {
      return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 });
    }

    if (isSyntheticNonRoutableEmail(rawEmail)) {
      return NextResponse.json(
        {
          error:
            'Demo @jansahayak.gov.in accounts cannot receive real email OTPs. Use Password login for demo accounts, or sign in with a real email address.',
        },
        { status: 400 }
      );
    }

    const user = await prisma.user.findFirst({
      where: {
        OR: [{ email: { equals: rawEmail } }, { email: { equals: String(body?.email || '').trim() } }],
      },
      select: { id: true, name: true, email: true, role: true },
    });

    if (!user) {
      return NextResponse.json(
        {
          error:
            portal === 'admin'
              ? 'No official account is registered with this email address.'
              : 'No citizen account found with this email. Please create an account using Sign Up first.',
        },
        { status: 404 }
      );
    }

    if (portal === 'admin' && user.role === 'CITIZEN') {
      return NextResponse.json(
        { error: 'This email belongs to a Citizen account. Please use the Citizen Portal.' },
        { status: 403 }
      );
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
          error: sendResult.error || 'Failed to send OTP email. Please try again or use Password login.',
        },
        { status: 502 }
      );
    }

    const exposeDevPreview =
      sendResult.status === 'SIMULATED' && process.env.NODE_ENV !== 'production';

    return NextResponse.json({
      success: true,
      status: sendResult.status,
      expiresInMinutes: OTP_TTL_MINUTES,
      cooldownSeconds: 60,
      message:
        sendResult.status === 'SENT'
          ? `A 6-digit OTP has been sent to ${user.email}.`
          : `Email is in simulated mode; OTP challenge created for ${user.email}.`,
      ...(exposeDevPreview ? { simulatedPreviewCode: issued.otpCode } : {}),
    });
  } catch (err: any) {
    console.error('OTP send error:', err?.message || err);
    return NextResponse.json({ error: 'Could not send OTP right now.' }, { status: 500 });
  }
}
