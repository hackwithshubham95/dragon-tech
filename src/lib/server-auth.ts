// JanSahayak AI - Server-Side Signed Session Verification, Password Hashing & RBAC Guards
// Signs and verifies session cookies with HMAC-SHA256 so privileged API routes
// never rely on client-supplied role headers.

import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { hasPermission, PermissionAction, UserRole } from './permissions';

export interface ServerSessionUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  phone?: string | null;
  department_id?: string | null;
  officer_id?: string | null;
  exp?: number;
}

export interface EnvJudgeAccount {
  email: string;
  password: string;
  role: UserRole;
  name: string;
  phone?: string;
}

export const SESSION_COOKIE_NAME = 'jansahayak_session';
export const DISPLAY_COOKIE_NAME = 'jansahayak_user';

const VALID_ROLES: UserRole[] = [
  'CITIZEN',
  'CFC_CLERK',
  'GRIEVANCE_DESK_OPERATOR',
  'DEPARTMENT_SUPERVISOR',
  'FIELD_OFFICER',
  'SENIOR_OFFICER',
  'ADMIN',
  'AUDITOR',
];

const globalForAuth = globalThis as unknown as {
  __jansahayakDevSessionSecret?: string;
};

/**
 * DEMO_MODE is strictly OFF by default.
 * Enables automatic citizen cookie issuance, one-click role switching, and seeded demo shortcuts ONLY when DEMO_MODE=true.
 */
export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === 'true';
}

function getSecret(): string {
  const configured = (process.env.SESSION_SECRET || '').trim();
  if (configured.length >= 16) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET environment variable is required in production (minimum 16 characters).');
  }
  if (!globalForAuth.__jansahayakDevSessionSecret) {
    globalForAuth.__jansahayakDevSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalForAuth.__jansahayakDevSessionSecret;
}

function timingSafeTextEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

/**
 * Hashes a plaintext password with a random 16-byte salt using Node crypto.scryptSync.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/**
 * Verifies a password against a stored scrypt hash.
 * Legacy plaintext demo values are rejected unless explicitly opted-in under DEMO_MODE=true.
 */
export function verifyPassword(
  password: string,
  storedHash: string | null | undefined,
  options?: { allowLegacyPlaintext?: boolean }
): boolean {
  if (!password || !storedHash) return false;

  if (storedHash.startsWith('scrypt$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 3) return false;
    const [, salt, hexHash] = parts;
    if (!salt || !hexHash) return false;
    try {
      const expectedBuf = Buffer.from(hexHash, 'hex');
      const actualBuf = crypto.scryptSync(password, salt, 64);
      if (expectedBuf.length !== actualBuf.length) return false;
      return crypto.timingSafeEqual(expectedBuf, actualBuf);
    } catch {
      return false;
    }
  }

  if (options?.allowLegacyPlaintext && isDemoMode()) {
    return timingSafeTextEqual(password, storedHash);
  }

  return false;
}

/**
 * Loads judge/evaluator accounts strictly from environment variables (never hardcoded).
 * Supports JUDGE_ACCOUNTS_JSON, JUDGE_EMAIL/JUDGE_PASSWORD, and role-specific JUDGE_<ROLE>_EMAIL/PASSWORD vars.
 */
export function getConfiguredJudgeAccounts(): EnvJudgeAccount[] {
  const accounts: EnvJudgeAccount[] = [];

  const jsonRaw = (process.env.JUDGE_ACCOUNTS_JSON || '').trim();
  if (jsonRaw) {
    try {
      const parsed = JSON.parse(jsonRaw);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of list) {
        if (item?.email && item?.password) {
          const role = VALID_ROLES.includes(String(item.role || '').toUpperCase() as UserRole)
            ? (String(item.role).toUpperCase() as UserRole)
            : 'ADMIN';
          accounts.push({
            email: String(item.email).trim().toLowerCase(),
            password: String(item.password),
            role,
            name: String(item.name || `Judge (${role})`).trim(),
            phone: item.phone ? String(item.phone).trim() : undefined,
          });
        }
      }
    } catch {
      console.warn('Invalid JUDGE_ACCOUNTS_JSON configuration ignored.');
    }
  }

  const singleEmail = (process.env.JUDGE_EMAIL || '').trim().toLowerCase();
  const singlePass = process.env.JUDGE_PASSWORD || '';
  if (singleEmail && singlePass) {
    const rawRole = String(process.env.JUDGE_ROLE || 'ADMIN').trim().toUpperCase() as UserRole;
    const role = VALID_ROLES.includes(rawRole) ? rawRole : 'ADMIN';
    accounts.push({
      email: singleEmail,
      password: singlePass,
      role,
      name: (process.env.JUDGE_NAME || `Evaluator (${role})`).trim(),
    });
  }

  const roleEnvPairs: Array<[string, UserRole, string]> = [
    ['CITIZEN', 'CITIZEN', 'Judge Citizen'],
    ['CLERK', 'CFC_CLERK', 'Judge CFC Clerk'],
    ['DESK', 'GRIEVANCE_DESK_OPERATOR', 'Judge Desk Operator'],
    ['SUPERVISOR', 'DEPARTMENT_SUPERVISOR', 'Judge Dept Supervisor'],
    ['FIELD', 'FIELD_OFFICER', 'Judge Field Officer'],
    ['SENIOR', 'SENIOR_OFFICER', 'Judge Senior Officer'],
    ['ADMIN', 'ADMIN', 'Judge Administrator'],
    ['AUDITOR', 'AUDITOR', 'Judge Auditor'],
  ];

  for (const [prefix, role, defaultName] of roleEnvPairs) {
    const email = (process.env[`JUDGE_${prefix}_EMAIL`] || '').trim().toLowerCase();
    const password = process.env[`JUDGE_${prefix}_PASSWORD`] || '';
    if (email && password) {
      accounts.push({
        email,
        password,
        role,
        name: (process.env[`JUDGE_${prefix}_NAME`] || defaultName).trim(),
      });
    }
  }

  return accounts;
}

export function matchConfiguredJudgeAccount(identifier: string, password: string): EnvJudgeAccount | null {
  const normalized = (identifier || '').trim().toLowerCase();
  if (!normalized || !password) return null;
  const judges = getConfiguredJudgeAccounts();
  for (const j of judges) {
    if (j.email !== normalized) continue;
    const matched = j.password.startsWith('scrypt$')
      ? verifyPassword(password, j.password)
      : timingSafeTextEqual(password, j.password);
    if (matched) return j;
  }
  return null;
}

export function signSessionToken(payload: ServerSessionUser): string {
  const data: ServerSessionUser = {
    ...payload,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
  };
  const encoded = Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): ServerSessionUser | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;

  try {
    const expectedSig = crypto.createHmac('sha256', getSecret()).update(encoded).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as ServerSessionUser;
    if (parsed.exp && Date.now() > parsed.exp) {
      return null;
    }
    if (!parsed.id || !VALID_ROLES.includes(parsed.role)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getAuthenticatedUser(req: NextRequest): ServerSessionUser | null {
  const signedCookie = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const verified = verifySessionToken(signedCookie);
  if (verified) return verified;
  return null;
}

export function isStaffRole(role: string | undefined | null): boolean {
  return Boolean(role && role !== 'CITIZEN' && VALID_ROLES.includes(role as UserRole));
}

export function isReadOnlyStaffRole(role: string | undefined | null): boolean {
  return role === 'AUDITOR';
}

export function isMutableStaffRole(role: string | undefined | null): boolean {
  return isStaffRole(role) && !isReadOnlyStaffRole(role);
}

export function requireAuth(
  req: NextRequest
): { user: ServerSessionUser } | { response: NextResponse } {
  const user = getAuthenticatedUser(req);
  if (!user) {
    return {
      response: NextResponse.json({ error: 'Authentication required.' }, { status: 401 }),
    };
  }
  return { user };
}

export function requireStaff(
  req: NextRequest
): { user: ServerSessionUser } | { response: NextResponse } {
  const auth = requireAuth(req);
  if ('response' in auth) return auth;
  if (!isStaffRole(auth.user.role)) {
    return {
      response: NextResponse.json(
        { error: 'Forbidden: Municipal staff authorization required.' },
        { status: 403 }
      ),
    };
  }
  return auth;
}

export function requireMutableStaff(
  req: NextRequest
): { user: ServerSessionUser } | { response: NextResponse } {
  const auth = requireStaff(req);
  if ('response' in auth) return auth;
  if (isReadOnlyStaffRole(auth.user.role)) {
    return {
      response: NextResponse.json(
        { error: `Forbidden: Role '${auth.user.role}' is read-only and cannot modify records.` },
        { status: 403 }
      ),
    };
  }
  return auth;
}

export function requireRoles(
  req: NextRequest,
  allowedRoles: UserRole[]
): { user: ServerSessionUser } | { response: NextResponse } {
  const auth = requireAuth(req);
  if ('response' in auth) return auth;
  if (!allowedRoles.includes(auth.user.role)) {
    return {
      response: NextResponse.json(
        { error: `Forbidden: Requires role ${allowedRoles.join(' or ')}.` },
        { status: 403 }
      ),
    };
  }
  return auth;
}

export function requirePermission(
  req: NextRequest,
  action: PermissionAction
): { user: ServerSessionUser } | { response: NextResponse } {
  const auth = requireAuth(req);
  if ('response' in auth) return auth;
  if (!hasPermission(auth.user.role, action)) {
    return {
      response: NextResponse.json(
        { error: `Forbidden: Role '${auth.user.role}' lacks permission '${action}'.` },
        { status: 403 }
      ),
    };
  }
  return auth;
}

export function setAuthCookies(response: NextResponse, user: ServerSessionUser) {
  const signed = signSessionToken(user);
  response.cookies.set(SESSION_COOKIE_NAME, signed, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });

  // Display cookie for UI hydration (does not grant server privileges)
  response.cookies.set(DISPLAY_COOKIE_NAME, JSON.stringify(user), {
    httpOnly: false,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });
}

export function clearAuthCookies(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  response.cookies.set(DISPLAY_COOKIE_NAME, '', {
    httpOnly: false,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
}
