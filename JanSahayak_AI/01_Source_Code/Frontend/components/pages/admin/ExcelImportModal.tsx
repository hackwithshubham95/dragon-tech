'use client';

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Upload, XCircle } from 'lucide-react';
import { emitGrievanceLiveUpdate } from '@/lib/ui-api';
import { GButton, GModal, GSelect } from '@/components/gov-ui';

interface PreviewRow {
  rowNumber: number;
  grievance_id: string;
  submission_date: string | null;
  complaint_preview: string;
  category_id: string;
  department_id: string;
  mapped_department_code: string;
  location: string;
  status: string;
  target_prisma_status: string | null;
  held_for_review: boolean;
  priority: string;
  sla_days: number | null;
  sensitive: boolean;
  identity_hiding: boolean;
  language: 'en' | 'mr' | 'hi' | null;
  language_ambiguous: boolean;
  language_reason: string;
  language_overridden: boolean;
  outcome: 'VALID' | 'NEEDS_LANGUAGE' | 'REJECTED';
  errors: string[];
  warnings: string[];
}

interface PreviewResponse {
  summary: {
    total_rows_read: number;
    valid_count: number;
    held_for_review_count: number;
    needs_language_count: number;
    rejected_count: number;
    warning_count: number;
    duplicate_count: number;
  };
  rows: PreviewRow[];
}

interface ImportResponse {
  batch_id: string;
  total_rows_read: number;
  imported_count: number;
  held_for_review_count: number;
  rejected_count: number;
  skipped_ambiguous_count: number;
  duplicate_count: number;
  emails_sent: number;
  ai_calls_made: number;
}

export default function ExcelImportModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: (message: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [overrides, setOverrides] = useState<Record<string, 'en' | 'mr' | 'hi'>>({});
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [result, setResult] = useState<ImportResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const resetAll = () => {
    setFile(null);
    setOverrides({});
    setPreview(null);
    setResult(null);
    setError('');
  };

  const handleClose = () => {
    if (busy) return;
    resetAll();
    onClose();
  };

  const runPreview = async (nextFile: File | null, nextOverrides: Record<string, 'en' | 'mr' | 'hi'>) => {
    if (!nextFile) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const fd = new FormData();
      fd.append('file', nextFile);
      fd.append('language_overrides', JSON.stringify(nextOverrides));
      const res = await fetch('/api/admin/excel/preview', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Preview failed (${res.status})`);
      setPreview(data as PreviewResponse);
    } catch (e) {
      setPreview(null);
      setError(e instanceof Error ? e.message : 'Failed to validate workbook');
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = (picked: File | null) => {
    setFile(picked);
    setOverrides({});
    setPreview(null);
    setResult(null);
    setError('');
  };

  const handleOverrideChange = (rowNumber: number, lang: '' | 'en' | 'mr' | 'hi') => {
    const next = { ...overrides };
    if (!lang) delete next[String(rowNumber)];
    else next[String(rowNumber)] = lang;
    setOverrides(next);
    if (file) {
      void runPreview(file, next);
    }
  };

  const handleCommit = async () => {
    if (!file || !preview) return;
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('language_overrides', JSON.stringify(overrides));
      const res = await fetch('/api/admin/excel/import', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Import failed (${res.status})`);
      const out = data as ImportResponse;
      setResult(out);
      emitGrievanceLiveUpdate({ path: 'admin/excel/import' });
      onImported(
        `Imported ${out.imported_count} complaint(s) (${out.held_for_review_count} held for review, ${out.rejected_count} rejected).`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to import Excel rows');
    } finally {
      setBusy(false);
    }
  };

  const readyCount = preview?.summary.valid_count ?? 0;

  return (
    <GModal
      open={open}
      onClose={handleClose}
      title="Import Master Complaints (.xlsx)"
      sub="ADMIN only. Validates every row against existing complaints (no emails sent, no AI calls, master tables untouched). Imported rows use data_origin = EXCEL_IMPORT."
      width="max-w-4xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <div className="text-[11.5px] text-slate-500">
            {preview && !result && (
              <>
                {preview.summary.needs_language_count > 0
                  ? `${preview.summary.needs_language_count} row(s) need language selection (will be skipped unless chosen).`
                  : `${readyCount} row(s) ready to import.`}
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <GButton variant="outline" onClick={handleClose} disabled={busy}>
              {result ? 'Close' : 'Cancel'}
            </GButton>
            {!result && !preview && (
              <GButton variant="primary" onClick={() => runPreview(file, overrides)} loading={busy} disabled={!file}>
                <FileSpreadsheet className="w-3.5 h-3.5" /> Validate &amp; Preview
              </GButton>
            )}
            {!result && preview && (
              <GButton
                variant="accent"
                onClick={handleCommit}
                loading={busy}
                disabled={readyCount === 0}
              >
                <Upload className="w-3.5 h-3.5" /> Confirm &amp; Import {readyCount} Row(s)
              </GButton>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <label className="block text-[12px] font-semibold text-slate-800 mb-1">
              Select completed Master_Complaints Excel file (.xlsx, max 4 MB)
            </label>
            <input
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
              disabled={busy}
              className="block w-full text-[12px] text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-slate-300 file:text-[12px] file:font-medium file:bg-white file:text-slate-700 hover:file:bg-slate-50"
            />
          </div>
          {preview && !result && (
            <GButton variant="outline" onClick={() => runPreview(file, overrides)} loading={busy} disabled={!file}>
              Re-validate
            </GButton>
          )}
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-700 flex items-start gap-2">
            <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {result && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-[12.5px] text-emerald-900 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              Batch {result.batch_id} imported successfully
            </div>
            <div className="text-[12px] text-emerald-800 grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              <div>Imported: <strong>{result.imported_count}</strong></div>
              <div>Held for review: <strong>{result.held_for_review_count}</strong></div>
              <div>Rejected: <strong>{result.rejected_count}</strong></div>
              <div>Skipped (lang): <strong>{result.skipped_ambiguous_count}</strong></div>
            </div>
            <div className="text-[11px] text-emerald-700">
              Emails sent: {result.emails_sent} · AI calls made: {result.ai_calls_made}
            </div>
          </div>
        )}

        {preview && !result && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="text-[10.5px] uppercase tracking-wide text-slate-500">Rows Read</div>
                <div className="text-[17px] font-bold text-slate-900">{preview.summary.total_rows_read}</div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5">
                <div className="text-[10.5px] uppercase tracking-wide text-emerald-700">Valid</div>
                <div className="text-[17px] font-bold text-emerald-800">{preview.summary.valid_count}</div>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5">
                <div className="text-[10.5px] uppercase tracking-wide text-amber-700">Needs Lang</div>
                <div className="text-[17px] font-bold text-amber-800">{preview.summary.needs_language_count}</div>
              </div>
              <div className="rounded-lg border border-orange-200 bg-orange-50/70 p-2.5">
                <div className="text-[10.5px] uppercase tracking-wide text-orange-700">Held Review</div>
                <div className="text-[17px] font-bold text-orange-800">{preview.summary.held_for_review_count}</div>
              </div>
              <div className="rounded-lg border border-red-200 bg-red-50/70 p-2.5">
                <div className="text-[10.5px] uppercase tracking-wide text-red-700">Rejected</div>
                <div className="text-[17px] font-bold text-red-800">{preview.summary.rejected_count}</div>
              </div>
            </div>

            <div className="max-h-80 overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-left border-collapse text-[11.5px]">
                <thead className="sticky top-0 bg-slate-100 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-2.5 font-semibold">Row</th>
                    <th className="py-2 px-2.5 font-semibold">ID</th>
                    <th className="py-2 px-2.5 font-semibold">Outcome</th>
                    <th className="py-2 px-2.5 font-semibold">Dept / Status</th>
                    <th className="py-2 px-2.5 font-semibold">Language</th>
                    <th className="py-2 px-2.5 font-semibold">Details / Issues</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {preview.rows.map((row) => (
                    <tr key={row.rowNumber} className="align-top">
                      <td className="py-2 px-2.5 font-mono text-slate-500">{row.rowNumber}</td>
                      <td className="py-2 px-2.5 font-mono text-slate-800 whitespace-nowrap">
                        {row.grievance_id || <span className="text-red-600 italic">(blank)</span>}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        {row.outcome === 'VALID' && (
                          <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 bg-emerald-100 text-emerald-800 font-medium">
                            <CheckCircle2 className="w-3 h-3" /> {row.held_for_review ? 'Valid (Hold)' : 'Valid'}
                          </span>
                        )}
                        {row.outcome === 'NEEDS_LANGUAGE' && (
                          <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 bg-amber-100 text-amber-800 font-medium">
                            <AlertTriangle className="w-3 h-3" /> Select Lang
                          </span>
                        )}
                        {row.outcome === 'REJECTED' && (
                          <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 bg-red-100 text-red-800 font-medium">
                            <XCircle className="w-3 h-3" /> Rejected
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap text-slate-700">
                        <div>{row.mapped_department_code || row.department_id || '—'}</div>
                        <div className="text-[10.5px] text-slate-500">
                          {row.target_prisma_status || row.status || '—'}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 min-w-[130px]">
                        {row.outcome !== 'REJECTED' && (row.language_ambiguous || row.language_overridden) ? (
                          <GSelect
                            value={overrides[String(row.rowNumber)] || ''}
                            onChange={(e) =>
                              handleOverrideChange(
                                row.rowNumber,
                                e.target.value as '' | 'en' | 'mr' | 'hi'
                              )
                            }
                            className="py-1 text-[11px]"
                          >
                            <option value="">Choose language…</option>
                            <option value="mr">Marathi (mr)</option>
                            <option value="hi">Hindi (hi)</option>
                            <option value="en">English (en)</option>
                          </GSelect>
                        ) : (
                          <span className="text-slate-700 font-medium">{row.language || '—'}</span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 space-y-0.5 max-w-xs">
                        {row.errors.map((err, i) => (
                          <div key={`e-${i}`} className="text-red-700">• {err}</div>
                        ))}
                        {row.outcome === 'NEEDS_LANGUAGE' && (
                          <div className="text-amber-700">• {row.language_reason}</div>
                        )}
                        {row.warnings.map((w, i) => (
                          <div key={`w-${i}`} className="text-amber-700/90">⚠ {w}</div>
                        ))}
                        {row.errors.length === 0 && row.warnings.length === 0 && row.outcome === 'VALID' && (
                          <div className="text-slate-500 truncate">{row.complaint_preview}</div>
                        )}
                      </td>
                    </tr>
                  ))}
                  {preview.rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-500">
                        No data rows found under row 1 headers in Master_Complaints.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </GModal>
  );
}
