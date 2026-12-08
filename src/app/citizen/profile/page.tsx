'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Mail, ShieldCheck, UserRound } from 'lucide-react';
import CitizenShell from '@/components/CitizenShell';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/lib/i18n-ui';
import { Button, Card, Field, Input } from '@/components/ui';
import LanguageSwitcher from '@/components/LanguageSwitcher';

export default function CitizenProfilePage() {
  const { t } = useI18n();
  const { user, logout } = useAuth();
  const router = useRouter();

  const [name, setName] = useState(user?.name || 'Ramesh Patil');
  const [phone, setPhone] = useState(user?.phone || '+91 98220 11001');
  const [ok, setOk] = useState(false);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    setOk(true);
    setTimeout(() => setOk(false), 2500);
  };

  return (
    <CitizenShell>
      <div className="max-w-2xl mx-auto space-y-5">
        <div>
          <h1 className="font-display text-[30px] leading-tight">{t('navProfile')}</h1>
          <p className="text-sm text-muted mt-1">Keep your contact details and preferred language updated so officers can reach you.</p>
        </div>

        <Card className="p-5 sm:p-6">
          <div className="flex items-center gap-4 pb-5 mb-5 border-b border-line">
            <span className="w-14 h-14 rounded-2xl bg-brand text-white grid place-items-center font-display text-2xl">
              {(user?.name || 'C').slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="font-display text-xl truncate">{user?.name || 'Ramesh Patil'}</p>
              <p className="text-[13px] text-muted inline-flex items-center gap-1.5 truncate">
                <Mail className="w-3.5 h-3.5" /> {user?.email || 'citizen@jansahayak.gov.in'}
              </p>
            </div>
            <span className="ml-auto inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-brand bg-brand-50 border border-[#C6E0D9] px-2.5 py-1 rounded-lg shrink-0">
              <ShieldCheck className="w-3.5 h-3.5" /> {t('citizenPortal')}
            </span>
          </div>

          <form onSubmit={save} className="space-y-4">
            <Field label={t('fullName')} required>
              <Input value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
            <Field label={t('phone')}>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="9822011001" />
            </Field>
            <Field label={t('language')}>
              <LanguageSwitcher />
            </Field>

            {ok && (
              <div className="rounded-xl border border-[#BCDCC7] bg-ok-50 text-[#1F5E3A] px-4 py-3 text-sm font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" /> Saved preferences
              </div>
            )}

            <div className="flex gap-3 pt-2">
              <Button type="submit">
                <UserRound className="w-4 h-4" /> {t('save')}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="text-danger border-[#EFC6BE]"
                onClick={() => {
                  logout();
                  router.push('/login');
                }}
              >
                {t('logout')}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </CitizenShell>
  );
}
