'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ClipboardPen, Copy, Inbox } from 'lucide-react';
import AdminShell from '@/components/AdminShell';
import { useAuth } from '@/context/AuthContext';
import { CATEGORIES, useI18n } from '@/lib/i18n-ui';
import { fetchGovDashboard, type GovDashboardPayload } from '@/lib/gov-client';
import { fmtDate } from '@/lib/gov-ui-helpers';
import {
  GButton,
  GError,
  GField,
  GInput,
  GSelect,
  GTextarea,
  Panel,
  PanelHead,
  PageTitle,
  StateBadge,
} from '@/components/gov-ui';

export default function ClerkDeskPage() {
  const { user } = useAuth();
  const { lang } = useI18n();
  const [data, setData] = useState<GovDashboardPayload | null>(null);
  const [form, setForm] = useState({
    citizen_name: '',
    citizen_phone: '',
    channel: 'walk_in',
    categoryKey: 'road',
    ward_id: '',
    title: '',
    description: '',
    location_text: '',
    priority: 'MEDIUM',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [receipt, setReceipt] = useState<{ complaint_id: string; sla_deadline: string } | null>(null);

  const load = () => {
    fetchGovDashboard()
      .then((d) => {
        setData(d);
        if (!form.ward_id && d.wards[0]) setForm((f) => ({ ...f, ward_id: d.wards[0].id }));
      })
      .catch(() => undefined);
  };

  useEffect(load, []);

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (form.citizen_name.trim().length < 3) return setErr('Citizen name is required.');
    if (form.title.trim().length < 5) return setErr('Title must be at least 5 characters.');
    setBusy(true);
    try {
      const cat = CATEGORIES.find((c) => c.key === form.categoryKey) || CATEGORIES[0];
      const dept = data?.departments.find((d) => d.code === cat.deptCode) || data?.departments[0];
      const text = `[${form.channel.toUpperCase()} Intake for ${form.citizen_name} (${form.citizen_phone})] ${form.title}. ${form.description}`;
      const res = await fetch('/api/complaints/register-confirmed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          citizen_id: 'citizen-demo-1',
          original_text: text,
          language: lang,
          category: cat.categoryName,
          description: text,
          location: form.location_text || 'Municipal Ward Office',
          urgency: form.priority === 'CRITICAL' ? 'EMERGENCY' : form.priority,
          priority: form.priority,
          department_id: dept?.id,
          zone_id: form.ward_id || null,
          actor_id: user?.id || 'cfc-clerk-demo',
          actor_role: 'CFC_CLERK',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Registration failed');
      setReceipt(json.complaint);
      setForm((f) => ({ ...f, citizen_name: '', citizen_phone: '', title: '', description: '', location_text: '' }));
      load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Registration failed');
    } finally {
      setBusy(false);
    }
  };

  const recent = (data?.grievances || []).slice(0, 6);

  return (
    <AdminShell>
      <div className="space-y-5">
        <PageTitle
          title="Walk-in & Phone Intake Desk"
          sub="Register physical inward applications, phone calls, or ward camp complaints and hand over the token receipt."
          icon={<ClipboardPen className="w-5 h-5" />}
        />

        <div className="grid lg:grid-cols-[1.15fr_1fr] gap-5">
          <Panel className="p-5">
            <h3 className="text-[15px] font-bold text-slate-900 mb-4">Register Citizen Application</h3>
            <form onSubmit={submit} className="space-y-3.5">
              <div className="grid sm:grid-cols-2 gap-3">
                <GField label="Citizen Name" required>
                  <GInput value={form.citizen_name} onChange={(e) => set('citizen_name', e.target.value)} placeholder="Ramesh Jadhav" />
                </GField>
                <GField label="Mobile Number">
                  <GInput value={form.citizen_phone} onChange={(e) => set('citizen_phone', e.target.value)} placeholder="9890012345" />
                </GField>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <GField label="Channel">
                  <GSelect value={form.channel} onChange={(e) => set('channel', e.target.value)}>
                    <option value="walk_in">Walk-in counter</option>
                    <option value="phone">Phone call</option>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="letter">Written letter</option>
                    <option value="camp">Ward camp</option>
                  </GSelect>
                </GField>
                <GField label="Category">
                  <GSelect value={form.categoryKey} onChange={(e) => set('categoryKey', e.target.value)}>
                    {CATEGORIES.map((c) => (
                      <option key={c.key} value={c.key}>{c.label[0]}</option>
                    ))}
                  </GSelect>
                </GField>
                <GField label="Priority">
                  <GSelect value={form.priority} onChange={(e) => set('priority', e.target.value)}>
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="CRITICAL">Critical</option>
                  </GSelect>
                </GField>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <GField label="Ward / Zone">
                  <GSelect value={form.ward_id} onChange={(e) => set('ward_id', e.target.value)}>
                    {(data?.wards || []).map((w) => (
                      <option key={w.id} value={w.id}>{w.code} · {w.name}</option>
                    ))}
                  </GSelect>
                </GField>
                <GField label="Street / Locality" required>
                  <GInput value={form.location_text} onChange={(e) => set('location_text', e.target.value)} placeholder="Near Market Gate" />
                </GField>
              </div>
              <GField label="Subject" required>
                <GInput value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Short summary of citizen grievance" />
              </GField>
              <GField label="Details">
                <GTextarea value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Full application notes..." />
              </GField>

              {err && <GError message={err} />}

              <GButton type="submit" variant="accent" size="md" loading={busy} className="w-full">
                Issue Grievance Token
              </GButton>
            </form>
          </Panel>

          <div className="space-y-4">
            {receipt && (
              <Panel className="p-5 border-emerald-300 bg-emerald-50/60">
                <div className="flex items-center gap-2 text-emerald-700 font-bold text-sm mb-2">
                  <CheckCircle2 className="w-5 h-5" /> Application Registered
                </div>
                <div className="flex items-center justify-between bg-white border border-emerald-200 rounded-lg p-3">
                  <span className="font-mono text-lg font-bold text-slate-900">{receipt.complaint_id}</span>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(receipt.complaint_id)}
                    className="text-xs font-bold text-orange-600 inline-flex items-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy
                  </button>
                </div>
                <p className="text-xs text-slate-600 mt-2">Promised SLA Deadline: {fmtDate(receipt.sla_deadline)}</p>
              </Panel>
            )}

            <Panel>
              <PanelHead title="Recent Counter Registrations" icon={<Inbox className="w-4 h-4" />} />
              <div className="divide-y divide-slate-100">
                {recent.map((g) => (
                  <Link key={g.id} href={`/citizen/complaints/${g.token}`} className="block px-4 py-3 hover:bg-slate-50">
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <span className="font-mono text-[11px] font-bold text-slate-700">{g.token}</span>
                      <StateBadge tone="slate">{g.rawStatus}</StateBadge>
                    </div>
                    <p className="text-[12.5px] font-semibold text-slate-900 truncate">{g.title}</p>
                    <p className="text-[11px] text-slate-500">{g.ward_name}</p>
                  </Link>
                ))}
              </div>
            </Panel>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
