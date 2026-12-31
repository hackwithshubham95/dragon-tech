'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Mail, ShieldCheck, UserRound } from 'lucide-react';
import { apiSend } from '@/lib/ui-api';
import { useAuth } from '@/context/AuthContext';
import { useMeta } from '@/context/MetaContext';
import { useI18n } from '@/lib/i18n';
import { Button, Card, ErrorNote, Field, Input, Select } from '@/components/ui';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import CitizenShell from '@/components/CitizenShell';

export default function CitizenProfileView() {
  const { t, lang } = useI18n();
  const { profile, refreshProfile, signOut } = useAuth();
  const meta = useMeta();

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [wardId, setWardId] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState(false);

  useEffect(() => {
    if (profile) {
      setName(profile.full_name || '');
      setPhone(profile.phone || '');
      setWardId(profile.ward_id || '');
    }
  }, [profile]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    if (phone && !/^[0-9+\-\s]{10,15}$/.test(phone)) {
      setErr('Enter a valid 10-digit mobile number.');
      return;
    }
    setBusy(true);
    setErr('');
    setOk(false);
    try {
      await apiSend('profiles', 'PUT', {
        user_id: profile.user_id,
        full_name: name.trim(),
        phone: phone.trim(),
        ward_id: wardId || null,
        lang,
      });
      await refreshProfile();
      setOk(true);
      setTimeout(() => setOk(false), 2500);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : t('error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <CitizenShell>
      <div className="max-w-2xl mx-auto space-y-5">
        <div>
          <h1 className="font-display text-[30px] leading-tight">{t('navProfile')}</h1>
          <p className="text-sm text-muted mt-1">Keep your ward and mobile number updated so officers can reach you.</p>
        </div>

        <Card className="p-5 sm:p-6">
          <div className="flex items-center gap-4 pb-5 mb-5 border-b border-line">
            <span className="w-14 h-14 rounded-2xl bg-brand text-white grid place-items-center font-display text-2xl">
              {(profile?.full_name || 'C').slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="font-display text-xl truncate">{profile?.full_name}</p>
              <p className="text-[13px] text-muted inline-flex items-center gap-1.5 truncate">
                <Mail className="w-3.5 h-3.5" /> {profile?.email}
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
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="9890012345" />
            </Field>
            <Field label={t('ward')}>
              <Select value={wardId} onChange={(e) => setWardId(e.target.value)}>
                <option value="">{t('selectWard')}</option>
                {meta.wards.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} · {w[`name_${lang}` as 'name_en']}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('language')}>
              <LanguageSwitcher />
            </Field>

            {err && <ErrorNote message={err} />}
            {ok && (
              <div className="rounded-xl border border-[#BCDCC7] bg-ok-50 text-[#1F5E3A] px-4 py-3 text-sm font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" /> Saved
              </div>
            )}

            <div className="flex gap-3 pt-2">
              <Button type="submit" loading={busy}>
                <UserRound className="w-4 h-4" /> {t('save')}
              </Button>
              <Button type="button" variant="outline" className="text-danger border-[#EFC6BE]" onClick={() => void signOut()}>
                {t('logout')}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </CitizenShell>
  );
}
