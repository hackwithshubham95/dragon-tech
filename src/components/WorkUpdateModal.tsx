'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  ShieldCheck,
} from 'lucide-react';
import { emitGrievanceLiveUpdate, type Grievance, type WorkUpdateRecord } from '@/lib/ui-api';
import { useMeta } from '@/context/MetaContext';
import { useI18n } from '@/lib/i18n';
import { fmtDate } from '@/lib/ui-helpers';
import { GButton, GField, GInput, GModal, GSelect, GTextarea, cx } from '@/components/gov-ui';

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

interface WorkUpdateModalProps {
  grievance: Grievance | null;
  open: boolean;
  onClose: () => void;
  onUpdated: (update: WorkUpdateRecord, emailDelivery?: { citizen?: string; admin?: string }) => void;
}

export default function WorkUpdateModal({
  grievance,
  open,
  onClose,
  onUpdated,
}: WorkUpdateModalProps) {
  const { lang } = useI18n();
  const meta = useMeta();

  const [newDate, setNewDate] = useState('');
  const [newDeptId, setNewDeptId] = useState('');
  const [clearanceStatus, setClearanceStatus] = useState<'CLEARED' | 'IN_REVIEW' | 'PENDING_INFO'>('IN_REVIEW');
  const [report, setReport] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const reportInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (open && grievance) {
      setNewDate(toDateInputValue(grievance.due_at));
      setNewDeptId(grievance.department_id ? String(grievance.department_id) : '');
      setClearanceStatus('IN_REVIEW');
      setReport('');
      setErr('');
    }
  }, [open, grievance]);

  if (!grievance) return null;

  const currentDept = meta.departments.find((d) => String(d.id) === String(grievance.department_id));
  const selectedDept = meta.departments.find((d) => String(d.id) === String(newDeptId));
  const currentDeptLabel = currentDept
    ? lang === 'mr'
      ? currentDept.name_mr
      : currentDept.name_en
    : 'Current Dept';
  const selectedDeptLabel = selectedDept
    ? lang === 'mr'
      ? selectedDept.name_mr
      : selectedDept.name_en
    : currentDeptLabel;

  const origDateInput = toDateInputValue(grievance.due_at);
  const dateChanged = Boolean(newDate && newDate !== origDateInput);
  const deptChanged = Boolean(
    newDeptId && String(newDeptId) !== String(grievance.department_id || '')
  );

  const handleSubmit = async () => {
    const trimmed = report.trim();
    if (trimmed.length < 5) {
      setErr('Please enter the Officer Review Report for clearance (at least 5 characters).');
      reportInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      reportInputRef.current?.focus();
      return;
    }
    setBusy(true);
    setErr('');
    try {
      const res = await fetch(`/api/complaints/${encodeURIComponent(grievance.id)}/work-update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          new_sla_deadline: newDate || undefined,
          new_department_id: newDeptId || undefined,
          clearance_status: clearanceStatus,
          officer_review_report: trimmed,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErr(data?.error || 'Could not save work update.');
        return;
      }
      emitGrievanceLiveUpdate({ path: '/api/complaints/my-updates' });
      onUpdated(data.update, data.email_delivery);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Network error while saving update.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <GModal
      open={open}
      onClose={onClose}
      title="Update Work · Extension 01"
      sub="Update target work date, department assignment, and officer clearance report for the citizen."
      width="max-w-xl"
      footer={
        <>
          {err && (
            <div
              role="alert"
              className="w-full rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-semibold text-red-700"
            >
              {err}
            </div>
          )}
          <GButton variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </GButton>
          <GButton
            variant="success"
            loading={busy}
            onClick={handleSubmit}
            className="bg-green-600 hover:bg-green-700 border-green-600 text-white"
          >
            <CheckCircle2 className="w-3.5 h-3.5" /> Save Work Update
          </GButton>
        </>
      }
    >
      {/* 1. Complaint Identity Box */}
      <div className="rounded-xl border border-green-200 bg-green-50/70 p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-green-700 text-white px-2.5 py-0.5 text-[11px] font-bold tracking-wide font-mono">
              <ClipboardCheck className="w-3.5 h-3.5" />
              {grievance.token}
            </span>
            <span className="rounded-md bg-white border border-green-200 px-2 py-0.5 text-[10.5px] font-bold text-green-800 uppercase tracking-wide">
              Same ID Preserved
            </span>
          </div>
          <span className="text-[11px] font-semibold text-green-900/80">
            Submitted: {fmtDate(grievance.created_at)}
          </span>
        </div>
        <p className="text-[13.5px] font-bold text-slate-900 leading-snug">{grievance.title}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-slate-700 pt-1">
          <span className="inline-flex items-center gap-1">
            <Building2 className="w-3.5 h-3.5 text-green-700" />
            Current Dept: <strong>{currentDeptLabel}</strong>
          </span>
          <span className="inline-flex items-center gap-1">
            <CalendarClock className="w-3.5 h-3.5 text-green-700" />
            Current Date: <strong>{fmtDate(grievance.due_at)}</strong>
          </span>
        </div>
      </div>

      {/* 2. Date Updation */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
        <div className="flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-green-700" />
          <h4 className="text-[13px] font-bold text-slate-900">1. Date Updation (Complaint Work Target Date)</h4>
        </div>
        <GField
          label="Updated Work / SLA Target Date"
          hint="Original submission date stays unchanged."
        >
          <GInput
            type="date"
            value={newDate}
            onChange={(e) => setNewDate(e.target.value)}
          />
        </GField>
        <div
          className={cx(
            'rounded-lg px-3 py-2 text-[12px] flex flex-wrap items-center gap-2 border',
            dateChanged
              ? 'bg-green-50 border-green-200 text-green-900 font-semibold'
              : 'bg-slate-50 border-slate-200 text-slate-600'
          )}
        >
          <span>{fmtDate(grievance.due_at)}</span>
          <ArrowRight className="w-3.5 h-3.5 opacity-60" />
          <span>{newDate ? fmtDate(`${newDate}T12:00:00Z`) : 'No change'}</span>
          {dateChanged && (
            <span className="ml-auto text-[10.5px] uppercase font-bold px-1.5 py-0.5 rounded bg-green-600 text-white">
              Date Updated
            </span>
          )}
        </div>
      </div>

      {/* 3. Department Change Updation */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
        <div className="flex items-center gap-2">
          <Building2 className="w-4 h-4 text-green-700" />
          <h4 className="text-[13px] font-bold text-slate-900">2. Department Updation (If Department Changed)</h4>
        </div>
        <GField label="Responsible Department">
          <GSelect value={newDeptId} onChange={(e) => setNewDeptId(e.target.value)}>
            {meta.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} · {lang === 'mr' ? d.name_mr : d.name_en}
              </option>
            ))}
          </GSelect>
        </GField>
        <div
          className={cx(
            'rounded-lg px-3 py-2 text-[12px] flex flex-wrap items-center gap-2 border',
            deptChanged
              ? 'bg-green-50 border-green-200 text-green-900 font-semibold'
              : 'bg-slate-50 border-slate-200 text-slate-600'
          )}
        >
          <span>{currentDeptLabel}</span>
          <ArrowRight className="w-3.5 h-3.5 opacity-60" />
          <span>{selectedDeptLabel}</span>
          {deptChanged && (
            <span className="ml-auto text-[10.5px] uppercase font-bold px-1.5 py-0.5 rounded bg-green-600 text-white">
              Dept Changed
            </span>
          )}
        </div>
      </div>

      {/* 4. Officer Review Report for Clearance */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-green-700" />
          <h4 className="text-[13px] font-bold text-slate-900">3. Officer Review Report for Clearance</h4>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'IN_REVIEW', label: 'Under Review' },
              { id: 'CLEARED', label: 'Cleared' },
              { id: 'PENDING_INFO', label: 'More Info Needed' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setClearanceStatus(opt.id)}
              className={cx(
                'px-2.5 py-2 rounded-lg text-[11.5px] font-bold border transition cursor-pointer',
                clearanceStatus === opt.id
                  ? opt.id === 'CLEARED'
                    ? 'bg-green-600 text-white border-green-600 shadow-xs'
                    : opt.id === 'PENDING_INFO'
                      ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                      : 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <GField
          label="Review / Clearance Report"
          hint="Shown directly to the citizen on their Home Page."
          required
        >
          <GTextarea
            ref={reportInputRef}
            value={report}
            onChange={(e) => {
              setReport(e.target.value);
              if (err && e.target.value.trim().length >= 5) setErr('');
            }}
            placeholder="Write the officer review summary, reason for date/department update, and clearance status notes..."
            className={cx('min-h-[96px]', err && report.trim().length < 5 && 'border-red-400 ring-2 ring-red-100')}
          />
        </GField>
      </div>

      <p className="text-[11.5px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-start gap-2">
        <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
        <span>
          This update is recorded in the audit ledger, shown inside the citizen&apos;s
          <strong> Home Page Scheme Updates box</strong>, and 1 report email is sent to both the citizen and Administration.
        </span>
      </p>
    </GModal>
  );
}
