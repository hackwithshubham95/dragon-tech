// JanSahayak AI - Server-Side Signed Session Verification
// Signs and verifies session cookies with HMAC-SHA256 so privileged API routes
// never rely on client-supplied role headers.

import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { UserRole } from './permissions';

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

export const SESSION_COOKIE_NAME = 'jansahayak_session';
export const DISPLAY_COOKIE_NAME = 'jansahayak_user';

function getSecret(): string {
  return process.env.SESSION_SECRET || 'jansahayak-dev-secret-change-in-production';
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
