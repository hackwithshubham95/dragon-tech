'use client';

import { useMemo, useState } from 'react';
import { CheckCircle2, ClipboardPen, Copy, Inbox, Printer } from 'lucide-react';
import { apiSend, type Grievance } from '@/lib/ui-api';
import { CATEGORIES, useI18n } from '@/lib/i18n';
import { useAuth } from '@/context/AuthContext';
import { useMeta } from '@/context/MetaContext';
import { Button, Card, ErrorNote, Field, Input, Select, Textarea } from '@/components/ui';
import { CaseRow } from '@/components/cases';
import { fmtDate } from '@/lib/ui-helpers';
import AdminShell from '@/components/AdminShell';
import { AccessGate, PageHead, QueueState, useCases } from './shared';

const CATEGORY_DEPT: Record<string, string> = {
  water: 'WTR',
  drainage: 'SAN',
  road: 'PWD',
  streetlight: 'ELE',
  garbage: 'SWM',
  stray: 'SWM',
  encroachment: 'PWD',
  property_tax: 'SWM',
  health: 'SAN',
  garden: 'PWD',
  other: 'SWM',
};

export default function ClerkDeskView() {
  const { t, lang } = useI18n();
  const { profile } = useAuth();
  const meta = useMeta();
  const { rows, loading, err, reload } = useCases({ limit: 40 });

  const [form, setForm] = useState({
    citizen_name: '',
    citizen_phone: '',
    channel: 'walk_in',
    category: 'road',
    ward_id: '',
    title: '',
    description: '',
    location_text: '',
    priority: 'medium',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<Grievance | null>(null);

  const today = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return rows.filter((g) => new Date(g.created_at).getTime() >= start.getTime());
  }, [rows]);

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (form.citizen_name.trim().length < 3) return setError('Citizen name is required.');
    if (!/^[0-9+\-\s]{10,15}$/.test(form.citizen_phone)) return setError('Enter a valid 10-digit mobile number.');
    if (form.title.trim().length < 6) return setError('Title must be at least 6 characters.');
    if (!form.ward_id) return setError('Select a ward.');

    setBusy(true);
    try {
      const dept = meta.departments.find((d) => d.code === (CATEGORY_DEPT[form.category] || 'SWM'));
      const g = await apiSend<Grievance>('grievances', 'POST', {
        ...form,
        ward_id: form.ward_id,
        department_id: dept?.id,
        citizen_user_id: null,
        actor_role: 'clerk',
        actor_name: profile?.full_name || 'Clerk',
      });
      setReceipt(g);
      setForm({
        citizen_name: '',
        citizen_phone: '',
        channel: 'walk_in',
        category: 'road',
        ward_id: '',
        title: '',
        description: '',
        location_text: '',
        priority: 'medium',
      });
      reload();
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : t('error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell>
      <AccessGate module="clerk">
        <PageHead title={t('clerkTitle')} subtitle={t('clerkSub')} icon={<ClipboardPen className="w-5 h-5" />} onRefresh={reload} loading={loading} />

        <div className="grid lg:grid-cols-[1.1fr_1fr] gap-6">
          <Card className="p-5 sm:p-6">
            <h2 className="font-display text-xl mb-4">{t('navNew')}</h2>
            <form onSubmit={submit} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label={t('citizenName')} required>
                  <Input value={form.citizen_name} onChange={(e) => set('citizen_name', e.target.value)} placeholder="Ramesh Jadhav" />
                </Field>
                <Field label={t('phone')} required>
                  <Input value={form.citizen_phone} onChange={(e) => set('citizen_phone', e.target.value)} placeholder="9890012345" />
                </Field>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <Field label={t('channel')}>
                  <Select value={form.channel} onChange={(e) => set('channel', e.target.value)}>
                    <option value="walk_in">Walk-in counter</option>
                    <option value="phone">Phone call</option>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="letter">Written letter</option>
                    <option value="camp">Ward camp</option>
                  </Select>
                </Field>
                <Field label={t('category')}>
                  <Select value={form.category} onChange={(e) => set('category', e.target.value)}>
                    {CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label[lang === 'mr' ? 1 : lang === 'hi' ? 2 : 0]}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <Field label={t('titleLabel')} required>
                <Input value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Street light not working on Market Road" />
              </Field>
              <Field label={t('descLabel')}>
                <Textarea value={form.description} onChange={(e) => set('description', e.target.value)} />
              </Field>

              <div className="grid sm:grid-cols-2 gap-4">
                <Field label={t('ward')} required>
                  <Select value={form.ward_id} onChange={(e) => set('ward_id', e.target.value)}>
                    <option value="">{t('selectWard')}</option>
                    {meta.wards.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} · {w[`name_${lang}` as 'name_en']}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('priority')}>
                  <Select value={form.priority} onChange={(e) => set('priority', e.target.value)}>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </Select>
                </Field>
              </div>

              <Field label={t('addressLabel')}>
                <Input value={form.location_text} onChange={(e) => set('location_text', e.target.value)} placeholder="Market Road, near SBI" />
              </Field>

              {error && <ErrorNote message={error} />}

              <Button type="submit" size="lg" loading={busy} className="w-full">
                <Printer className="w-4 h-4" /> Register &amp; print token
              </Button>
            </form>
          </Card>

          <div className="space-y-5">
            {receipt && (
              <Card className="p-5 border-2 border-dashed border-brand/40 bg-brand-50">
                <div className="flex items-center gap-2 text-brand">
                  <CheckCircle2 className="w-5 h-5" />
                  <p className="font-display text-lg">{t('submitted')}</p>
                </div>
                <p className="font-mono font-bold text-2xl text-brand mt-2 tracking-wide">{receipt.token}</p>
                <p className="text-[13px] text-brand/80 mt-1">{receipt.title}</p>
                <p className="text-[12px] text-brand/70 mt-2">
                  {t('slaPromise')}: <span className="font-bold">{fmtDate(receipt.due_at)}</span>
                </p>
                <button
                  onClick={() => navigator.clipboard?.writeText(receipt.token)}
                  className="mt-3 inline-flex items-center gap-1.5 text-[12px] font-bold text-brand hover:underline"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy token for the citizen
                </button>
              </Card>
            )}

            <div>
              <h2 className="font-display text-xl mb-3">
                {t('todayIntake')} <span className="text-muted text-base">({today.length})</span>
              </h2>
              <QueueState
                loading={loading}
                err={err}
                empty={today.length === 0}
                onRetry={reload}
                emptyIcon={<Inbox className="w-7 h-7" />}
                emptyTitle={t('noData')}
                emptyHint="Registrations made today will appear here."
              >
                <div className="space-y-3">
                  {today.slice(0, 8).map((g, i) => (
                    <CaseRow key={g.id} g={g} to={`/admin/case/${g.id}`} index={i} />
                  ))}
                </div>
              </QueueState>
            </div>
          </div>
        </div>
      </AccessGate>
    </AdminShell>
  );
}
