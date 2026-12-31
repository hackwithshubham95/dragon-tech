// JanSahayak AI - DB-Backed 2-Step Email OTP Challenge Service
// Zero-migration PostgreSQL table (auto-created/upgraded idempotently).
// Stores ONLY HMAC-SHA256 hashes of OTP codes — never plaintext OTPs or plaintext passwords.
// Supports both:
//   (a) 2-Step Sign-In (existing Citizen & Admin accounts, password checked first)
//   (b) Verified Citizen Registration (full profile saved with scrypt password hash,
//       created in public.users ONLY after email OTP verification succeeds)

import crypto from 'crypto';
import { prisma } from '@/lib/prisma';

export const OTP_TTL_MINUTES = 10;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_MAX_ATTEMPTS = 5;

export type OtpPortal = 'citizen' | 'admin';

export interface SignupPayload {
  name: string;
  phone: string;
  password_hash: string;
  language?: string;
}

const globalForOtp = globalThis as unknown as {
  __jansahayakOtpTableReadyV2?: Promise<void>;
  __jansahayakDevOtpSecret?: string;
};

function getOtpSecret(): string {
  const configured = (process.env.SESSION_SECRET || '').trim();
  if (configured.length >= 16) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET environment variable is required in production.');
  }
  if (!globalForOtp.__jansahayakDevOtpSecret) {
    globalForOtp.__jansahayakDevOtpSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalForOtp.__jansahayakDevOtpSecret;
}

function hashOtp(email: string, portal: OtpPortal, nonce: string, otpCode: string): string {
  return crypto
    .createHmac('sha256', getOtpSecret())
    .update(`${email.toLowerCase()}|${portal}|${nonce}|${otpCode}`)
    .digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  try {
    const ab = Buffer.from(a, 'hex');
    const bb = Buffer.from(b, 'hex');
    if (ab.length !== bb.length) return false;
    return crypto.timingSafeEqual(ab, bb);
  } catch {
    return false;
  }
}

export async function ensureOtpTable(): Promise<void> {
  if (!globalForOtp.__jansahayakOtpTableReadyV2) {
    globalForOtp.__jansahayakOtpTableReadyV2 = (async () => {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS login_otp_challenges (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL,
          portal TEXT NOT NULL,
          user_id TEXT NOT NULL,
          nonce TEXT NOT NULL,
          otp_hash TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          signup_payload TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          expires_at TIMESTAMPTZ NOT NULL,
          used_at TIMESTAMPTZ
        )
      `);
      await prisma.$executeRawUnsafe(`
        ALTER TABLE login_otp_challenges
        ADD COLUMN IF NOT EXISTS signup_payload TEXT
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS idx_login_otp_email_portal_created
        ON login_otp_challenges (email, portal, created_at DESC)
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS user_otp_verifications (
          user_id TEXT NOT NULL,
          email TEXT NOT NULL,
          first_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (user_id, email)
        )
      `);
    })().catch((err) => {
      globalForOtp.__jansahayakOtpTableReadyV2 = undefined;
      throw err;
    });
  }
  await globalForOtp.__jansahayakOtpTableReadyV2;
}

export function generateOtpCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export async function issueOtpChallenge(params: {
  email: string;
  portal: OtpPortal;
  userId: string;
  signupPayload?: SignupPayload | null;
}): Promise<
  | { ok: true; id: string; otpCode: string; expiresAt: Date }
  | { ok: false; retryAfterSeconds: number }
> {
  await ensureOtpTable();

  const normalizedEmail = params.email.trim().toLowerCase();

  const recent = await prisma.$queryRaw<Array<{ created_at: Date }>>`
    SELECT created_at
    FROM login_otp_challenges
    WHERE email = ${normalizedEmail}
      AND portal = ${params.portal}
    ORDER BY created_at DESC
    LIMIT 1
  `;

  if (recent.length > 0) {
    const elapsedSec = Math.floor((Date.now() - new Date(recent[0].created_at).getTime()) / 1000);
    if (elapsedSec < OTP_RESEND_COOLDOWN_SECONDS) {
      return {
        ok: false,
        retryAfterSeconds: Math.max(1, OTP_RESEND_COOLDOWN_SECONDS - elapsedSec),
      };
    }
  }

  // Invalidate any previous unused OTPs for this email & portal
  await prisma.$executeRaw`
    UPDATE login_otp_challenges
    SET used_at = NOW()
    WHERE email = ${normalizedEmail}
      AND portal = ${params.portal}
      AND used_at IS NULL
  `;

  const id = crypto.randomUUID();
  const nonce = crypto.randomBytes(16).toString('hex');
  const otpCode = generateOtpCode();
  const otpHash = hashOtp(normalizedEmail, params.portal, nonce, otpCode);
  const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);
  const serializedSignup = params.signupPayload ? JSON.stringify(params.signupPayload) : null;

  await prisma.$executeRaw`
    INSERT INTO login_otp_challenges (id, email, portal, user_id, nonce, otp_hash, attempts, signup_payload, expires_at)
    VALUES (${id}, ${normalizedEmail}, ${params.portal}, ${params.userId}, ${nonce}, ${otpHash}, 0, ${serializedSignup}, ${expiresAt})
  `;

  return { ok: true, id, otpCode, expiresAt };
}

export async function invalidateOtpChallenge(id: string): Promise<void> {
  try {
    await ensureOtpTable();
    await prisma.$executeRaw`
      UPDATE login_otp_challenges
      SET used_at = NOW()
      WHERE id = ${id} AND used_at IS NULL
    `;
  } catch {
    // non-fatal cleanup
  }
}

export async function verifyAndConsumeOtp(params: {
  email: string;
  portal: OtpPortal;
  otpCode: string;
}): Promise<
  | { ok: true; userId: string; signupPayload: SignupPayload | null }
  | { ok: false; status: number; error: string }
> {
  await ensureOtpTable();

  const normalizedEmail = params.email.trim().toLowerCase();
  const cleanedCode = params.otpCode.trim();

  if (!/^\d{6}$/.test(cleanedCode)) {
    return { ok: false, status: 400, error: 'Please enter the 6-digit numeric OTP code.' };
  }

  const rows = await prisma.$queryRaw<
    Array<{
      id: string;
      user_id: string;
      nonce: string;
      otp_hash: string;
      attempts: number;
      signup_payload: string | null;
      expires_at: Date;
      used_at: Date | null;
    }>
  >`
    SELECT id, user_id, nonce, otp_hash, attempts, signup_payload, expires_at, used_at
    FROM login_otp_challenges
    WHERE email = ${normalizedEmail}
      AND portal = ${params.portal}
    ORDER BY created_at DESC
    LIMIT 1
  `;

  if (rows.length === 0) {
    return { ok: false, status: 401, error: 'No active OTP found for this email. Please request a new OTP.' };
  }

  const challenge = rows[0];
  if (challenge.used_at) {
    return { ok: false, status: 401, error: 'This OTP has already been used or invalidated. Request a new OTP.' };
  }
  if (new Date(challenge.expires_at).getTime() <= Date.now()) {
    return { ok: false, status: 401, error: 'This OTP has expired. Please request a new OTP.' };
  }
  if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
    return {
      ok: false,
      status: 429,
      error: 'Too many invalid attempts. Please request a new OTP.',
    };
  }

  const expectedHash = hashOtp(normalizedEmail, params.portal, challenge.nonce, cleanedCode);
  const matches = timingSafeHexEqual(expectedHash, challenge.otp_hash);

  if (!matches) {
    const nextAttempts = challenge.attempts + 1;
    await prisma.$executeRaw`
      UPDATE login_otp_challenges
      SET attempts = ${nextAttempts},
          used_at = CASE WHEN ${nextAttempts} >= ${OTP_MAX_ATTEMPTS} THEN NOW() ELSE used_at END
      WHERE id = ${challenge.id}
    `;
    const left = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
    return {
      ok: false,
      status: left === 0 ? 429 : 401,
      error:
        left === 0
          ? 'Too many incorrect attempts. This OTP is locked — please request a new code.'
          : `Incorrect OTP code. ${left} attempt${left === 1 ? '' : 's'} remaining.`,
    };
  }

  const consumed = await prisma.$executeRaw`
    UPDATE login_otp_challenges
    SET used_at = NOW()
    WHERE id = ${challenge.id}
      AND used_at IS NULL
      AND expires_at > NOW()
      AND attempts < ${OTP_MAX_ATTEMPTS}
  `;

  if (consumed !== 1) {
    return { ok: false, status: 401, error: 'This OTP is no longer valid. Please request a new OTP.' };
  }

  let signupPayload: SignupPayload | null = null;
  if (challenge.signup_payload) {
    try {
      signupPayload = JSON.parse(challenge.signup_payload) as SignupPayload;
    } catch {
      signupPayload = null;
    }
  }

  return { ok: true, userId: challenge.user_id, signupPayload };
}

/**
 * Returns true if this user account + email has already completed one-time OTP verification
 * (either during citizen signup or on their first-time sign-in).
 */
export async function hasUserCompletedFirstOtp(userId: string, email: string): Promise<boolean> {
  if (!userId || !email) return false;
  await ensureOtpTable();
  const normalizedEmail = email.trim().toLowerCase();
  const rows = await prisma.$queryRaw<Array<{ user_id: string }>>`
    SELECT user_id
    FROM user_otp_verifications
    WHERE user_id = ${userId}
      AND email = ${normalizedEmail}
    LIMIT 1
  `;
  return rows.length > 0;
}

/**
 * Records durably that this user account + email completed its one-time OTP check,
 * so subsequent regular logins authenticate with password only (no OTP).
 */
export async function markUserOtpVerified(userId: string, email: string): Promise<void> {
  if (!userId || !email) return;
  await ensureOtpTable();
  const normalizedEmail = email.trim().toLowerCase();
  await prisma.$executeRaw`
    INSERT INTO user_otp_verifications (user_id, email, first_verified_at)
    VALUES (${userId}, ${normalizedEmail}, NOW())
    ON CONFLICT (user_id, email) DO NOTHING
  `;
}
