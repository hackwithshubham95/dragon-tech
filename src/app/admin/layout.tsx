import type { ReactNode } from 'react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/server-auth';
import {
  canAccess,
  defaultDashboardForDesignation,
  mapRoleToDesignation,
  moduleIdForPathname,
} from '@/lib/roles';

export const dynamic = 'force-dynamic';

export default function AdminLayout({ children }: { children: ReactNode }) {
  const token = cookies().get(SESSION_COOKIE_NAME)?.value;
  const user = verifySessionToken(token);

  if (!user) {
    redirect('/login');
  }
  if (user.role === 'CITIZEN') {
    redirect('/');
  }

  const pathname = headers().get('x-pathname') || '';
  const mod = moduleIdForPathname(pathname);
  const designation = mapRoleToDesignation(user.role);

  if (mod && !canAccess(designation, mod)) {
    redirect(defaultDashboardForDesignation(designation));
  }

  return <>{children}</>;
}
