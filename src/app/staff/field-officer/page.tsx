'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import AdminShell from '@/components/AdminShell';
import { useAuth } from '@/context/AuthContext';
import ComplaintStatusBadge from '@/components/ComplaintStatusBadge';
import {
  Wrench,
  Camera,
  FileCheck,
  CheckCircle2,
  Clock,
  MapPin,
  AlertTriangle,
  ArrowRight,
  ClipboardList,
  Send,
  Eye,
  RefreshCw,
  Shield,
  Layers,
  Check,
  UserCheck,
} from 'lucide-react';

interface ComplaintItem {
  id: string;
  complaint_id: string;
  category: string;
  description: string;
  location: string;
  status: string;
  urgency: string;
  priority: string;
  sla_deadline: string;
  created_at: string;
  sensitive_flag?: boolean;
  department: { name: string; code: string };
  citizen: { name: string; phone: string };
  inspection_reports?: Array<{
    findings: string;
    estimated_cost: number | null;
    recommended_action: string;
    severity?: string;
  }>;
}

export default function FieldOfficerPage() {
  const { user } = useAuth();
  const [complaints, setComplaints] = useState<ComplaintItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterTab, setFilterTab] = useState<'ALL' | 'ASSIGNED' | 'INSPECTION' | 'WORK' | 'COMPLETED'>('ALL');

  // Inspection Checklist Modal State
  const [inspectingItem, setInspectingItem] = useState<ComplaintItem | null>(null);
  const [visitDate, setVisitDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [locationVerified, setLocationVerified] = useState(true);
  const [problemConfirmed, setProblemConfirmed] = useState(true);
  const [severity, setSeverity] = useState('MEDIUM');
  const [requiredWork, setRequiredWork] = useState('');
  const [materialsRequired, setMaterialsRequired] = useState('');
  const [findings, setFindings] = useState('');
  const [estimatedCost, setEstimatedCost] = useState('');
  const [recommendedAction, setRecommendedAction] = useState('');
  const [inspectPhoto, setInspectPhoto] = useState('');
  const [notes, setNotes] = useState('');
  const [requiresContractor, setRequiresContractor] = useState(false);

  // Resolution & Verification Modal State
  const [resolvingItem, setResolvingItem] = useState<ComplaintItem | null>(null);
  const [actionsTaken, setActionsTaken] = useState('');
  const [materialsUsed, setMaterialsUsed] = useState('');
  const [resolvePhoto, setResolvePhoto] = useState('');
  const [isVerified, setIsVerified] = useState(true);
  const [verificationNotes, setVerificationNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState({ error: '', success: '' });

  const loadCases = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/complaints?limit=100');
      if (res.ok) {
        const data = await res.json();
        setComplaints(data.complaints || []);
      }
    } catch (e) {
      console.error('Failed to load field cases', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCases();
  }, []);

  const handleAcceptAssignment = async (item: ComplaintItem) => {
    try {
      const res = await fetch(`/api/complaints/${item.id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to_status: 'INSPECTION_PENDING',
          remarks: `Assignment accepted by Field Officer ${user?.name || 'Junior Engineer'}. Scheduled for on-site inspection.`,
          changed_by_id: user?.id,
        }),
      });
      if (res.ok) {
        loadCases();
      }
    } catch (e) {
      console.error('Failed to accept assignment', e);
    }
  };

  const handleInspectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectingItem || !findings || !recommendedAction) return;

    setSubmitting(true);
    setMsg({ error: '', success: '' });

    try {
      const res = await fetch(`/api/complaints/${inspectingItem.id}/inspect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inspector_id: user?.id,
          visit_date: visitDate,
          location_verified: locationVerified,
          problem_confirmed: problemConfirmed,
          severity,
          required_work: requiredWork,
          materials_required: materialsRequired,
          findings,
          estimated_cost: estimatedCost ? parseFloat(estimatedCost) : null,
          recommended_action: recommendedAction,
          notes,
          evidence_url: inspectPhoto || undefined,
          requires_contractor: requiresContractor,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Inspection submission failed');
      }

      setMsg({
        error: '',
        success: data.requires_approval
          ? `Inspection recorded! Case routed to Senior Sanction Queue (${data.approval_reason})`
          : 'Inspection report recorded successfully!',
      });

      setTimeout(() => {
        setInspectingItem(null);
        resetInspectionForm();
        loadCases();
      }, 1200);
    } catch (err: any) {
      setMsg({ error: err.message, success: '' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvingItem || !actionsTaken) return;

    setSubmitting(true);
    setMsg({ error: '', success: '' });

    try {
      const res = await fetch(`/api/complaints/${resolvingItem.id}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resolved_by_id: user?.id,
          actions_taken: actionsTaken,
          materials_used: materialsUsed,
          evidence_url: resolvePhoto || undefined,
          is_verified: isVerified,
          verification_notes: verificationNotes,
          auto_notify_citizen: true,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Resolution submission failed');
      }

      setMsg({ error: '', success: 'Resolution report submitted and citizen notified!' });
      setTimeout(() => {
        setResolvingItem(null);
        setActionsTaken('');
        setMaterialsUsed('');
        setResolvePhoto('');
        setVerificationNotes('');
        loadCases();
      }, 1200);
    } catch (err: any) {
      setMsg({ error: err.message, success: '' });
    } finally {
      setSubmitting(false);
    }
  };

  const resetInspectionForm = () => {
    setVisitDate(new Date().toISOString().split('T')[0]);
    setLocationVerified(true);
    setProblemConfirmed(true);
    setSeverity('MEDIUM');
    setRequiredWork('');
    setMaterialsRequired('');
    setFindings('');
    setEstimatedCost('');
    setRecommendedAction('');
    setInspectPhoto('');
    setNotes('');
    setRequiresContractor(false);
  };

  // Filter complaints based on active tab
  const filteredComplaints = complaints.filter((c) => {
    if (filterTab === 'ASSIGNED') return c.status === 'ASSIGNED';
    if (filterTab === 'INSPECTION') return c.status === 'INSPECTION_PENDING';
    if (filterTab === 'WORK') return ['ACTION_PLANNED', 'APPROVAL_PENDING', 'WORK_ASSIGNED'].includes(c.status);
    if (filterTab === 'COMPLETED') return ['VERIFICATION_PENDING', 'RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED', 'CLOSED'].includes(c.status);
    return true;
  });

  return (
    <AdminShell>
      <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-teal-100 text-teal-900 text-xs font-bold mb-1">
            <Wrench className="w-3.5 h-3.5 text-teal-700" />
            क्षेत्रीय अभियंता व तपासणी कार्यक्षेत्र
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
            Field Officer Operations • Site Inspection & Resolution
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Accept assignments, conduct physical ground inspection checklists, formulate estimates, and log work completion proof
          </p>
        </div>

        <button
          onClick={loadCases}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold self-start sm:self-auto"
        >
          <RefreshCw className="w-4 h-4" /> Refresh
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap border-b border-slate-200 gap-2">
        <button
          onClick={() => setFilterTab('ALL')}
          className={`pb-2.5 px-3 text-xs font-bold transition border-b-2 ${
            filterTab === 'ALL'
              ? 'border-teal-600 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          All Cases ({complaints.length})
        </button>
        <button
          onClick={() => setFilterTab('ASSIGNED')}
          className={`pb-2.5 px-3 text-xs font-bold transition border-b-2 ${
            filterTab === 'ASSIGNED'
              ? 'border-teal-600 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          New Assignments ({complaints.filter((c) => c.status === 'ASSIGNED').length})
        </button>
        <button
          onClick={() => setFilterTab('INSPECTION')}
          className={`pb-2.5 px-3 text-xs font-bold transition border-b-2 ${
            filterTab === 'INSPECTION'
              ? 'border-teal-600 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          Inspection Pending ({complaints.filter((c) => c.status === 'INSPECTION_PENDING').length})
        </button>
        <button
          onClick={() => setFilterTab('WORK')}
          className={`pb-2.5 px-3 text-xs font-bold transition border-b-2 ${
            filterTab === 'WORK'
              ? 'border-teal-600 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          Action / Work Assigned ({complaints.filter((c) => ['ACTION_PLANNED', 'APPROVAL_PENDING', 'WORK_ASSIGNED'].includes(c.status)).length})
        </button>
        <button
          onClick={() => setFilterTab('COMPLETED')}
          className={`pb-2.5 px-3 text-xs font-bold transition border-b-2 ${
            filterTab === 'COMPLETED'
              ? 'border-teal-600 text-teal-800'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          Verified / Closed ({complaints.filter((c) => ['VERIFICATION_PENDING', 'RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED', 'CLOSED'].includes(c.status)).length})
        </button>
      </div>

      {/* Complaints Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="font-bold text-sm text-slate-900">
            Assigned Field Cases ({filteredComplaints.length} records)
          </h3>
          <span className="text-xs text-slate-500">
            Field Officer: <strong className="text-slate-800">{user?.name}</strong>
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4">Token & Dept</th>
                <th className="py-3 px-4">Grievance Issue</th>
                <th className="py-3 px-4">Location</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">SLA Deadline</th>
                <th className="py-3 px-4 text-right">Field Workflow Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredComplaints.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-10 text-slate-500 italic">
                    No field cases in this filter category.
                  </td>
                </tr>
              ) : (
                filteredComplaints.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80 transition">
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-900">
                      {item.complaint_id}
                      <span className="block text-[10px] text-teal-700 font-normal">
                        {item.department.code}
                      </span>
                    </td>

                    <td className="py-3.5 px-4">
                      <span className="font-bold text-slate-900 block">{item.category}</span>
                      <span className="text-slate-500 line-clamp-1 max-w-xs">{item.description}</span>
                    </td>

                    <td className="py-3.5 px-4 text-slate-700 max-w-[160px] truncate">
                      {item.location}
                    </td>

                    <td className="py-3.5 px-4">
                      <ComplaintStatusBadge status={item.status} size="sm" showMarathi={false} />
                    </td>

                    <td className="py-3.5 px-4 font-medium text-slate-700">
                      {new Date(item.sla_deadline).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                        day: '2-digit',
                        month: 'short',
                      })}
                    </td>

                    <td className="py-3.5 px-4 text-right space-x-1.5 shrink-0">
                      {/* Step 1: Accept Assignment */}
                      {item.status === 'ASSIGNED' && (
                        <button
                          onClick={() => handleAcceptAssignment(item)}
                          className="px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-800 hover:bg-indigo-100 font-bold text-xs inline-flex items-center gap-1"
                          title="Accept Assignment"
                        >
                          <UserCheck className="w-3.5 h-3.5" /> Accept
                        </button>
                      )}

                      {/* Step 2: Inspection Checklist */}
                      {['ASSIGNED', 'INSPECTION_PENDING'].includes(item.status) && (
                        <button
                          onClick={() => {
                            setInspectingItem(item);
                            resetInspectionForm();
                            setMsg({ error: '', success: '' });
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-amber-50 text-amber-800 hover:bg-amber-100 font-bold text-xs inline-flex items-center gap-1"
                          title="Conduct Site Inspection Checklist"
                        >
                          <ClipboardList className="w-3.5 h-3.5" /> Inspect Checklist
                        </button>
                      )}

                      {/* Step 3: Work Order & Resolution Report */}
                      {['ACTION_PLANNED', 'APPROVAL_PENDING', 'WORK_ASSIGNED', 'VERIFICATION_PENDING'].includes(item.status) && (
                        <button
                          onClick={() => {
                            setResolvingItem(item);
                            setMsg({ error: '', success: '' });
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 hover:bg-emerald-100 font-bold text-xs inline-flex items-center gap-1"
                          title="Submit Work Resolution & Evidence"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Work Proof & Resolve
                        </button>
                      )}

                      {/* Decision Trace Link */}
                      <Link
                        href={`/citizen/complaints/${item.complaint_id}/trace`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 inline-flex items-center"
                        title="View Full Decision Trace & Audit"
                      >
                        <Shield className="w-3.5 h-3.5 text-slate-500" />
                      </Link>

                      <Link
                        href={`/citizen/complaints/${item.complaint_id}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 inline-flex items-center"
                        title="View case details"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Field Inspection Checklist Modal */}
      {inspectingItem && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-amber-600" />
                  Municipal Field Inspection Checklist • स्थळ पाहणी अहवाल
                </h3>
                <span className="font-mono text-xs text-slate-500">
                  #{inspectingItem.complaint_id} • {inspectingItem.category} • Location: {inspectingItem.location}
                </span>
              </div>
              <button
                onClick={() => setInspectingItem(null)}
                className="text-slate-400 hover:text-slate-600 font-bold text-base"
              >
                ✕
              </button>
            </div>

            {msg.error && (
              <div className="p-3 rounded-lg bg-red-50 text-red-800 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                <span>{msg.error}</span>
              </div>
            )}

            {msg.success && (
              <div className="p-3 rounded-lg bg-emerald-50 text-emerald-800 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{msg.success}</span>
              </div>
            )}

            <form onSubmit={handleInspectSubmit} className="space-y-4 text-xs">
              {/* Row 1: Visit Date & Verification Checkboxes */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <div>
                  <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Visit Date • तारीख <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    value={visitDate}
                    onChange={(e) => setVisitDate(e.target.value)}
                    className="w-full text-xs bg-white border border-slate-300 rounded-lg p-2 font-medium"
                    required
                  />
                </div>

                <div className="flex items-center gap-2 pt-4">
                  <input
                    type="checkbox"
                    id="loc_verified"
                    checked={locationVerified}
                    onChange={(e) => setLocationVerified(e.target.checked)}
                    className="w-4 h-4 rounded text-teal-600 focus:ring-teal-500"
                  />
                  <label htmlFor="loc_verified" className="font-bold text-slate-700 cursor-pointer">
                    Location Verified on Ground (स्थळ निश्चिती केली)
                  </label>
                </div>

                <div className="flex items-center gap-2 pt-4">
                  <input
                    type="checkbox"
                    id="prob_confirmed"
                    checked={problemConfirmed}
                    onChange={(e) => setProblemConfirmed(e.target.checked)}
                    className="w-4 h-4 rounded text-teal-600 focus:ring-teal-500"
                  />
                  <label htmlFor="prob_confirmed" className="font-bold text-slate-700 cursor-pointer">
                    Problem Confirmed (तक्रार खरी असल्याचे आढळले)
                  </label>
                </div>
              </div>

              {/* Row 2: Severity & Estimated Cost */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Severity Level • तीव्रतेची पातळी
                  </label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value)}
                    className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg p-2.5 font-medium"
                  >
                    <option value="LOW">LOW — Minor routine nuisance</option>
                    <option value="MEDIUM">MEDIUM — Standard municipal maintenance</option>
                    <option value="HIGH">HIGH — Public obstruction / moderate hazard</option>
                    <option value="CRITICAL">CRITICAL — Severe health / life risk</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Estimated Cost (₹ INR) • अंदाजित खर्च
                  </label>
                  <input
                    type="number"
                    value={estimatedCost}
                    onChange={(e) => setEstimatedCost(e.target.value)}
                    placeholder="e.g. 15000 (> ₹25,000 triggers Senior Approval Gate)"
                    className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg p-2.5 font-medium"
                  />
                  <span className="text-[10px] text-slate-500">
                    * Costs &gt; ₹25,000 automatically require Additional Commissioner approval.
                  </span>
                </div>
              </div>

              {/* Row 3: Findings */}
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Site Findings & Ground Observations • प्रत्यक्ष पाहणीतील निरीक्षणे <span className="text-red-500">*</span>
                </label>
                <textarea
                  value={findings}
                  onChange={(e) => setFindings(e.target.value)}
                  rows={2}
                  placeholder="Describe ground verification, structural defects, accumulated debris volume, affected citizens..."
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg p-2.5 font-medium"
                  required
                />
              </div>

              {/* Row 4: Required Work & Materials */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Required Work Scope • आवश्यक काम
                  </label>
                  <input
                    type="text"
                    value={requiredWork}
                    onChange={(e) => setRequiredWork(e.target.value)}
                    placeholder="e.g. Excavation, pipeline joint replacement, backfilling"
                    className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg p-2.5 font-medium"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Materials Required • लागणारे साहित्य
                  </label>
                  <input
                    type="text"
                    value={materialsRequired}
                    onChange={(e) => setMaterialsRequired(e.target.value)}
                    placeholder="e.g. 100mm DI collar, stone aggregate, bitumen patch"
                    className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg p-2.5 font-medium"
                  />
                </div>
              </div>

              {/* Row 5: Recommended Action Plan */}
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Recommended Action Plan • शिफारस केलेली कृती <span className="text-red-500">*</span>
                </label>
                <textarea
                  value={recommendedAction}
                  onChange={(e) => setRecommendedAction(e.target.value)}
                  rows={2}
                  placeholder="e.g. Deploy Ward sanitation crew with vacuum tanker; replace damaged drain grating"
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg p-2.5 font-medium"
                  required
                />
              </div>

              {/* Row 6: Photos, Contractor Checkbox & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Inspection Photo Evidence URL
                  </label>
                  <input
                    type="url"
                    value={inspectPhoto}
                    onChange={(e) => setInspectPhoto(e.target.value)}
                    placeholder="https://images.unsplash.com/..."
                    className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg p-2.5 font-mono"
                  />
                </div>

                <div className="flex items-center gap-2 pt-4">
                  <input
                    type="checkbox"
                    id="req_contractor"
                    checked={requiresContractor}
                    onChange={(e) => setRequiresContractor(e.target.checked)}
                    className="w-4 h-4 rounded text-purple-600 focus:ring-purple-500"
                  />
                  <label htmlFor="req_contractor" className="font-bold text-slate-700 cursor-pointer">
                    Requires Empanelled Contractor (कंत्राटदाराची आवश्यकता)
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setInspectingItem(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold flex items-center gap-1.5"
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  {submitting ? 'Submitting...' : 'Submit Inspection Report'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Work Completion & Resolution Modal */}
      {resolvingItem && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Work Completion & Verification Report • काम पूर्णत्व व निवारण अहवाल
                </h3>
                <span className="font-mono text-xs text-slate-500">
                  #{resolvingItem.complaint_id} • {resolvingItem.category}
                </span>
              </div>
              <button
                onClick={() => setResolvingItem(null)}
                className="text-slate-400 hover:text-slate-600 font-bold text-base"
              >
                ✕
              </button>
            </div>

            {msg.error && (
              <div className="p-3 rounded-lg bg-red-50 text-red-800 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                <span>{msg.error}</span>
              </div>
            )}

            {msg.success && (
              <div className="p-3 rounded-lg bg-emerald-50 text-emerald-800 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{msg.success}</span>
              </div>
            )}

            <form onSubmit={handleResolveSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Actions Taken on Site • प्रत्यक्ष केलेली कारवाई <span className="text-red-500">*</span>
                </label>
                <textarea
                  value={actionsTaken}
                  onChange={(e) => setActionsTaken(e.target.value)}
                  rows={3}
                  placeholder="Describe repair, cleaning, component replacement, and functional test conducted..."
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg p-2.5 font-medium"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Materials Used • वापरलेले साहित्य
                  </label>
                  <input
                    type="text"
                    value={materialsUsed}
                    onChange={(e) => setMaterialsUsed(e.target.value)}
                    placeholder="e.g. 50kg cold mix asphalt, 1 LED driver 65W"
                    className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg p-2.5 font-medium"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Post-Work Proof Photo URL
                  </label>
                  <input
                    type="url"
                    value={resolvePhoto}
                    onChange={(e) => setResolvePhoto(e.target.value)}
                    placeholder="https://images.unsplash.com/..."
                    className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg p-2.5 font-mono"
                  />
                </div>
              </div>

              {/* Site Verification Checklist */}
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="is_verified_check"
                    checked={isVerified}
                    onChange={(e) => setIsVerified(e.target.checked)}
                    className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                  />
                  <label htmlFor="is_verified_check" className="font-bold text-slate-800 cursor-pointer">
                    Site Verification Passed (कामाची प्रत्यक्ष पाहणी करून समाधानकारक काम झाल्याची खात्री केली)
                  </label>
                </div>

                <div>
                  <label className="block font-semibold text-slate-600 text-[11px] mb-0.5">
                    Verification Notes & Observations
                  </label>
                  <input
                    type="text"
                    value={verificationNotes}
                    onChange={(e) => setVerificationNotes(e.target.value)}
                    placeholder="e.g. Water flow restored, no leakages observed, citizen informed on ground"
                    className="w-full text-xs bg-white border border-slate-300 rounded-lg p-2 font-medium"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setResolvingItem(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {submitting ? 'Submitting...' : 'File Work Completion & Notify Citizen'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </div>
    </AdminShell>
  );
}
