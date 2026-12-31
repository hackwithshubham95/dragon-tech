'use client';

import { useMemo, useState } from 'react';
import { Camera, ClipboardCheck, HardHat, ImagePlus, Trash2 } from 'lucide-react';
import { apiSend, uploadEvidence, type Grievance } from '@/lib/ui-api';
import { useI18n } from '@/lib/i18n';
import { useAuth } from '@/context/AuthContext';
import { useMeta } from '@/context/MetaContext';
import { Button, Card, ErrorNote, Field, Input, Modal, Select, Tabs, Textarea } from '@/components/ui';
import { CaseRow } from '@/components/cases';
import AdminShell from '@/components/AdminShell';
import WorkProgressDrawer from '@/components/WorkProgressDrawer';
import WorkUpdateModal from '@/components/WorkUpdateModal';
import CitizenResponseMonitoringPanel from '@/components/CitizenResponseMonitoringPanel';
import { canRoleAction } from '@/lib/roles';
import { AccessGate, PageHead, QueueState, useCases } from './shared';

type Tab = 'queue' | 'revision' | 'sanctioned';

export default function FieldInspectionView() {
  const { t, lang } = useI18n();
  const { profile, designation } = useAuth();
  const meta = useMeta();
  const { rows, loading, err, reload } = useCases({ limit: 300 });
  const canUpdateWork = canRoleAction(designation, 'update_progress');
  const myStaffDept = useMemo(() => {
    const staffRec = meta.staff.find(
      (s) => (profile?.email && s.email?.toLowerCase() === profile.email.toLowerCase()) || s.id === profile?.user_id
    );
    if (!staffRec?.department_id) return null;
    return meta.departments.find((d) => String(d.id) === String(staffRec.department_id)) || null;
  }, [meta.staff, meta.departments, profile]);

  const [tab, setTab] = useState<Tab>('queue');
  const [active, setActive] = useState<Grievance | null>(null);
  const [findings, setFindings] = useState('');
  const [severity, setSeverity] = useState('moderate');
  const [cost, setCost] = useState('');
  const [materials, setMaterials] = useState('');
  const [recommendation, setRecommendation] = useState('');
  const [photo, setPhoto] = useState('');
  const [resolveTarget, setResolveTarget] = useState<Grievance | null>(null);
  const [resolveNote, setResolveNote] = useState('');
  const [resolveBefore, setResolveBefore] = useState('');
  const [resolveAfter, setResolveAfter] = useState('');
  const [resolveErr, setResolveErr] = useState('');
  const [resolveBusy, setResolveBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [progressTarget, setProgressTarget] = useState<{ id: string; trigger: HTMLElement | null } | null>(null);
  const [workUpdateTarget, setWorkUpdateTarget] = useState<Grievance | null>(null);
  const [updateToast, setUpdateToast] = useState('');

  const queue = useMemo(() => rows.filter((g) => ['assigned', 'inspection'].includes(g.stage)), [rows]);
  const revision = useMemo(() => rows.filter((g) => g.approval_status === 'revision_required'), [rows]);
  const sanctioned = useMemo(() => rows.filter((g) => g.approval_status === 'sanctioned' && g.stage === 'in_progress'), [rows]);
  const list = tab === 'queue' ? queue : tab === 'revision' ? revision : sanctioned;

  const open = (g: Grievance) => {
    setActive(g);
    setFindings('');
    setSeverity('moderate');
    setCost('');
    setMaterials('');
    setRecommendation('');
    setPhoto('');
    setError('');
  };

  const upload = async (file: File) => {
    setUploading(true);
    setError('');
    try {
      setPhoto(await uploadEvidence(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    if (!active) return;
    if (findings.trim().length < 10) return setError('Findings must be at least 10 characters.');
    if (!cost || Number(cost) < 0) return setError('Enter a valid estimated cost.');
    setBusy(true);
    setError('');
    try {
      await apiSend('inspections', 'POST', {
        grievance_id: active.id,
        engineer_name: profile?.full_name || 'Field engineer',
        findings: findings.trim(),
        severity,
        estimated_cost: Number(cost),
        materials: materials.trim(),
        recommendation: recommendation.trim(),
        photo_url: photo || null,
      });
      setActive(null);
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('error'));
    } finally {
      setBusy(false);
    }
  };

  const openResolveModal = (g: Grievance) => {
    setResolveTarget(g);
    setResolveNote('');
    setResolveBefore('');
    setResolveAfter('');
    setResolveErr('');
  };

  const uploadResolvePhoto = async (file: File, kind: 'BEFORE' | 'AFTER') => {
    setUploading(true);
    setResolveErr('');
    try {
      const url = await uploadEvidence(file);
      if (kind === 'BEFORE') setResolveBefore(url);
      else setResolveAfter(url);
    } catch (e) {
      setResolveErr(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const submitResolve = async () => {
    if (!resolveTarget) return;
    setResolveBusy(true);
    setResolveErr('');
    try {
      await apiSend('grievances', 'PUT', {
        id: resolveTarget.id,
        status: 'resolved',
        stage: 'resolved',
        resolved_at: new Date().toISOString(),
        ...(resolveBefore ? { before_photo_url: resolveBefore } : {}),
        ...(resolveAfter ? { after_photo_url: resolveAfter } : {}),
        event: {
          action: 'resolved',
          actor_name: profile?.full_name || 'Field engineer',
          actor_role: 'field_engineer',
          remarks: resolveNote.trim(),
          remarks_mr: 'मंजूर काम जागेवर पूर्ण करण्यात आले.',
        },
      });
      setResolveTarget(null);
      reload();
    } catch (e) {
      setResolveErr(e instanceof Error ? e.message : t('error'));
    } finally {
      setResolveBusy(false);
    }
  };

  return (
    <AdminShell>
      <AccessGate module="field">
        <PageHead title={t('fieldTitle')} subtitle={t('fieldSub')} icon={<HardHat className="w-5 h-5" />} onRefresh={reload} loading={loading} />

        {myStaffDept && (designation === 'field_je' || designation === 'supervisor') && (
          <div className="mb-4 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2 text-[12.5px] text-sky-900">
            Showing complaints assigned to your department:{' '}
            <strong>
              {myStaffDept.code} · {lang === 'mr' ? myStaffDept.name_mr : myStaffDept.name_en}
            </strong>
            . Complaints for other departments are routed to their respective officers (or visible in Admin login).
          </div>
        )}

        {updateToast && (
          <div className="mb-4 rounded-xl border border-green-300 bg-green-50 text-green-800 px-4 py-2.5 text-[13px] font-semibold">
            {updateToast}
          </div>
        )}

        <div className="mb-5">
          <Tabs<Tab>
            value={tab}
            onChange={setTab}
            items={[
              { id: 'queue', label: t('queue'), count: queue.length },
              { id: 'revision', label: 'Revision asked', count: revision.length },
              { id: 'sanctioned', label: 'Execute sanctioned work', count: sanctioned.length },
            ]}
          />
        </div>

        <QueueState
          loading={loading}
          err={err}
          empty={list.length === 0}
          onRetry={reload}
          emptyIcon={<HardHat className="w-7 h-7" />}
          emptyTitle="No site visits pending"
          emptyHint="New assignments from the grievance desk will appear here."
        >
          <div className="space-y-3">
            {list.map((g, i) => (
              <div key={g.id}>
                <CaseRow g={g} to={`/admin/case/${g.id}`} index={i} />
                <div className="flex flex-wrap gap-2 mt-2 ml-1">
                  <button
                    type="button"
                    onClick={(e) => setProgressTarget({ id: g.id, trigger: e.currentTarget })}
                    className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-xs font-bold transition cursor-pointer"
                  >
                    Work Progress
                  </button>
                  {canUpdateWork && (
                    <button
                      type="button"
                      onClick={() => setWorkUpdateTarget(g)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold shadow-xs transition cursor-pointer"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" /> Update Work
                    </button>
                  )}
                  {tab === 'sanctioned' ? (
                    <Button size="sm" onClick={() => openResolveModal(g)}>
                      {t('markResolved')}
                    </Button>
                  ) : (
                    <Button size="sm" onClick={() => open(g)}>
                      <Camera className="w-3.5 h-3.5" /> {t('submitInspection')}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </QueueState>

        <div className="mt-6">
          <CitizenResponseMonitoringPanel />
        </div>

        <Modal open={!!active} onClose={() => setActive(null)} title={`${t('submitInspection')} · ${active?.token || ''}`} wide>
          {active && (
            <div className="space-y-4">
              <Card className="p-3.5 bg-paper">
                <p className="text-[14px] font-semibold">{active.title}</p>
                <p className="text-[12.5px] text-muted mt-1">{active.description}</p>
                <p className="text-[12px] text-muted mt-2">
                  {active.location_text} · {active.landmark}
                </p>
              </Card>

              <Field label={t('findings')} required>
                <Textarea value={findings} onChange={(e) => setFindings(e.target.value)} placeholder="What was observed on site, extent of damage, risk to public" />
              </Field>

              <div className="grid sm:grid-cols-2 gap-4">
                <Field label={t('severity')}>
                  <Select value={severity} onChange={(e) => setSeverity(e.target.value)}>
                    <option value="minor">Minor</option>
                    <option value="moderate">Moderate</option>
                    <option value="major">Major</option>
                    <option value="hazardous">Hazardous</option>
                  </Select>
                </Field>
                <Field label={t('estimatedCost')} required>
                  <Input type="number" min="0" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="45000" />
                </Field>
              </div>

              <Field label={t('materials')}>
                <Input value={materials} onChange={(e) => setMaterials(e.target.value)} placeholder="Ready-mix concrete 2 cu.m, paver blocks 40" />
              </Field>

              <Field label={t('recommendation')}>
                <Textarea value={recommendation} onChange={(e) => setRecommendation(e.target.value)} placeholder="Recommended remedial action and timeline" />
              </Field>

              <Field label={t('photoLabel')} hint={t('optional')}>
                {photo ? (
                  <div className="relative inline-block">
                    <img src={photo} alt="site" className="h-36 rounded-xl border border-line object-cover" />
                    <button onClick={() => setPhoto('')} className="absolute top-2 right-2 w-8 h-8 rounded-lg bg-white/90 grid place-items-center text-danger">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-line rounded-2xl py-8 cursor-pointer hover:border-brand-400 transition">
                    <ImagePlus className="w-6 h-6 text-muted" />
                    <span className="text-[13px] font-semibold text-muted">{uploading ? t('uploading') : t('uploadPhoto')}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) upload(f);
                      }}
                    />
                  </label>
                )}
              </Field>

              {error && <ErrorNote message={error} />}

              <div className="flex gap-3">
                <Button className="flex-1" loading={busy} onClick={submit}>
                  {t('submitInspection')}
                </Button>
                <Button variant="outline" onClick={() => setActive(null)}>
                  {t('cancel')}
                </Button>
              </div>
            </div>
          )}
        </Modal>
        <Modal open={!!resolveTarget} onClose={() => setResolveTarget(null)} title={`${t('markResolved')} · ${resolveTarget?.token || ''}`}>
          {resolveTarget && (
            <div className="space-y-4">
              <Field label="Work completion note" hint="Required when evidence_mode = officer_note">
                <Textarea value={resolveNote} onChange={(e) => setResolveNote(e.target.value)} placeholder="Describe work completed on site" />
              </Field>
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Before photo" hint={resolveTarget.before_photo_url ? 'Already attached' : 'Upload if required'}>
                  {resolveBefore ? (
                    <div className="relative inline-block">
                      <img src={resolveBefore} alt="before" className="h-24 rounded-lg border border-line object-cover" />
                      <button type="button" onClick={() => setResolveBefore('')} className="absolute top-1 right-1 w-6 h-6 rounded bg-white/90 grid place-items-center text-danger">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <label className="flex items-center justify-center gap-1.5 border border-dashed border-line rounded-xl py-3 text-xs font-semibold text-muted cursor-pointer hover:border-brand-400">
                      <ImagePlus className="w-4 h-4" />
                      <span>{uploading ? t('uploading') : resolveTarget.before_photo_url ? 'Replace before' : 'Upload before'}</span>
                      <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadResolvePhoto(f, 'BEFORE'); }} />
                    </label>
                  )}
                </Field>
                <Field label="After photo" hint="Required for V3 before_after">
                  {resolveAfter ? (
                    <div className="relative inline-block">
                      <img src={resolveAfter} alt="after" className="h-24 rounded-lg border border-line object-cover" />
                      <button type="button" onClick={() => setResolveAfter('')} className="absolute top-1 right-1 w-6 h-6 rounded bg-white/90 grid place-items-center text-danger">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <label className="flex items-center justify-center gap-1.5 border border-dashed border-line rounded-xl py-3 text-xs font-semibold text-muted cursor-pointer hover:border-brand-400">
                      <ImagePlus className="w-4 h-4" />
                      <span>{uploading ? t('uploading') : 'Upload after'}</span>
                      <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadResolvePhoto(f, 'AFTER'); }} />
                    </label>
                  )}
                </Field>
              </div>
              {resolveErr && <ErrorNote message={resolveErr} />}
              <div className="flex gap-3">
                <Button className="flex-1" loading={resolveBusy} onClick={submitResolve}>
                  {t('markResolved')}
                </Button>
                <Button variant="outline" onClick={() => setResolveTarget(null)}>
                  {t('cancel')}
                </Button>
              </div>
            </div>
          )}
        </Modal>

        <WorkProgressDrawer
          complaintId={progressTarget?.id || null}
          open={Boolean(progressTarget)}
          onClose={() => setProgressTarget(null)}
          canUpdate={true}
          onUpdated={reload}
          returnFocusTo={progressTarget?.trigger || null}
        />
        <WorkUpdateModal
          grievance={workUpdateTarget}
          open={Boolean(workUpdateTarget)}
          onClose={() => setWorkUpdateTarget(null)}
          onUpdated={(u, mail) => {
            const mailNote = mail
              ? ` · Emails — User: ${mail.citizen || '—'}, Admin: ${mail.admin || '—'}`
              : '';
            setUpdateToast(`Work update saved for ${u.complaint_token} — shown in citizen's Scheme box${mailNote}.`);
            setTimeout(() => setUpdateToast(''), 5500);
            reload();
          }}
        />
      </AccessGate>
    </AdminShell>
  );
}
