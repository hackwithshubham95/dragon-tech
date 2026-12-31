import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import CitizenHomeView from '@/components/pages/CitizenHomeView';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  const token = cookies().get(SESSION_COOKIE_NAME)?.value;
  const user = verifySessionToken(token);

  if (!user) {
    redirect('/login');
  }

  return <CitizenHomeView />;
}
