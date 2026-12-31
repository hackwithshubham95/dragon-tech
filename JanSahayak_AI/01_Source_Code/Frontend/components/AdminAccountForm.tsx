'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, UserPlus } from 'lucide-react';
import { apiSend } from '@/lib/ui-api';
import { useMeta } from '@/context/MetaContext';
import { logAudit } from '@/lib/gov';
import { allowedModules, canonicalRole, MODULES, ROLES } from '@/lib/roles';
import { GButton, GError, GField, GInput, GModal, GSelect } from './gov-ui';

export default function AdminAccountForm({
  open,
  onClose,
  actorName = 'Administration Portal',
  actorRole = 'admin',
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  actorName?: string;
  actorRole?: string;
  onCreated?: () => void;
}) {
  const meta = useMeta();
  useEffect(() => {
    if (open) meta.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const [form, setForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    post: 'clerk',
    department_id: '',
    ward_id: '',
    password: '',
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ email: string; post: string; password: string } | null>(null);

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const reset = () => {
    setForm({ full_name: '', email: '', phone: '', post: 'clerk', department_id: '', ward_id: '', password: '' });
    setErr('');
  };

  const submit = async () => {
    setErr('');
    if (form.full_name.trim().length < 3) return setErr('Enter the officer’s full name.');
    if (!/^\S+@\S+\.\S+$/.test(form.email)) return setErr('Enter a valid official email address.');
    if (form.phone && !/^[0-9+\-\s]{10,15}$/.test(form.phone)) return setErr('Enter a valid contact number.');
    if (form.password.length < 8) return setErr('Temporary password must be at least 8 characters.');
    setBusy(true);
    try {
      await apiSend('admin-accounts', 'POST', form);
      await logAudit({
        entity: 'staff_account',
        entity_id: form.email,
        action: 'ACCOUNT_PROVISIONED',
        actor_name: actorName,
        actor_role: actorRole,
        details: `Provisioned ${form.full_name} as ${canonicalRole(form.post).label}.`,
      });
      setDone({ email: form.email, post: canonicalRole(form.post).label, password: form.password });
      reset();
      meta.reload();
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
            Portal as <span className="font-semibold text-slate-700">{done.post}</span> using the temporary password{' '}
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
        <>
          <div className="grid sm:grid-cols-2 gap-3">
            <GField label="Full name" required>
              <GInput value={form.full_name} onChange={(e) => set('full_name', e.target.value)} placeholder="Sunil R. Kharat" />
            </GField>
            <GField label="Official email" required>
              <GInput type="email" value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="officer@shivneri.gov.in" />
            </GField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <GField label="Contact number">
              <GInput value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="0231-240xxx" />
            </GField>
            <GField label="Post / designation" required>
              <GSelect value={form.post} onChange={(e) => set('post', e.target.value)}>
                {ROLES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </GSelect>
            </GField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <GField label="Department">
              <GSelect value={form.department_id} onChange={(e) => set('department_id', e.target.value)}>
                <option value="">General administration</option>
                {meta.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name_en}
                  </option>
                ))}
              </GSelect>
            </GField>
            <GField label="Home ward">
              <GSelect value={form.ward_id} onChange={(e) => set('ward_id', e.target.value)}>
                <option value="">All wards</option>
                {meta.wards.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} · {w.name_en}
                  </option>
                ))}
              </GSelect>
            </GField>
          </div>
          <GField label="Temporary password" hint="minimum 8 characters" required>
            <GInput value={form.password} onChange={(e) => set('password', e.target.value)} placeholder="Shared with the officer out of band" />
          </GField>

          <div className="rounded-lg bg-slate-100 border border-slate-200 px-3 py-2.5">
            <p className="text-[11.5px] font-bold text-slate-700 flex items-center gap-1.5 mb-1.5">
              <KeyRound className="w-3.5 h-3.5" /> Console rights granted by the {canonicalRole(form.post).label} post
            </p>
            <div className="flex flex-wrap gap-1.5">
              {allowedModules(form.post).map((m) => (
                <span key={m} className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10.5px] font-semibold text-slate-600">
                  {MODULES.find((x) => x.id === m)?.label}
                </span>
              ))}
            </div>
          </div>

          {err && <GError message={err} />}
        </>
      )}
    </GModal>
  );
}
