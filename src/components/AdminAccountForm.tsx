'use client';

import { useState } from 'react';
import { CheckCircle2, KeyRound, UserPlus } from 'lucide-react';
import { allowedModules, canonicalRole, MODULES, STATUTORY_ROLES } from '@/lib/gov-roles';
import { GButton, GError, GField, GInput, GModal, GSelect } from './gov-ui';

export default function AdminAccountForm({
  open,
  onClose,
  actorName = 'Administration Portal',
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  actorName?: string;
  onCreated?: () => void;
}) {
  const [form, setForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    post: 'CFC_CLERK',
    department_code: 'SWM',
    password: '',
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ email: string; post: string; password: string } | null>(null);

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const reset = () => {
    setForm({ full_name: '', email: '', phone: '', post: 'CFC_CLERK', department_code: 'SWM', password: '' });
    setErr('');
  };

  const submit = async () => {
    setErr('');
    if (form.full_name.trim().length < 3) return setErr('Enter the officer’s full name.');
    if (!/^\S+@\S+\.\S+$/.test(form.email)) return setErr('Enter a valid official email address.');
    if (form.password.length < 6) return setErr('Temporary password must be at least 6 characters.');
    setBusy(true);
    try {
      const res = await fetch('/api/gov', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CREATE_STAFF_ACCOUNT',
          ...form,
          actorName,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create the account');
      setDone({ email: form.email, post: canonicalRole(form.post).label, password: form.password });
      reset();
      onCreated?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not create the account');
    } finally {
      setBusy(false);
    }
  };

  return (
    <GModal
      open={open}
      onClose={() => {
        setDone(null);
        onClose();
      }}
      title="Create municipal console account"
      sub="Provision an officer sign-in with a statutory post and role rights"
      width="max-w-xl"
      footer={
        !done && (
          <>
            <GButton variant="outline" onClick={onClose}>
              Cancel
            </GButton>
            <GButton variant="accent" loading={busy} onClick={submit}>
              <UserPlus className="w-3.5 h-3.5" /> Provision account
            </GButton>
          </>
        )
      }
    >
      {done ? (
        <div className="text-center py-6">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 grid place-items-center mx-auto mb-3">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <p className="text-[15px] font-bold text-slate-900">Account provisioned</p>
          <p className="text-[12.5px] text-slate-500 mt-1.5 max-w-sm mx-auto">
            <span className="font-mono font-semibold text-slate-700">{done.email}</span> can now sign in to the Administration
            Portal as <span className="font-semibold text-slate-700">{done.post}</span> using the password{' '}
            <span className="font-mono font-semibold text-slate-700">{done.password}</span>.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <GButton variant="outline" onClick={() => setDone(null)}>
              Create another
            </GButton>
            <GButton
              variant="primary"
              onClick={() => {
                setDone(null);
                onClose();
              }}
            >
              Done
            </GButton>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <GField label="Officer full name" required>
              <GInput value={form.full_name} onChange={(e) => set('full_name', e.target.value)} placeholder="Shri. Mahesh Kulkarni" />
            </GField>
            <GField label="Mobile number">
              <GInput value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="9890012345" />
            </GField>
          </div>
          <GField label="Official email" required>
            <GInput type="email" value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="mahesh.k@nagarpalika.mh.gov.in" />
          </GField>
          <div className="grid sm:grid-cols-2 gap-3">
            <GField label="Statutory post / role" required>
              <GSelect value={form.post} onChange={(e) => set('post', e.target.value)}>
                {STATUTORY_ROLES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </GSelect>
            </GField>
            <GField label="Department">
              <GSelect value={form.department_code} onChange={(e) => set('department_code', e.target.value)}>
                <option value="SWM">Solid Waste Management (SWM)</option>
                <option value="SAN">Sanitation &amp; Drainage (SAN)</option>
                <option value="WTR">Water Supply (WTR)</option>
                <option value="PWD">Public Works (PWD)</option>
                <option value="ELE">Street Lighting &amp; Elec (ELE)</option>
              </GSelect>
            </GField>
          </div>
          <GField label="Temporary password" hint="min 6 characters" required>
            <div className="relative">
              <GInput type="password" value={form.password} onChange={(e) => set('password', e.target.value)} placeholder="••••••••" />
              <KeyRound className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            </div>
          </GField>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Console modules unlocked</p>
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {allowedModules(form.post).map((id) => (
                <span key={id} className="text-[10.5px] font-semibold bg-white border border-slate-200 px-2 py-0.5 rounded text-slate-700">
                  {MODULES.find((m) => m.id === id)?.label || id}
                </span>
              ))}
            </div>
          </div>
          {err && <GError message={err} />}
        </div>
      )}
    </GModal>
  );
}
