'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, FileSearch, IndianRupee, Ruler, Undo2 } from 'lucide-react';
import { apiGet, apiSend, type Grievance, type Inspection } from '@/lib/ui-api';
import { useI18n } from '@/lib/i18n';
import { useAuth } from '@/context/AuthContext';
import { Badge, Button, Card, ErrorNote, Field, Input, Modal, SkeletonRows, Textarea } from '@/components/ui';
import { fmtMoney, timeAgo } from '@/lib/ui-helpers';
import AdminShell from '@/components/AdminShell';
import { AccessGate, PageHead } from './shared';

export default function EstimateReviewView() {
  const { t, lang } = useI18n();
  const { profile } = useAuth();
  const [items, setItems] = useState<Inspection[]>([]);
  const [cases, setCases] = useState<Record<string, Grievance>>({});
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const [active, setActive] = useState<Inspection | null>(null);
  const [decision, setDecision] = useState<'recommended' | 'revise'>('recommended');
  const [amount, setAmount] = useState('');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [ins, gs] = await Promise.all([
        apiGet<Inspection[]>('inspections', { status: 'submitted' }),
        apiGet<Grievance[]>('grievances', { limit: 300 }),
      ]);
      setItems(ins);
      const map: Record<string, Grievance> = {};
      gs.forEach((g) => (map[g.id] = g));
      setCases(map);
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('error'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const open = (i: Inspection, d: 'recommended' | 'revise') => {
    setActive(i);
    setDecision(d);
    setAmount(String(i.estimated_cost));
    setRemarks('');
    setError('');
  };

  const submit = async () => {
    if (!active) return;
    if (decision === 'recommended' && (!amount || Number(amount) <= 0)) return setError('Enter the approved amount.');
    if (remarks.trim().length < 5) return setError('Add a short technical remark.');
    setBusy(true);
    setError('');
    try {
      await apiSend('approvals', 'POST', {
        grievance_id: active.grievance_id,
        inspection_id: active.id,
        amount: Number(amount) || active.estimated_cost,
        decision,
        approver_name: profile?.full_name || 'Senior engineer',
        approver_role: 'senior_engineer',
        remarks: remarks.trim(),
      });
      setActive(null);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell>
      <AccessGate module="estimation">
        <PageHead title={t('estTitle')} subtitle={t('estSub')} icon={<Ruler className="w-5 h-5" />} onRefresh={load} loading={loading} />

        {err && <ErrorNote message={err} onRetry={load} />}

        {loading ? (
          <SkeletonRows n={3} />
        ) : items.length === 0 ? (
          <Card className="p-10 text-center">
            <FileSearch className="w-10 h-10 text-brand mx-auto mb-3" />
            <p className="font-display text-lg">No estimates awaiting review</p>
            <p className="text-sm text-muted mt-1">Inspection reports submitted by field engineers land here.</p>
          </Card>
        ) : (
          <div className="grid md:grid-cols-2 gap-4">
            {items.map((i) => {
              const g = cases[i.grievance_id];
              return (
                <Card key={i.id} className="p-5 h-full flex flex-col">
                  <div className="flex items-center gap-2 mb-2 flex-wrap">
                    {g && <span className="font-mono text-[11px] font-bold text-brand bg-brand-50 px-2 py-0.5 rounded-md">{g.token}</span>}
                    <Badge tone="bg-accent-50 text-[#8A5A09] border-[#F0D6A8]">{i.severity}</Badge>
                    <span className="text-[11px] text-muted ml-auto">{timeAgo(i.created_at, lang)}</span>
                  </div>

                  <p className="font-semibold text-[15px] leading-snug">{g?.title || `Case #${i.grievance_id}`}</p>

                  <div className="mt-3 space-y-2 text-[13px] text-muted flex-1">
                    <p>
                      <span className="font-bold text-ink">{t('findings')}: </span>
                      {i.findings}
                    </p>
                    {i.materials && (
                      <p>
                        <span className="font-bold text-ink">{t('materials')}: </span>
                        {i.materials}
                      </p>
                    )}
                    {i.recommendation && (
                      <p>
                        <span className="font-bold text-ink">{t('recommendation')}: </span>
                        {i.recommendation}
                      </p>
                    )}
                    <p className="text-[12px]">Inspected by {i.engineer_name}</p>
                  </div>

                  {i.photo_url && <img src={i.photo_url} alt="site" className="mt-3 h-28 w-full object-cover rounded-xl border border-line" />}

                  <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-paper border border-line px-3.5 py-2.5">
                    <span className="text-[12px] font-bold uppercase tracking-wider text-muted">{t('estimatedCost')}</span>
                    <span className="font-display text-xl text-brand tabular-nums">{fmtMoney(i.estimated_cost)}</span>
                  </div>

                  <div className="flex flex-wrap gap-2 mt-4">
                    <Button size="sm" onClick={() => open(i, 'recommended')}>
                      <IndianRupee className="w-3.5 h-3.5" /> {t('recommend')}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => open(i, 'revise')}>
                      <Undo2 className="w-3.5 h-3.5" /> {t('sendBack')}
                    </Button>
                    {g && (
                      <Link href={`/admin/case/${g.id}`} className="ml-auto">
                        <Button size="sm" variant="ghost">
                          {t('openCase')} <ArrowRight className="w-3.5 h-3.5" />
                        </Button>
                      </Link>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        <Modal open={!!active} onClose={() => setActive(null)} title={decision === 'recommended' ? t('recommend') : t('sendBack')}>
          {active && (
            <div className="space-y-4">
              <Card className="p-3.5 bg-paper">
                <p className="text-[13px] text-muted">{cases[active.grievance_id]?.title}</p>
                <p className="text-[12px] text-muted mt-1">
                  Field estimate: <span className="font-bold text-ink">{fmtMoney(active.estimated_cost)}</span>
                </p>
              </Card>

              {decision === 'recommended' && (
                <Field label={t('approvedAmount')} required>
                  <Input type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
                </Field>
              )}

              <Field label={t('remarks')} required>
                <Textarea
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder={decision === 'recommended' ? 'Technical justification for sanction' : 'What must the field engineer re-check?'}
                />
              </Field>

              {error && <ErrorNote message={error} />}

              <div className="flex gap-3">
                <Button className="flex-1" loading={busy} onClick={submit} variant={decision === 'recommended' ? 'primary' : 'accent'}>
                  {t('submit')}
                </Button>
                <Button variant="outline" onClick={() => setActive(null)}>
                  {t('cancel')}
                </Button>
              </div>
            </div>
          )}
        </Modal>
      </AccessGate>
    </AdminShell>
  );
}
