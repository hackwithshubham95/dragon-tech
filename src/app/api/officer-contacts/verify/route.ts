// JanSahayak AI - One-Time Officer Email Verification Link Handler (Feature 2)
// Matches SHA-256 verification token hash, verifies 24h expiry, marks email verified,
// invalidates token after single use, and records AuditLog.
// Never silently resends historical skipped assignment notifications.

import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hashPassword } from '@/lib/server-auth';
import { EmailService } from '@/lib/services/email-service';

export const dynamic = 'force-dynamic';

function tokensMatch(storedHash: string, candidateHash: string): boolean {
  const a = Buffer.from(storedHash, 'utf8');
  const b = Buffer.from(candidateHash, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function renderHtmlResult(ok: boolean, title: string, message: string): NextResponse {
  const badgeColor = ok ? '#0D5C56' : '#B4321F';
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${title}</title>
</head>
<body style="margin:0;padding:40px 16px;background:#F7F3EA;font-family:'Segoe UI',Arial,sans-serif;color:#14241F;">
  <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E4DDCE;border-radius:14px;padding:28px;box-shadow:0 12px 24px -18px rgba(20,36,31,0.3);">
    <div style="display:inline-block;padding:4px 12px;border-radius:999px;background:${badgeColor};color:#FFFFFF;font-size:11px;font-weight:700;margin-bottom:12px;">
      JanSahayak AI • Officer Verification
    </div>
    <h1 style="margin:4px 0 10px 0;font-size:22px;">${title}</h1>
    <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#475569;">${message}</p>
    <a href="/admin/emails" style="display:inline-block;background:#0F172A;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:700;padding:10px 18px;border-radius:8px;">
      Return to Admin Email Console
    </a>
  </div>
</body>
</html>`;
  return new NextResponse(html, {
    status: ok ? 200 : 400,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawToken = (searchParams.get('token') || '').trim();
  const targetType = (searchParams.get('type') || 'department').trim().toLowerCase();
  const targetId = (searchParams.get('id') || '').trim();
  const wantsJson =
    searchParams.get('format') === 'json' ||
    (req.headers.get('accept') || '').includes('application/json');

  const fail = (status: number, error: string) =>
    wantsJson
      ? NextResponse.json({ success: false, error }, { status })
      : renderHtmlResult(false, 'Verification Failed', error);

  if (!rawToken || !targetId || !['department', 'officer'].includes(targetType)) {
    return fail(400, 'Missing or invalid verification parameters.');
  }

  const checkOnly = searchParams.get('check') === '1';
  const candidateHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const now = new Date();

  try {
    if (checkOnly) {
      if (targetType === 'department') {
        const dept = await prisma.department.findUnique({ where: { id: targetId } });
        if (!dept || !dept.officer_email) {
          return fail(404, 'Department contact record not found.');
        }
        if (!dept.verification_token_hash || !tokensMatch(dept.verification_token_hash, candidateHash)) {
          return fail(400, 'Activation link is invalid or has already been used.');
        }
        if (!dept.token_expires_at || dept.token_expires_at.getTime() <= now.getTime()) {
          return fail(400, 'Activation link has expired (24-hour limit). Ask an admin to click Resend Link.');
        }
        const linkedUser = await prisma.user.findFirst({
          where: { email: dept.officer_email.trim().toLowerCase() },
          select: { id: true, name: true, email: true, password_hash: true },
        });
        return NextResponse.json({
          valid: true,
          targetType: 'department',
          targetLabel: `${dept.name} (${dept.code})`,
          officerName: dept.officer_name || linkedUser?.name || 'Department Officer',
          email: dept.officer_email,
          needsPasswordSetup: !linkedUser?.password_hash,
        });
      }

      const off = await prisma.officer.findUnique({
        where: { id: targetId },
        include: { user: { select: { id: true, name: true, email: true, password_hash: true } }, department: true },
      });
      if (!off || !off.configured_email) {
        return fail(404, 'Officer contact record not found.');
      }
      if (!off.verification_token_hash || !tokensMatch(off.verification_token_hash, candidateHash)) {
        return fail(400, 'Activation link is invalid or has already been used.');
      }
      if (!off.token_expires_at || off.token_expires_at.getTime() <= now.getTime()) {
        return fail(400, 'Activation link has expired (24-hour limit).');
      }
      return NextResponse.json({
        valid: true,
        targetType: 'officer',
        targetLabel: `${off.department?.name || 'Department'} (${off.department?.code || ''})`,
        officerName: off.user?.name || off.designation,
        email: off.configured_email,
        needsPasswordSetup: !off.user?.password_hash,
      });
    }

    if (targetType === 'department') {
      const outcome = await prisma.$transaction(async (tx) => {
        const dept = await tx.department.findUnique({ where: { id: targetId } });
        if (!dept || !dept.officer_email) {
          return { ok: false, status: 404, error: 'Department contact record not found.' };
        }
        if (!dept.verification_token_hash || !tokensMatch(dept.verification_token_hash, candidateHash)) {
          return { ok: false, status: 400, error: 'Verification token is invalid or has already been used.' };
        }
        if (!dept.token_expires_at || dept.token_expires_at.getTime() <= now.getTime()) {
          return { ok: false, status: 400, error: 'Verification token has expired (24-hour limit).' };
        }

        const claimed = await tx.department.updateMany({
          where: {
            id: dept.id,
            verification_token_hash: dept.verification_token_hash,
          },
          data: {
            verified_at: now,
            verification_token_hash: null,
            token_expires_at: null,
          },
        });
        if (claimed.count === 0) {
          return { ok: false, status: 400, error: 'Verification token has already been used.' };
        }

        await tx.auditLog.create({
          data: {
            user_id: dept.updated_by || null,
            actor_type: 'SYSTEM',
            action: 'VERIFY_OFFICER_EMAIL',
            entity_type: 'Department',
            entity_id: dept.id,
            new_values: JSON.stringify({
              officer_email: dept.officer_email,
              verified_at: now.toISOString(),
            }),
          },
        });

        return {
          ok: true,
          label: `${dept.name} (${dept.code})`,
          email: dept.officer_email,
          verifiedAt: now,
        };
      });

      if (!outcome.ok) {
        return fail(outcome.status || 400, outcome.error || 'Verification failed.');
      }

      await EmailService.notifyVerifiedContactBacklog({
        targetType: 'department',
        targetId,
        verifiedAt: outcome.verifiedAt || now,
      }).catch(() => {});

      if (wantsJson) {
        return NextResponse.json({
          success: true,
          verified: true,
          targetType: 'department',
          targetId,
          email: outcome.email,
        });
      }
      return renderHtmlResult(
        true,
        'Email Verified',
        `Notification email <strong>${outcome.email}</strong> for <strong>${outcome.label}</strong> is now verified and active for future assignments.`
      );
    }

    const outcome = await prisma.$transaction(async (tx) => {
      const off = await tx.officer.findUnique({
        where: { id: targetId },
        include: { user: { select: { name: true } } },
      });
      if (!off || !off.configured_email) {
        return { ok: false, status: 404, error: 'Officer contact record not found.' };
      }
      if (!off.verification_token_hash || !tokensMatch(off.verification_token_hash, candidateHash)) {
        return { ok: false, status: 400, error: 'Verification token is invalid or has already been used.' };
      }
      if (!off.token_expires_at || off.token_expires_at.getTime() <= now.getTime()) {
        return { ok: false, status: 400, error: 'Verification token has expired (24-hour limit).' };
      }

      const claimed = await tx.officer.updateMany({
        where: {
          id: off.id,
          verification_token_hash: off.verification_token_hash,
        },
        data: {
          verified_at: now,
          verification_token_hash: null,
          token_expires_at: null,
        },
      });
      if (claimed.count === 0) {
        return { ok: false, status: 400, error: 'Verification token has already been used.' };
      }

      await tx.auditLog.create({
        data: {
          user_id: off.updated_by || null,
          actor_type: 'SYSTEM',
          action: 'VERIFY_OFFICER_EMAIL',
          entity_type: 'Officer',
          entity_id: off.id,
          new_values: JSON.stringify({
            configured_email: off.configured_email,
            verified_at: now.toISOString(),
          }),
        },
      });

      return {
        ok: true,
        label: off.user?.name || off.designation,
        email: off.configured_email,
        verifiedAt: now,
      };
    });

    if (!outcome.ok) {
      return fail(outcome.status || 400, outcome.error || 'Verification failed.');
    }

    await EmailService.notifyVerifiedContactBacklog({
      targetType: 'officer',
      targetId,
      verifiedAt: outcome.verifiedAt || now,
    }).catch(() => {});

    if (wantsJson) {
      return NextResponse.json({
        success: true,
        verified: true,
        targetType: 'officer',
        targetId,
        email: outcome.email,
      });
    }
    return renderHtmlResult(
      true,
      'Email Verified',
      `Notification email <strong>${outcome.email}</strong> for <strong>${outcome.label}</strong> is now verified and active for future assignments.`
    );
  } catch (err: any) {
    return fail(500, err?.message || 'Verification error');
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawToken = String(body.token || '').trim();
    const targetType = String(body.type || 'department').trim().toLowerCase();
    const targetId = String(body.id || '').trim();
    const password = typeof body.password === 'string' ? body.password.trim() : '';

    if (!rawToken || !targetId || !['department', 'officer'].includes(targetType)) {
      return NextResponse.json(
        { success: false, error: 'Missing or invalid activation parameters.' },
        { status: 400 }
      );
    }

    const candidateHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const now = new Date();

    if (targetType === 'department') {
      const outcome = await prisma.$transaction(async (tx) => {
        const dept = await tx.department.findUnique({ where: { id: targetId } });
        if (!dept || !dept.officer_email) {
          return { ok: false, status: 404, error: 'Department contact record not found.' };
        }
        if (!dept.verification_token_hash || !tokensMatch(dept.verification_token_hash, candidateHash)) {
          return { ok: false, status: 400, error: 'Activation link is invalid or has already been used.' };
        }
        if (!dept.token_expires_at || dept.token_expires_at.getTime() <= now.getTime()) {
          return { ok: false, status: 400, error: 'Activation link has expired (24-hour limit).' };
        }

        const normalizedEmail = dept.officer_email.trim().toLowerCase();
        const linkedUser = await tx.user.findFirst({
          where: { email: normalizedEmail },
          include: { officer: true },
        });

        if (linkedUser && !linkedUser.password_hash) {
          if (password.length < 6) {
            return {
              ok: false,
              status: 400,
              error: 'Please set a password of at least 6 characters to activate your account.',
            };
          }
          await tx.user.update({
            where: { id: linkedUser.id },
            data: { password_hash: hashPassword(password) },
          });
        }

        const claimed = await tx.department.updateMany({
          where: {
            id: dept.id,
            verification_token_hash: dept.verification_token_hash,
          },
          data: {
            verified_at: now,
            verification_token_hash: null,
            token_expires_at: null,
          },
        });
        if (claimed.count === 0) {
          return { ok: false, status: 400, error: 'Activation link has already been used.' };
        }

        if (linkedUser?.officer) {
          await tx.officer.update({
            where: { id: linkedUser.officer.id },
            data: {
              verified_at: now,
              verification_token_hash: null,
              token_expires_at: null,
            },
          });
        }

        await tx.auditLog.create({
          data: {
            user_id: linkedUser?.id || dept.updated_by || null,
            actor_type: 'HUMAN',
            action: 'ACTIVATE_AND_VERIFY_OFFICER',
            entity_type: 'Department',
            entity_id: dept.id,
            new_values: JSON.stringify({
              officer_email: dept.officer_email,
              password_set: Boolean(password.length >= 6),
              verified_at: now.toISOString(),
            }),
          },
        });

        return {
          ok: true,
          label: `${dept.name} (${dept.code})`,
          email: dept.officer_email,
          verifiedAt: now,
        };
      });

      if (!outcome.ok) {
        return NextResponse.json(
          { success: false, error: outcome.error || 'Activation failed.' },
          { status: outcome.status || 400 }
        );
      }

      await EmailService.notifyVerifiedContactBacklog({
        targetType: 'department',
        targetId,
        verifiedAt: outcome.verifiedAt || now,
      }).catch(() => {});

      return NextResponse.json({
        success: true,
        verified: true,
        activated: true,
        targetType: 'department',
        targetId,
        email: outcome.email,
        label: outcome.label,
      });
    }

    const outcome = await prisma.$transaction(async (tx) => {
      const off = await tx.officer.findUnique({
        where: { id: targetId },
        include: { user: true, department: true },
      });
      if (!off || !off.configured_email) {
        return { ok: false, status: 404, error: 'Officer contact record not found.' };
      }
      if (!off.verification_token_hash || !tokensMatch(off.verification_token_hash, candidateHash)) {
        return { ok: false, status: 400, error: 'Activation link is invalid or has already been used.' };
      }
      if (!off.token_expires_at || off.token_expires_at.getTime() <= now.getTime()) {
        return { ok: false, status: 400, error: 'Activation link has expired (24-hour limit).' };
      }

      if (off.user && !off.user.password_hash) {
        if (password.length < 6) {
          return {
            ok: false,
            status: 400,
            error: 'Please set a password of at least 6 characters to activate your account.',
          };
        }
        await tx.user.update({
          where: { id: off.user.id },
          data: { password_hash: hashPassword(password) },
        });
      }

      const claimed = await tx.officer.updateMany({
        where: {
          id: off.id,
          verification_token_hash: off.verification_token_hash,
        },
        data: {
          verified_at: now,
          verification_token_hash: null,
          token_expires_at: null,
        },
      });
      if (claimed.count === 0) {
        return { ok: false, status: 400, error: 'Activation link has already been used.' };
      }

      await tx.auditLog.create({
        data: {
          user_id: off.user_id,
          actor_type: 'HUMAN',
          action: 'ACTIVATE_AND_VERIFY_OFFICER',
          entity_type: 'Officer',
          entity_id: off.id,
          new_values: JSON.stringify({
            configured_email: off.configured_email,
            password_set: Boolean(password.length >= 6),
            verified_at: now.toISOString(),
          }),
        },
      });

      return {
        ok: true,
        label: off.department?.name || off.designation,
        email: off.configured_email,
        verifiedAt: now,
      };
    });

    if (!outcome.ok) {
      return NextResponse.json(
        { success: false, error: outcome.error || 'Activation failed.' },
        { status: outcome.status || 400 }
      );
    }

    await EmailService.notifyVerifiedContactBacklog({
      targetType: 'officer',
      targetId,
      verifiedAt: outcome.verifiedAt || now,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      verified: true,
      activated: true,
      targetType: 'officer',
      targetId,
      email: outcome.email,
      label: outcome.label,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Activation error' },
      { status: 500 }
    );
  }
}
