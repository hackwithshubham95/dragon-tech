'use client';

import { useMemo, useState } from 'react';
import { Inbox, Send, ShieldQuestion } from 'lucide-react';
import { apiSend, type Grievance } from '@/lib/ui-api';
import { useI18n } from '@/lib/i18n';
import { useAuth } from '@/context/AuthContext';
import { useMeta } from '@/context/MetaContext';
import { Button, Card, ErrorNote, Field, Modal, Select, Tabs, Textarea } from '@/components/ui';
import { CaseRow } from '@/components/cases';
import AdminShell from '@/components/AdminShell';
import { AccessGate, PageHead, QueueState, useCases } from './shared';

type Tab = 'new' | 'routed' | 'all';

export default function GrievanceDeskView() {
  const { t, lang } = useI18n();
  const { profile } = useAuth();
  const meta = useMeta();
  const { rows, loading, err, reload } = useCases({ limit: 200 });

  const [tab, setTab] = useState<Tab>('new');
  const [active, setActive] = useState<Grievance | null>(null);
  const [deptId, setDeptId] = useState('');
  const [priority, setPriority] = useState('medium');
  const [assignee, setAssignee] = useState('');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const newCases = useMemo(() => rows.filter((g) => g.stage === 'registered' || g.stage === 'triaged'), [rows]);
  const routed = useMemo(() => rows.filter((g) => ['assigned', 'inspection'].includes(g.stage)), [rows]);
  const list = tab === 'new' ? newCases : tab === 'routed' ? routed : rows;

  const engineers = meta.staff.filter((s) => ['field_engineer', 'field_je'].includes(s.designation));

  const openCase = (g: Grievance) => {
    setActive(g);
    setDeptId(String(g.department_id || ''));
    setPriority(g.priority);
    setAssignee('');
    setRemarks('');
    setError('');
  };

  const route = async () => {
    if (!active) return;
    if (!assignee) return setError('Select a field engineer to assign the case.');
    setBusy(true);
    setError('');
    try {
      const dept = meta.departments.find((d) => String(d.id) === String(deptId));
      const sla = dept?.sla_hours || active.sla_hours;
      const due = new Date(new Date(active.created_at).getTime() + sla * 3600000).toISOString();
      await apiSend('grievances', 'PUT', {
        id: active.id,
        department_id: deptId || active.department_id,
        priority,
        assigned_to: assignee,
        assigned_role: 'field_engineer',
        stage: 'assigned',
        status: 'in_progress',
        sla_hours: sla,
        due_at: due,
        event: {
          action: 'assigned',
          actor_name: profile?.full_name || 'Grievance desk',
          actor_role: 'grievance_desk',
          remarks: `Verified and routed to ${assignee} (${dept?.name_en || 'department'}). Priority set to ${priority}. ${remarks}`,
          remarks_mr: `तक्रार तपासून ${assignee} यांच्याकडे पाठवली. प्राधान्य: ${priority}.`,
        },
      });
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
      <AccessGate module="desk">
        <PageHead title={t('deskTitle')} subtitle={t('deskSub')} icon={<Inbox className="w-5 h-5" />} onRefresh={reload} loading={loading} />

        <div className="mb-5">
          <Tabs<Tab>
            value={tab}
            onChange={setTab}
            items={[
              { id: 'new', label: 'Awaiting triage', count: newCases.length },
              { id: 'routed', label: 'Routed', count: routed.length },
              { id: 'all', label: t('all'), count: rows.length },
            ]}
          />
        </div>

        <QueueState
          loading={loading}
          err={err}
          empty={list.length === 0}
          onRetry={reload}
          emptyIcon={<ShieldQuestion className="w-7 h-7" />}
          emptyTitle={t('noData')}
          emptyHint="Every registered grievance has been routed. Well done."
        >
          <div className="space-y-3">
            {list.map((g, i) => (
              <div key={g.id} className="relative">
                <CaseRow g={g} to={`/admin/case/${g.id}`} index={i} />
                {(g.stage === 'registered' || g.stage === 'triaged') && (
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      openCase(g);
                    }}
                    className="mt-2 ml-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-night text-white text-[12px] font-bold hover:bg-night-2 transition"
                  >
                    <Send className="w-3.5 h-3.5" /> {t('routeCase')}
                  </button>
                )}
              </div>
            ))}
          </div>
        </QueueState>

        <Modal open={!!active} onClose={() => setActive(null)} title={`${t('routeCase')} · ${active?.token || ''}`}>
          {active && (
            <div className="space-y-4">
              <Card className="p-3.5 bg-paper">
                <p className="text-[14px] font-semibold leading-snug">{active.title}</p>
                <p className="text-[12.5px] text-muted mt-1">{active.description}</p>
                <p className="text-[12px] text-muted mt-2">
                  {active.location_text} · {active.citizen_name} · {active.citizen_phone}
                </p>
              </Card>

              <Field label={t('department')} required>
                <Select value={deptId} onChange={(e) => setDeptId(e.target.value)}>
                  <option value="">{t('department')}</option>
                  {meta.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d[`name_${lang}` as 'name_en']} · SLA {d.sla_hours}h
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label={t('priority')}>
                <Select value={priority} onChange={(e) => setPriority(e.target.value)}>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </Select>
              </Field>

              <Field label={t('assignTo')} required>
                <Select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                  <option value="">{t('assignTo')}</option>
                  {engineers.map((s) => (
                    <option key={s.id} value={s.name_en}>
                      {s.name_en} · {s.active_cases} active
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label={t('remarks')} hint={t('optional')}>
                <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} />
              </Field>

              {error && <ErrorNote message={error} />}

              <div className="flex gap-3">
                <Button className="flex-1" loading={busy} onClick={route}>
                  <Send className="w-4 h-4" /> {t('routeCase')}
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
