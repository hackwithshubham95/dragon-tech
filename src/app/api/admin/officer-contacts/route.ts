// JanSahayak AI - Admin Officer & Department Contact Settings API (Feature 2)
// Strictly restricted to ADMIN (401 anonymous, 403 non-admin).
// Validates emails, stores SHA-256 one-time 24h verification tokens, writes AuditLog,
// and triggers OFFICER_VERIFY email when an email is added or changed.

import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/server-auth';
import { EmailService, isValidEmailAddress } from '@/lib/services/email-service';

export const dynamic = 'force-dynamic';

type VerificationState = 'NOT_CONFIGURED' | 'UNVERIFIED' | 'VERIFIED';

function computeVerificationState(
  email?: string | null,
  verifiedAt?: Date | null
): VerificationState {
  if (!email || !email.trim()) return 'NOT_CONFIGURED';
  return verifiedAt ? 'VERIFIED' : 'UNVERIFIED';
}

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export async function GET(req: NextRequest) {
  try {
    const auth = requireAuth(req);
    if ('response' in auth) return auth.response;
    if (auth.user.role !== 'ADMIN') {
      return NextResponse.json(
        { error: 'Forbidden: Only authorized administrators can view officer contact settings.' },
        { status: 403 }
      );
    }

    const [departments, officers, flaggedComplaints, staffUsers] = await Promise.all([
      prisma.department.findMany({
        where: { is_active: true },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          officer_name: true,
          officer_email: true,
          verified_at: true,
          token_expires_at: true,
          updated_by: true,
          updated_at: true,
        },
      }),
      prisma.officer.findMany({
        orderBy: { designation: 'asc' },
        include: {
          user: { select: { name: true } },
          department: { select: { id: true, code: true, name: true } },
        },
      }),
      prisma.complaint.findMany({
        where: { needs_officer: true },
        orderBy: { updated_at: 'desc' },
        take: 100,
        select: {
          id: true,
          complaint_id: true,
          category: true,
          priority: true,
          status: true,
          needs_officer: true,
          department_id: true,
          assigned_officer_id: true,
          updated_at: true,
          department: {
            select: {
              id: true,
              code: true,
              name: true,
              officer_email: true,
              verified_at: true,
            },
          },
          assigned_officer: {
            select: {
              id: true,
              designation: true,
              configured_email: true,
              verified_at: true,
              user: { select: { name: true } },
            },
          },
        },
      }),
      prisma.user.findMany({
        where: { role: { not: 'CITIZEN' } },
        select: { email: true },
      }),
    ]);

    const staffEmailSet = new Set(
      staffUsers
        .map((u) => String(u.email || '').trim().toLowerCase())
        .filter(Boolean)
    );

    return NextResponse.json({
      success: true,
      departments: departments.map((d) => ({
        id: d.id,
        code: d.code,
        name: d.name,
        officer_name: d.officer_name || '',
        officer_email: d.officer_email || '',
        has_staff_account: d.officer_email
          ? staffEmailSet.has(d.officer_email.trim().toLowerCase())
          : false,
        verified_at: d.verified_at ? d.verified_at.toISOString() : null,
        token_expires_at: d.token_expires_at ? d.token_expires_at.toISOString() : null,
        verification_status: computeVerificationState(d.officer_email, d.verified_at),
        updated_by: d.updated_by,
        updated_at: d.updated_at.toISOString(),
      })),
      officers: officers.map((o) => ({
        id: o.id,
        name: o.user?.name || o.designation,
        designation: o.designation,
        department_id: o.department_id,
        department_code: o.department?.code || '',
        department_name: o.department?.name || '',
        configured_email: o.configured_email || '',
        has_staff_account: o.configured_email
          ? staffEmailSet.has(o.configured_email.trim().toLowerCase())
          : false,
        verified_at: o.verified_at ? o.verified_at.toISOString() : null,
        token_expires_at: o.token_expires_at ? o.token_expires_at.toISOString() : null,
        verification_status: computeVerificationState(o.configured_email, o.verified_at),
        updated_at: o.updated_at.toISOString(),
      })),
      needsOfficerComplaints: flaggedComplaints.map((c) => {
        const canSendNow = Boolean(
          (c.assigned_officer?.configured_email && c.assigned_officer?.verified_at) ||
            (c.department?.officer_email && c.department?.verified_at)
        );
        return {
          id: c.id,
          complaint_id: c.complaint_id,
          category: c.category,
          priority: c.priority,
          status: c.status,
          needs_officer: c.needs_officer,
          department_name: c.department?.name || '',
          department_code: c.department?.code || '',
          assigned_officer_name: c.assigned_officer?.user?.name || null,
          can_send_now: canSendNow,
          updated_at: c.updated_at.toISOString(),
        };
      }),
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to load officer contact settings' },
      { status: 500 }
    );
  }
}

const STAFF_OFFICER_ROLES = new Set(['FIELD_OFFICER', 'DEPARTMENT_SUPERVISOR']);

function buildUniqueEmployeeIds(deptCode: string) {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return {
    employeeId: `EMP-${deptCode}-${rand}`,
    badgeNo: `${deptCode}-${rand.slice(0, 4)}`,
  };
}

async function ensureStaffOfficerAccount(params: {
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
  email: string;
  officerName: string;
  departmentId: string;
  departmentCode: string;
  adminUserId: string;
}): Promise<
  | { ok: true; userId: string; action: 'CREATED' | 'LINKED'; needsPasswordSetup: boolean }
  | { ok: false; status: number; error: string }
> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const existingUser = await params.tx.user.findFirst({
    where: {
      OR: [{ email: normalizedEmail }, { email: params.email.trim() }],
    },
    include: { officer: true },
  });

  if (existingUser) {
    if (!STAFF_OFFICER_ROLES.has(existingUser.role)) {
      return {
        ok: false,
        status: 409,
        error: `An account with email ${normalizedEmail} already exists with role "${existingUser.role}" and cannot be converted into a department officer account.`,
      };
    }

    await params.tx.user.update({
      where: { id: existingUser.id },
      data: {
        name: params.officerName || existingUser.name,
        department_id: params.departmentId,
      },
    });

    if (existingUser.officer) {
      await params.tx.officer.update({
        where: { id: existingUser.officer.id },
        data: {
          department_id: params.departmentId,
          configured_email: normalizedEmail,
          updated_by: params.adminUserId,
        },
      });
    } else {
      const { employeeId, badgeNo } = buildUniqueEmployeeIds(params.departmentCode);
      await params.tx.officer.create({
        data: {
          user_id: existingUser.id,
          department_id: params.departmentId,
          designation: `${params.departmentCode} Department Officer`,
          employee_id: employeeId,
          phone: existingUser.phone || '',
          badge_no: badgeNo,
          configured_email: normalizedEmail,
          updated_by: params.adminUserId,
        },
      });
    }

    return {
      ok: true,
      userId: existingUser.id,
      action: 'LINKED',
      needsPasswordSetup: !existingUser.password_hash,
    };
  }

  const createdUser = await params.tx.user.create({
    data: {
      name: params.officerName || normalizedEmail.split('@')[0] || 'Department Officer',
      email: normalizedEmail,
      role: 'FIELD_OFFICER',
      department_id: params.departmentId,
      password_hash: null, // Pending activation until officer sets password
    },
  });

  const roleRow = await params.tx.role.findUnique({ where: { name: 'FIELD_OFFICER' } });
  if (roleRow) {
    await params.tx.userRole.upsert({
      where: { user_id_role_id: { user_id: createdUser.id, role_id: roleRow.id } },
      create: { user_id: createdUser.id, role_id: roleRow.id },
      update: {},
    });
  }

  const { employeeId, badgeNo } = buildUniqueEmployeeIds(params.departmentCode);
  await params.tx.officer.create({
    data: {
      user_id: createdUser.id,
      department_id: params.departmentId,
      designation: `${params.departmentCode} Department Officer`,
      employee_id: employeeId,
      phone: '',
      badge_no: badgeNo,
      configured_email: normalizedEmail,
      updated_by: params.adminUserId,
    },
  });

  return {
    ok: true,
    userId: createdUser.id,
    action: 'CREATED',
    needsPasswordSetup: true,
  };
}

async function handleSaveContact(req: NextRequest) {
  const auth = requireAuth(req);
  if ('response' in auth) return auth.response;
  if (auth.user.role !== 'ADMIN') {
    return NextResponse.json(
      { error: 'Forbidden: Only authorized administrators can update officer contact settings.' },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const targetType = String(body.targetType || 'department').toLowerCase() === 'officer'
    ? 'officer'
    : 'department';
  const action = String(body.action || 'SAVE').toUpperCase();

  if (targetType === 'department') {
    const departmentId = String(body.departmentId || '').trim();
    if (!departmentId) {
      return NextResponse.json({ error: 'departmentId is required.' }, { status: 400 });
    }

    const dept = await prisma.department.findUnique({ where: { id: departmentId } });
    if (!dept) {
      return NextResponse.json({ error: 'Department not found.' }, { status: 404 });
    }

    if (action === 'RESEND_VERIFY') {
      if (!dept.officer_email || !isValidEmailAddress(dept.officer_email)) {
        return NextResponse.json({ error: 'No valid officer email configured for this department.' }, { status: 400 });
      }
      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = sha256Hex(rawToken);
      const expiresAt = new Date(Date.now() + 24 * 3600 * 1000);

      const linkedUser = await prisma.user.findFirst({
        where: { email: dept.officer_email.trim().toLowerCase() },
        select: { password_hash: true },
      });

      await prisma.department.update({
        where: { id: dept.id },
        data: {
          verified_at: null,
          verification_token_hash: tokenHash,
          token_expires_at: expiresAt,
          updated_by: auth.user.id,
        },
      });

      await prisma.auditLog.create({
        data: {
          user_id: auth.user.id,
          actor_type: 'HUMAN',
          action: 'RESEND_OFFICER_VERIFICATION',
          entity_type: 'Department',
          entity_id: dept.id,
          new_values: JSON.stringify({ officer_email: dept.officer_email }),
        },
      });

      const emailRes = await EmailService.sendOfficerVerificationEmail({
        targetType: 'department',
        targetId: dept.id,
        targetLabel: `${dept.name} (${dept.code})`,
        recipientName: dept.officer_name,
        recipientEmail: dept.officer_email,
        rawToken,
        tokenHashPrefix: tokenHash.slice(0, 12),
        needsPasswordSetup: !linkedUser?.password_hash,
      }).catch((e) => ({ status: 'FAILED', provider: 'smtp', error: e?.message || 'Send failed' }));

      return NextResponse.json({
        success: true,
        verification_status: 'UNVERIFIED',
        emailResult: emailRes
          ? { status: emailRes.status, provider: emailRes.provider, error: (emailRes as any).error }
          : null,
      });
    }

    const officerName = body.officerName !== undefined ? String(body.officerName || '').trim() : dept.officer_name || '';
    const rawEmail = body.officerEmail !== undefined ? String(body.officerEmail || '').trim().toLowerCase() : (dept.officer_email || '');

    if (rawEmail && !isValidEmailAddress(rawEmail)) {
      return NextResponse.json({ error: 'Invalid officer email format.' }, { status: 400 });
    }

    const emailChanged = rawEmail !== (dept.officer_email || '').trim().toLowerCase();
    let rawToken = null as string | null;
    let tokenHash = null as string | null;
    let expiresAt = null as Date | null;
    let accountAction: 'CREATED' | 'LINKED' | 'UPDATED' | 'CLEARED' = 'UPDATED';
    let needsPasswordSetup = false;

    if (!rawEmail) {
      accountAction = 'CLEARED';
      await prisma.department.update({
        where: { id: dept.id },
        data: {
          officer_name: officerName || null,
          officer_email: null,
          verified_at: null,
          verification_token_hash: null,
          token_expires_at: null,
          updated_by: auth.user.id,
        },
      });
    } else {
      const accountResult = await prisma.$transaction(async (tx) => {
        const staffRes = await ensureStaffOfficerAccount({
          tx,
          email: rawEmail,
          officerName,
          departmentId: dept.id,
          departmentCode: dept.code,
          adminUserId: auth.user.id,
        });
        if (!staffRes.ok) {
          return staffRes;
        }

        if (emailChanged || !dept.verified_at || staffRes.needsPasswordSetup) {
          rawToken = crypto.randomBytes(32).toString('hex');
          tokenHash = sha256Hex(rawToken);
          expiresAt = new Date(Date.now() + 24 * 3600 * 1000);
          await tx.department.update({
            where: { id: dept.id },
            data: {
              officer_name: officerName || null,
              officer_email: rawEmail,
              verified_at: emailChanged || staffRes.needsPasswordSetup ? null : dept.verified_at,
              verification_token_hash:
                emailChanged || staffRes.needsPasswordSetup
                  ? tokenHash
                  : dept.verification_token_hash || tokenHash,
              token_expires_at:
                emailChanged || staffRes.needsPasswordSetup
                  ? expiresAt
                  : dept.token_expires_at || expiresAt,
              updated_by: auth.user.id,
            },
          });
        } else {
          await tx.department.update({
            where: { id: dept.id },
            data: {
              officer_name: officerName || null,
              updated_by: auth.user.id,
            },
          });
        }

        return staffRes;
      });

      if (!accountResult.ok) {
        return NextResponse.json(
          { error: accountResult.error, accountCreationFailed: true },
          { status: accountResult.status }
        );
      }

      accountAction = accountResult.action;
      needsPasswordSetup = accountResult.needsPasswordSetup;
    }

    await prisma.auditLog.create({
      data: {
        user_id: auth.user.id,
        actor_type: 'HUMAN',
        action: 'UPDATE_OFFICER_CONTACT',
        entity_type: 'Department',
        entity_id: dept.id,
        old_values: JSON.stringify({
          officer_name: dept.officer_name || null,
          officer_email: dept.officer_email || null,
          verified: Boolean(dept.verified_at),
        }),
        new_values: JSON.stringify({
          officer_name: officerName || null,
          officer_email: rawEmail || null,
          account_action: accountAction,
          verified: Boolean(!emailChanged && !needsPasswordSetup && rawEmail && dept.verified_at),
        }),
      },
    });

    let emailRes: any = null;
    if (rawEmail && rawToken && tokenHash && (emailChanged || !dept.verified_at || needsPasswordSetup)) {
      emailRes = await EmailService.sendOfficerVerificationEmail({
        targetType: 'department',
        targetId: dept.id,
        targetLabel: `${dept.name} (${dept.code})`,
        recipientName: officerName,
        recipientEmail: rawEmail,
        rawToken,
        tokenHashPrefix: tokenHash.slice(0, 12),
        needsPasswordSetup,
      }).catch((e) => ({ status: 'FAILED', provider: 'smtp', error: e?.message || 'Send failed' }));
    }

    const updated = await prisma.department.findUnique({ where: { id: dept.id } });
    return NextResponse.json({
      success: true,
      account_action: accountAction,
      needs_password_setup: needsPasswordSetup,
      department: {
        id: updated!.id,
        code: updated!.code,
        name: updated!.name,
        officer_name: updated!.officer_name || '',
        officer_email: updated!.officer_email || '',
        has_staff_account: Boolean(rawEmail),
        verified_at: updated!.verified_at ? updated!.verified_at.toISOString() : null,
        verification_status: computeVerificationState(updated!.officer_email, updated!.verified_at),
      },
      emailResult: emailRes
        ? { status: emailRes.status, provider: emailRes.provider, error: emailRes.error || null }
        : null,
    });
  }

  // Officer contact update
  const officerId = String(body.officerId || '').trim();
  if (!officerId) {
    return NextResponse.json({ error: 'officerId is required.' }, { status: 400 });
  }
  const officer = await prisma.officer.findUnique({
    where: { id: officerId },
    include: { user: { select: { name: true } }, department: { select: { name: true, code: true } } },
  });
  if (!officer) {
    return NextResponse.json({ error: 'Officer not found.' }, { status: 404 });
  }

  if (action === 'RESEND_VERIFY') {
    if (!officer.configured_email || !isValidEmailAddress(officer.configured_email)) {
      return NextResponse.json({ error: 'No valid configured email on this officer.' }, { status: 400 });
    }
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + 24 * 3600 * 1000);
    await prisma.officer.update({
      where: { id: officer.id },
      data: {
        verified_at: null,
        verification_token_hash: tokenHash,
        token_expires_at: expiresAt,
        updated_by: auth.user.id,
      },
    });
    const emailRes = await EmailService.sendOfficerVerificationEmail({
      targetType: 'officer',
      targetId: officer.id,
      targetLabel: `${officer.user?.name || officer.designation} (${officer.department?.code || ''})`,
      recipientName: officer.user?.name || officer.designation,
      recipientEmail: officer.configured_email,
      rawToken,
      tokenHashPrefix: tokenHash.slice(0, 12),
    }).catch(() => null);
    return NextResponse.json({
      success: true,
      verification_status: 'UNVERIFIED',
      emailResult: emailRes ? { status: emailRes.status, provider: emailRes.provider } : null,
    });
  }

  const rawEmail = String(body.configuredEmail ?? '').trim().toLowerCase();
  if (rawEmail && !isValidEmailAddress(rawEmail)) {
    return NextResponse.json({ error: 'Invalid officer email format.' }, { status: 400 });
  }

  const emailChanged = rawEmail !== (officer.configured_email || '').trim().toLowerCase();
  let rawToken: string | null = null;
  let tokenHash: string | null = null;

  if (!rawEmail) {
    await prisma.officer.update({
      where: { id: officer.id },
      data: {
        configured_email: null,
        verified_at: null,
        verification_token_hash: null,
        token_expires_at: null,
        updated_by: auth.user.id,
      },
    });
  } else if (emailChanged || !officer.verified_at) {
    rawToken = crypto.randomBytes(32).toString('hex');
    tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + 24 * 3600 * 1000);
    await prisma.officer.update({
      where: { id: officer.id },
      data: {
        configured_email: rawEmail,
        verified_at: emailChanged ? null : officer.verified_at,
        verification_token_hash: emailChanged ? tokenHash : officer.verification_token_hash || tokenHash,
        token_expires_at: emailChanged ? expiresAt : officer.token_expires_at || expiresAt,
        updated_by: auth.user.id,
      },
    });
  }

  await prisma.auditLog.create({
    data: {
      user_id: auth.user.id,
      actor_type: 'HUMAN',
      action: 'UPDATE_OFFICER_CONTACT',
      entity_type: 'Officer',
      entity_id: officer.id,
      old_values: JSON.stringify({
        configured_email: officer.configured_email || null,
        verified: Boolean(officer.verified_at),
      }),
      new_values: JSON.stringify({
        configured_email: rawEmail || null,
        verified: Boolean(!emailChanged && rawEmail && officer.verified_at),
      }),
    },
  });

  let emailRes: any = null;
  if (rawEmail && rawToken && tokenHash && (emailChanged || !officer.verified_at)) {
    emailRes = await EmailService.sendOfficerVerificationEmail({
      targetType: 'officer',
      targetId: officer.id,
      targetLabel: `${officer.user?.name || officer.designation} (${officer.department?.code || ''})`,
      recipientName: officer.user?.name || officer.designation,
      recipientEmail: rawEmail,
      rawToken,
      tokenHashPrefix: tokenHash.slice(0, 12),
    }).catch(() => null);
  }

  const updated = await prisma.officer.findUnique({ where: { id: officer.id } });
  return NextResponse.json({
    success: true,
    officer: {
      id: updated!.id,
      configured_email: updated!.configured_email || '',
      verified_at: updated!.verified_at ? updated!.verified_at.toISOString() : null,
      verification_status: computeVerificationState(updated!.configured_email, updated!.verified_at),
    },
    emailResult: emailRes ? { status: emailRes.status, provider: emailRes.provider } : null,
  });
}

export async function PUT(req: NextRequest) {
  try {
    return await handleSaveContact(req);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to update officer contact settings' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    return await handleSaveContact(req);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to update officer contact settings' },
      { status: 500 }
    );
  }
}
