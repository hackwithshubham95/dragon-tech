'use client';

import { useMemo, useState } from 'react';
import { ImagePlus, Trash2, AlertTriangle, CheckCircle2, ShieldAlert, Timer, TrendingUp } from 'lucide-react';
import { apiSend, uploadEvidence, type Grievance } from '@/lib/ui-api';
import { useI18n } from '@/lib/i18n';
import { useAuth } from '@/context/AuthContext';
import { useMeta } from '@/context/MetaContext';
import { Button, Card, ErrorNote, Field, Modal, Select, Stat, Tabs, Textarea } from '@/components/ui';
import { CaseRow } from '@/components/cases';
import { slaInfo } from '@/lib/ui-helpers';
import AdminShell from '@/components/AdminShell';
import { AccessGate, PageHead, QueueState, useCases } from './shared';

type Tab = 'breached' | 'risk' | 'escalated' | 'ready' | 'all';

export default function SupervisionView() {
  const { t } = useI18n();
  const { profile } = useAuth();
  const meta = useMeta();
  const { rows, loading, err, reload } = useCases({ limit: 300 });

  const [tab, setTab] = useState<Tab>('breached');
  const [active, setActive] = useState<Grievance | null>(null);
  const [mode, setMode] = useState<'escalate' | 'resolve' | 'reassign'>('escalate');
  const [remarks, setRemarks] = useState('');
  const [assignee, setAssignee] = useState('');
  const [beforePhoto, setBeforePhoto] = useState('');
  const [afterPhoto, setAfterPhoto] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const live = useMemo(() => rows.filter((g) => !['closed', 'rejected'].includes(g.status)), [rows]);
  const breached = useMemo(() => live.filter((g) => slaInfo(g).breached && !slaInfo(g).done), [live]);
  const risk = useMemo(
    () =>
      live.filter((g) => {
        const s = slaInfo(g);
        return !s.done && !s.breached && s.hoursLeft < 24;
      }),
    [live]
  );
  const escalated = useMemo(() => live.filter((g) => g.escalation_level > 0 || g.status === 'escalated'), [live]);
  const ready = useMemo(() => live.filter((g) => g.stage === 'in_progress'), [live]);

  const list = tab === 'breached' ? breached : tab === 'risk' ? risk : tab === 'escalated' ? escalated : tab === 'ready' ? ready : live;

  const open = (g: Grievance, m: typeof mode) => {
    setActive(g);
    setMode(m);
    setRemarks('');
    setAssignee('');
    setBeforePhoto('');
    setAfterPhoto('');
    setError('');
  };

  const handlePhotoUpload = async (file: File, kind: 'BEFORE' | 'AFTER') => {
    setUploadingPhoto(true);
    setError('');
    try {
      const url = await uploadEvidence(file);
      if (kind === 'BEFORE') setBeforePhoto(url);
      else setAfterPhoto(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const act = async () => {
    if (!active) return;
    setBusy(true);
    setError('');
    try {
      if (mode === 'escalate') {
        await apiSend('grievances', 'PUT', {
          id: active.id,
          status: 'escalated',
          escalation_level: (active.escalation_level || 0) + 1,
          assigned_role: 'senior_officer',
          event: {
            action: 'escalated',
            actor_name: profile?.full_name || 'Supervisor',
            actor_role: 'supervisor',
            remarks: `Escalated to level ${(active.escalation_level || 0) + 1} for SLA delay. ${remarks}`,
            remarks_mr: `विलंबामुळे स्तर ${(active.escalation_level || 0) + 1} वर पाठवले.`,
          },
        });
      } else if (mode === 'resolve') {
        await apiSend('grievances', 'PUT', {
          id: active.id,
          status: 'resolved',
          stage: 'resolved',
          resolved_at: new Date().toISOString(),
          ...(beforePhoto ? { before_photo_url: beforePhoto } : {}),
          ...(afterPhoto ? { after_photo_url: afterPhoto } : {}),
          event: {
            action: 'resolved',
            actor_name: profile?.full_name || 'Supervisor',
            actor_role: 'supervisor',
            remarks: remarks.trim() || 'Work verified on site and marked complete.',
            remarks_mr: 'जागेवर काम तपासून पूर्ण म्हणून नोंदवले.',
          },
        });
      } else {
        if (!assignee) {
          setError('Select an officer.');
          setBusy(false);
          return;
        }
        await apiSend('grievances', 'PUT', {
          id: active.id,
          assigned_to: assignee,
          event: {
            action: 'assigned',
            actor_name: profile?.full_name || 'Supervisor',
            actor_role: 'supervisor',
            remarks: `Reassigned to ${assignee}. ${remarks}`,
            remarks_mr: `${assignee} यांच्याकडे पुन्हा नेमणूक.`,
          },
        });
      }
      setActive(null);
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell>
      <AccessGate module="supervisor">
        <PageHead title={t('supTitle')} subtitle={t('supSub')} icon={<Timer className="w-5 h-5" />} onRefresh={reload} loading={loading} />

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
          <Stat label={t('kpiBreached')} value={breached.length} icon={<AlertTriangle className="w-5 h-5" />} tone="bg-danger-50 text-danger" />
          <Stat label={t('kpiAtRisk')} value={risk.length} icon={<Timer className="w-5 h-5" />} tone="bg-accent-50 text-accent-600" />
          <Stat label="Escalated" value={escalated.length} icon={<ShieldAlert className="w-5 h-5" />} tone="bg-[#F6E4F1] text-[#7A2D63]" />
          <Stat label="Work in progress" value={ready.length} icon={<TrendingUp className="w-5 h-5" />} />
        </div>

        <div className="mb-5">
          <Tabs<Tab>
            value={tab}
            onChange={setTab}
            items={[
              { id: 'breached', label: t('kpiBreached'), count: breached.length },
              { id: 'risk', label: t('kpiAtRisk'), count: risk.length },
              { id: 'escalated', label: 'Escalated', count: escalated.length },
              { id: 'ready', label: t('markResolved'), count: ready.length },
              { id: 'all', label: t('all'), count: live.length },
            ]}
          />
        </div>

        <QueueState
          loading={loading}
          err={err}
          empty={list.length === 0}
          onRetry={reload}
          emptyIcon={<CheckCircle2 className="w-7 h-7" />}
          emptyTitle="Queue is clear"
          emptyHint="No cases in this bucket right now."
        >
          <div className="space-y-3">
            {list.map((g, i) => (
              <div key={g.id}>
                <CaseRow g={g} to={`/admin/case/${g.id}`} index={i} />
                <div className="flex flex-wrap gap-2 mt-2 ml-1">
                  <Button size="sm" variant="outline" onClick={() => open(g, 'escalate')}>
                    <ShieldAlert className="w-3.5 h-3.5" /> {t('escalate')}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => open(g, 'reassign')}>
                    {t('assignTo')}
                  </Button>
                  {g.stage === 'in_progress' && (
                    <Button size="sm" onClick={() => open(g, 'resolve')}>
                      <CheckCircle2 className="w-3.5 h-3.5" /> {t('markResolved')}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </QueueState>

        <Modal
          open={!!active}
          onClose={() => setActive(null)}
          title={`${mode === 'escalate' ? t('escalate') : mode === 'resolve' ? t('markResolved') : t('assignTo')} · ${active?.token || ''}`}
        >
          {active && (
            <div className="space-y-4">
              <Card className="p-3.5 bg-paper">
                <p className="text-[14px] font-semibold">{active.title}</p>
                <p className="text-[12px] text-muted mt-1">
                  {active.assigned_to || t('unassigned')} · SLA {active.sla_hours}h · L{active.escalation_level}
                </p>
              </Card>

              {mode === 'reassign' && (
                <Field label={t('assignTo')} required>
                  <Select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                    <option value="">{t('assignTo')}</option>
                    {meta.staff.map((s) => (
                      <option key={s.id} value={s.name_en}>
                        {s.name_en} · {s.designation.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}

              <Field label={t('remarks')} required={mode === 'resolve'}>
                <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Reason / work note for the record" />
              </Field>

              {mode === 'resolve' && (
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Before photo" hint={active.before_photo_url ? 'Already attached' : 'Upload if required'}>
                    {beforePhoto ? (
                      <div className="relative inline-block">
                        <img src={beforePhoto} alt="before" className="h-24 rounded-lg border border-line object-cover" />
                        <button type="button" onClick={() => setBeforePhoto('')} className="absolute top-1 right-1 w-6 h-6 rounded bg-white/90 grid place-items-center text-danger">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <label className="flex items-center justify-center gap-1.5 border border-dashed border-line rounded-xl py-3 text-xs font-semibold text-muted cursor-pointer hover:border-brand-400">
                        <ImagePlus className="w-4 h-4" />
                        <span>{uploadingPhoto ? 'Uploading...' : active.before_photo_url ? 'Replace before' : 'Upload before'}</span>
                        <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handlePhotoUpload(f, 'BEFORE'); }} />
                      </label>
                    )}
                  </Field>
                  <Field label="After photo" hint="Required for V3 before_after">
                    {afterPhoto ? (
                      <div className="relative inline-block">
                        <img src={afterPhoto} alt="after" className="h-24 rounded-lg border border-line object-cover" />
                        <button type="button" onClick={() => setAfterPhoto('')} className="absolute top-1 right-1 w-6 h-6 rounded bg-white/90 grid place-items-center text-danger">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <label className="flex items-center justify-center gap-1.5 border border-dashed border-line rounded-xl py-3 text-xs font-semibold text-muted cursor-pointer hover:border-brand-400">
                        <ImagePlus className="w-4 h-4" />
                        <span>{uploadingPhoto ? 'Uploading...' : 'Upload after'}</span>
                        <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handlePhotoUpload(f, 'AFTER'); }} />
                      </label>
                    )}
                  </Field>
                </div>
              )}

              {error && <ErrorNote message={error} />}

              <div className="flex gap-3">
                <Button className="flex-1" loading={busy} onClick={act} variant={mode === 'escalate' ? 'danger' : 'primary'}>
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
