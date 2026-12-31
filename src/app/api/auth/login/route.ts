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
import { EmailService } from '@/lib/services/email-service';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { email, role, phone, identifier, password, signup, full_name, language, staffPosition, portal } = body;

    const demoEnabled = isDemoMode();
    const queryTarget = (identifier || email || phone || '').toString().trim();
    const rawPassword = typeof password === 'string' ? password : '';
    let user: any = null;
    let authMode = 'PASSWORD_SESSION';

    // 1. Citizen self-registration (always hashes password and forces CITIZEN role)
    if (signup) {
      if (!queryTarget || !queryTarget.includes('@')) {
        return NextResponse.json({ error: 'Valid email is required for signup.' }, { status: 400 });
      }
      if (rawPassword.trim().length < 6) {
        return NextResponse.json(
          { error: 'Password must be at least 6 characters.' },
          { status: 400 }
        );
      }
      const existing = await prisma.user.findFirst({ where: { email: queryTarget.toLowerCase() } });
      if (existing) {
        return NextResponse.json({ error: 'Account already exists with this email.' }, { status: 409 });
      }
      user = await prisma.user.create({
        data: {
          name: (full_name || queryTarget.split('@')[0] || 'Citizen').trim(),
          email: queryTarget.toLowerCase(),
          role: 'CITIZEN',
          password_hash: hashPassword(rawPassword.trim()),
        },
        include: { officer: true },
      });
      authMode = 'HASHED_SIGNUP_SESSION';

      await EmailService.notifyCitizenRegistered(
        user.id,
        typeof language === 'string' ? language : null
      ).catch(() => {});
    }

    // 2. Role-only one-click switching: restricted strictly to DEMO_MODE=true
    if (!user && role && !queryTarget) {
      if (!demoEnabled) {
        return NextResponse.json(
          { error: 'One-click role switching is disabled unless DEMO_MODE=true.' },
          { status: 403 }
        );
      }
      user = await prisma.user.findFirst({
        where: { role },
        include: { officer: true },
      });
      if (!user) {
        const fallback = DEMO_ACCOUNTS.find((a) => a.role === role);
        if (fallback) user = fallback as any;
      }
      authMode = 'DEMO_ROLE_SWITCH';
    }

    // 3. Judge / evaluator accounts configured strictly via environment variables
    if (!user && queryTarget && rawPassword) {
      const judge = matchConfiguredJudgeAccount(queryTarget, rawPassword);
      if (judge) {
        const existingJudge = await prisma.user.findUnique({
          where: { email: judge.email },
          include: { officer: true },
        });
        if (existingJudge) {
          user = existingJudge;
        } else {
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
        authMode = 'JUDGE_ENV_SESSION';
      }
    }

    // 4. Database account credential authentication
    if (!user && queryTarget) {
      if (!rawPassword && !demoEnabled) {
        return NextResponse.json(
          { error: 'Email and password are required.' },
          { status: 401 }
        );
      }

      user = await prisma.user.findFirst({
        where: {
          OR: [
            { email: { equals: queryTarget.toLowerCase() } },
            { email: { equals: queryTarget } },
            { phone: { equals: queryTarget } },
          ],
        },
        include: { officer: true },
      });

      if (!user && demoEnabled) {
        const fallback = DEMO_ACCOUNTS.find(
          (a) =>
            a.email.toLowerCase() === queryTarget.toLowerCase() ||
            (a.phone && a.phone.replace(/\s+/g, '').includes(queryTarget.replace(/\s+/g, '')))
        );
        if (fallback) user = fallback as any;
      }

      if (!user) {
        return NextResponse.json(
          { error: 'Invalid email/phone or password.' },
          { status: 401 }
        );
      }

      if (authMode === 'PASSWORD_SESSION') {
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
    }

    if (!user) {
      return NextResponse.json(
        { error: 'Authentication credentials are required.' },
        { status: 401 }
      );
    }

    if (portal === 'admin' && user.role === 'CITIZEN') {
      return NextResponse.json(
        { error: 'This email belongs to a Citizen account. Please use the Citizen Portal.' },
        { status: 403 }
      );
    }

    const resolvedRole =
      portal === 'citizen'
        ? ({ ok: true as const, role: 'CITIZEN' as UserRole, scopedFromAdmin: false })
        : staffPosition
        ? resolveEffectiveStaffRole(user.role as UserRole, staffPosition)
        : ({ ok: true as const, role: user.role as UserRole, scopedFromAdmin: false });
    if (!resolvedRole.ok) {
      return NextResponse.json({ error: resolvedRole.error }, { status: resolvedRole.status });
    }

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
      authMode,
      demoMode: demoEnabled,
    });

    setAuthCookies(response, sessionData);

    return response;
  } catch (error: any) {
    console.error('Login error:', error);
    return NextResponse.json({ error: error.message || 'Authentication failed' }, { status: 500 });
  }
}
