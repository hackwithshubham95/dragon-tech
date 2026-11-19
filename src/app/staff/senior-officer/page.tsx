'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import ComplaintStatusBadge from '@/components/ComplaintStatusBadge';
import {
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Clock,
  Shield,
  Eye,
  Send,
  RefreshCw,
  Award,
  Layers,
  RotateCcw,
  Building,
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
  sensitive_flag: boolean;
  department: { name: string; code: string };
  citizen: { name: string; phone: string };
  inspection_reports?: Array<{
    id: string;
    findings: string;
    estimated_cost: number | null;
    recommended_action: string;
    severity?: string;
    required_work?: string;
  }>;
}

export default function SeniorOfficerPage() {
  const { user } = useAuth();
  const [complaints, setComplaints] = useState<ComplaintItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'APPROVAL_QUEUE' | 'ESCALATED' | 'SENSITIVE_CLOSURE'>('APPROVAL_QUEUE');

  // Approval Modal State
  const [approvingItem, setApprovingItem] = useState<ComplaintItem | null>(null);
  const [decision, setDecision] = useState<'APPROVED' | 'REJECTED' | 'RETURNED_FOR_CORRECTION'>('APPROVED');
  const [contractorOrCrew, setContractorOrCrew] = useState('Municipal Ward Maintenance Crew');
  const [comments, setComments] = useState('');

  // Sensitive Closure Modal State
  const [closingItem, setClosingItem] = useState<ComplaintItem | null>(null);
  const [closureRemarks, setClosureRemarks] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState({ error: '', success: '' });

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/complaints?limit=100');
      if (res.ok) {
        const data = await res.json();
        setComplaints(data.complaints || []);
      }
    } catch (e) {
      console.error('Failed to load senior desk', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const now = new Date();

  // 1. Approval Queue (Cases awaiting senior financial/technical approval)
  const approvalCases = complaints.filter(
    (c) =>
      c.status === 'APPROVAL_PENDING' ||
      c.status === 'HUMAN_REVIEW_REQUIRED' ||
      (c.inspection_reports?.[0]?.estimated_cost && c.inspection_reports[0].estimated_cost > 25000 && c.status === 'ACTION_PLANNED')
  );

  // 2. Escalated & SLA Breaches
  const escalatedCases = complaints.filter(
    (c) =>
      c.status === 'ESCALATED' ||
      c.urgency === 'EMERGENCY' ||
      c.priority === 'CRITICAL' ||
      (new Date(c.sla_deadline) < now && !['CLOSED', 'CANCELLED_WITH_REASON'].includes(c.status))
  );

  // 3. Sensitive Oversight Cases (Sensitive complaints awaiting senior verification & closure)
  const sensitiveClosureCases = complaints.filter(
    (c) =>
      c.sensitive_flag &&
      ['RESOLUTION_REPORTED', 'CITIZEN_NOTIFIED', 'VERIFICATION_PENDING'].includes(c.status)
  );

  const displayList =
    activeTab === 'APPROVAL_QUEUE'
      ? approvalCases
      : activeTab === 'ESCALATED'
      ? escalatedCases
      : sensitiveClosureCases;

  const handleDecisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvingItem) return;

    if ((decision === 'REJECTED' || decision === 'RETURNED_FOR_CORRECTION') && !comments.trim()) {
      setMsg({ error: 'Remarks are mandatory when rejecting or returning for correction.', success: '' });
      return;
    }

    setSubmitting(true);
    setMsg({ error: '', success: '' });

    try {
      const res = await fetch(`/api/complaints/${approvingItem.id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          approver_id: user?.id,
          decision,
          approval_type: 'WORK_ORDER',
          comments: comments || `${decision} by Senior Officer`,
          contractor_or_crew: contractorOrCrew,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Approval action failed');
      }

      setMsg({
        error: '',
        success:
          decision === 'APPROVED'
            ? `Work order ${data.work_order?.order_code || ''} sanctioned and work assigned!`
            : decision === 'RETURNED_FOR_CORRECTION'
            ? 'Case returned to field officer for estimate/scope correction.'
            : 'Case proposal rejected with recorded administrative reason.',
      });

      setTimeout(() => {
        setApprovingItem(null);
        setComments('');
        loadData();
      }, 1200);
    } catch (err: any) {
      setMsg({ error: err.message, success: '' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSensitiveCloseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closingItem) return;

    setSubmitting(true);
    setMsg({ error: '', success: '' });

    try {
      const res = await fetch(`/api/complaints/${closingItem.id}/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          closed_by_id: user?.id,
          closure_remarks: closureRemarks || 'Senior executive sign-off: Resolution verified on ground in compliance with statutory policy.',
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Closure sign-off failed');
      }

      setMsg({ error: '', success: `Sensitive case #${closingItem.complaint_id} formally closed with senior audit sign-off!` });
      setTimeout(() => {
        setClosingItem(null);
        setClosureRemarks('');
        loadData();
      }, 1200);
    } catch (err: any) {
      setMsg({ error: err.message, success: '' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-100 text-rose-900 text-xs font-bold mb-1">
            <Award className="w-3.5 h-3.5 text-rose-700" />
            अतिरिक्त आयुक्त / वरिष्ठ अधिकारी दालन
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
            Senior Executive Oversight & Approval Queue
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Sanction capital expenditure (&gt; ₹25,000), authorize road & bridge works, and conduct mandatory oversight on sensitive cases
          </p>
        </div>

        <button
          onClick={loadData}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold self-start sm:self-auto"
        >
          <RefreshCw className="w-4 h-4" /> Refresh
        </button>
      </div>

      {/* Synthetic Demo Disclaimer Banner */}
      <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            <strong>Simulated Maharashtra Nagarpalika Senior Secretariat:</strong> All city-wide indicators, financial expenditure sanctions, and compliance metrics represent synthetic demonstration data.
          </span>
        </div>
        <span className="font-mono text-[10px] bg-amber-200/70 text-amber-950 px-2 py-0.5 rounded font-bold uppercase self-start sm:self-auto">
          Synthetic Sandbox
        </span>
      </div>

      {/* City-Wide Executive Summary KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">City Grievances</span>
          <span className="text-xl font-black text-slate-900 mt-1 block">{complaints.length}</span>
          <span className="text-[10px] text-slate-500">Total inward tokens</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Resolution Rate</span>
          <span className="text-xl font-black text-emerald-700 mt-1 block">
            {complaints.length > 0
              ? `${Math.round((complaints.filter((c) => c.status === 'CLOSED').length / complaints.length) * 100)}%`
              : '0%'}
          </span>
          <span className="text-[10px] text-slate-500">Citizen verified closed</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">SLA Breaches</span>
          <span className="text-xl font-black text-rose-700 mt-1 block">
            {complaints.filter((c) => new Date(c.sla_deadline) < now && !['CLOSED', 'CANCELLED_WITH_REASON'].includes(c.status)).length}
          </span>
          <span className="text-[10px] text-slate-500">Overdue red flags</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Escalated Cases</span>
          <span className="text-xl font-black text-red-700 mt-1 block">{escalatedCases.length}</span>
          <span className="text-[10px] text-slate-500">Emergency / priority</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">&gt; ₹25k Sanctions</span>
          <span className="text-xl font-black text-purple-700 mt-1 block">
            {complaints.filter((c) => c.inspection_reports?.[0]?.estimated_cost && c.inspection_reports[0].estimated_cost > 25000).length}
          </span>
          <span className="text-[10px] text-slate-500">Executive gate orders</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Sensitive Oversight</span>
          <span className="text-xl font-black text-amber-700 mt-1 block">
            {complaints.filter((c) => c.sensitive_flag).length}
          </span>
          <span className="text-[10px] text-slate-500">Statutory protection</span>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap border-b border-slate-200 gap-4">
        <button
          onClick={() => setActiveTab('APPROVAL_QUEUE')}
          className={`pb-3 text-xs font-bold transition flex items-center gap-2 border-b-2 ${
            activeTab === 'APPROVAL_QUEUE'
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 text-indigo-600" />
          <span>Sanction & Approval Queue ({approvalCases.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('ESCALATED')}
          className={`pb-3 text-xs font-bold transition flex items-center gap-2 border-b-2 ${
            activeTab === 'ESCALATED'
              ? 'border-rose-600 text-rose-700'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <AlertTriangle className="w-4 h-4 text-rose-600" />
          <span>Escalations & SLA Breaches ({escalatedCases.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('SENSITIVE_CLOSURE')}
          className={`pb-3 text-xs font-bold transition flex items-center gap-2 border-b-2 ${
            activeTab === 'SENSITIVE_CLOSURE'
              ? 'border-amber-600 text-amber-700'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Shield className="w-4 h-4 text-amber-600" />
          <span>Sensitive Closure Review ({sensitiveClosureCases.length})</span>
        </button>
      </div>

      {/* Cases Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4">Token & Dept</th>
                <th className="py-3 px-4">Category & Details</th>
                <th className="py-3 px-4">Location</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Estimated Cost / Gate</th>
                <th className="py-3 px-4 text-right">Executive Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayList.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-10 text-slate-500 italic">
                    No cases currently pending in this senior queue.
                  </td>
                </tr>
              ) : (
                displayList.map((item) => {
                  const latestReport = item.inspection_reports?.[0];
                  const cost = latestReport?.estimated_cost;
                  const isHighCost = cost && cost > 25000;

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-900">
                        {item.complaint_id}
                        <span className="block text-[10px] text-rose-700 font-normal">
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

                      <td className="py-3.5 px-4 space-y-1">
                        {cost ? (
                          <span className={`font-mono font-bold block ${isHighCost ? 'text-purple-700' : 'text-slate-700'}`}>
                            ₹{cost.toLocaleString('en-IN')}
                          </span>
                        ) : (
                          <span className="text-slate-400 italic">Estimate pending</span>
                        )}

                        <div className="flex flex-wrap gap-1">
                          {isHighCost && (
                            <span className="text-[10px] font-bold text-purple-800 bg-purple-100 px-1.5 py-0.5 rounded">
                              &gt; ₹25k Sanction
                            </span>
                          )}
                          {item.sensitive_flag && (
                            <span className="text-[10px] font-bold text-red-800 bg-red-100 px-1.5 py-0.5 rounded">
                              Sensitive
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right space-x-1.5 shrink-0">
                        {activeTab === 'SENSITIVE_CLOSURE' ? (
                          <button
                            onClick={() => {
                              setClosingItem(item);
                              setClosureRemarks('');
                              setMsg({ error: '', success: '' });
                            }}
                            className="px-3 py-1.5 rounded-lg bg-amber-50 text-amber-800 hover:bg-amber-100 font-bold text-xs inline-flex items-center gap-1"
                          >
                            <Shield className="w-3.5 h-3.5 text-amber-700" /> Review & Close
                          </button>
                        ) : (
                          <button
                            onClick={() => {
                              setApprovingItem(item);
                              setDecision('APPROVED');
                              setComments('');
                              setMsg({ error: '', success: '' });
                            }}
                            className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 font-bold text-xs inline-flex items-center gap-1"
                          >
                            <Award className="w-3.5 h-3.5" /> Sanction / Gate
                          </button>
                        )}

                        <Link
                          href={`/citizen/complaints/${item.complaint_id}/trace`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 inline-flex items-center"
                          title="Full Decision Trace & Audit"
                        >
                          <Shield className="w-4 h-4 text-slate-500" />
                        </Link>

                        <Link
                          href={`/citizen/complaints/${item.complaint_id}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 inline-flex items-center"
                          title="Case View"
                        >
                          <Eye className="w-4 h-4" />
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Senior Executive Sanction Modal */}
      {approvingItem && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Award className="w-4 h-4 text-rose-600" />
                  Executive Sanction & Approval Gate • प्रशासकीय व आर्थिक मंजुरी
                </h3>
                <span className="font-mono text-xs text-slate-500">
                  #{approvingItem.complaint_id} • {approvingItem.category}
                </span>
              </div>
              <button
                onClick={() => setApprovingItem(null)}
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

            {/* Inspection Context Card */}
            {approvingItem.inspection_reports?.[0] && (
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs space-y-1.5">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-slate-700">Field Inspection Findings:</span>
                  {approvingItem.inspection_reports[0].estimated_cost && (
                    <span className="font-mono font-bold text-purple-700 text-sm">
                      ₹{approvingItem.inspection_reports[0].estimated_cost.toLocaleString('en-IN')}
                    </span>
                  )}
                </div>
                <p className="text-slate-600 italic">
                  "{approvingItem.inspection_reports[0].findings}"
                </p>
                <div className="text-[11px] text-slate-500">
                  Recommended Action: <strong className="text-slate-700">{approvingItem.inspection_reports[0].recommended_action}</strong>
                </div>
              </div>
            )}

            <form onSubmit={handleDecisionSubmit} className="space-y-4 text-xs">
              {/* Decision Selector: Approved, Rejected, Returned for Correction */}
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-2">
                  Executive Decision • निर्णय <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setDecision('APPROVED')}
                    className={`p-3 rounded-xl border text-center transition flex flex-col items-center justify-center gap-1 ${
                      decision === 'APPROVED'
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-900 font-bold shadow-xs'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <CheckCircle2 className={`w-4 h-4 ${decision === 'APPROVED' ? 'text-emerald-600' : 'text-slate-400'}`} />
                    <span>Approve & Sanction</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDecision('RETURNED_FOR_CORRECTION')}
                    className={`p-3 rounded-xl border text-center transition flex flex-col items-center justify-center gap-1 ${
                      decision === 'RETURNED_FOR_CORRECTION'
                        ? 'border-amber-500 bg-amber-50 text-amber-900 font-bold shadow-xs'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <RotateCcw className={`w-4 h-4 ${decision === 'RETURNED_FOR_CORRECTION' ? 'text-amber-600' : 'text-slate-400'}`} />
                    <span>Return for Correction</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDecision('REJECTED')}
                    className={`p-3 rounded-xl border text-center transition flex flex-col items-center justify-center gap-1 ${
                      decision === 'REJECTED'
                        ? 'border-red-500 bg-red-50 text-red-900 font-bold shadow-xs'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <XCircle className={`w-4 h-4 ${decision === 'REJECTED' ? 'text-red-600' : 'text-slate-400'}`} />
                    <span>Reject with Reason</span>
                  </button>
                </div>
              </div>

              {/* Contractor or Municipal Crew Selection if Approved */}
              {decision === 'APPROVED' && (
                <div>
                  <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Assign Execution Agency / Contractor • काम वाटप
                  </label>
                  <select
                    value={contractorOrCrew}
                    onChange={(e) => setContractorOrCrew(e.target.value)}
                    className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg p-2.5 font-medium"
                  >
                    <option value="Municipal Ward Maintenance Crew">Municipal Ward Maintenance Crew (विभागीय पथक)</option>
                    <option value="M/s Sahyadri Civil Infra Contractors (Empanelled)">M/s Sahyadri Civil Infra Contractors (कंत्राटदार)</option>
                    <option value="M/s Maharashtra Electricals & Lighting Works">M/s Maharashtra Electricals & Lighting Works</option>
                    <option value="Swachhata Rapid Action Team (SWM)">Swachhata Rapid Action Team (SWM)</option>
                  </select>
                </div>
              )}

              {/* Administrative Remarks / Reason */}
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Administrative Sanction Remarks & Conditions • शेरे व अटी <span className="text-red-500">*</span>
                </label>
                <textarea
                  value={comments}
                  onChange={(e) => setComments(e.target.value)}
                  rows={3}
                  placeholder={
                    decision === 'APPROVED'
                      ? 'Administrative and financial sanction accorded subject to field measurement and quality verification.'
                      : decision === 'RETURNED_FOR_CORRECTION'
                      ? 'Specify reasons for return: e.g. Revise cost estimate; verify drainage slope on ground first.'
                      : 'Provide statutory reason for rejection: e.g. Outside municipal corporation statutory limit / private dispute.'
                  }
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg p-2.5 font-medium"
                  required={decision !== 'APPROVED'}
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setApprovingItem(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`px-5 py-2 rounded-lg text-white font-bold flex items-center gap-1.5 ${
                    decision === 'APPROVED'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : decision === 'RETURNED_FOR_CORRECTION'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  <Award className="w-3.5 h-3.5" />
                  {submitting ? 'Recording Sanction...' : `Confirm ${decision.replace(/_/g, ' ')}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Sensitive Case Review & Closure Modal */}
      {closingItem && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Shield className="w-4 h-4 text-amber-600" />
                  Sensitive Case Closure Review • संवेदनशील प्रकरण निवारण मान्यता
                </h3>
                <span className="font-mono text-xs text-slate-500">
                  #{closingItem.complaint_id} • {closingItem.category}
                </span>
              </div>
              <button
                onClick={() => setClosingItem(null)}
                className="text-slate-400 hover:text-slate-600 font-bold text-base"
              >
                ✕
              </button>
            </div>

            <div className="p-3 rounded-lg bg-amber-50 text-amber-900 text-xs border border-amber-200">
              <strong className="block mb-1">Statutory Requirement:</strong>
              Sensitive, whistleblower, or statutory enforcement cases can only be officially closed with Additional Municipal Commissioner / Senior Officer authorization after independent ground verification.
            </div>

            <form onSubmit={handleSensitiveCloseSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Senior Closure Remarks & Verification Findings <span className="text-red-500">*</span>
                </label>
                <textarea
                  value={closureRemarks}
                  onChange={(e) => setClosureRemarks(e.target.value)}
                  rows={3}
                  placeholder="e.g. Ground inspection and legal panchnama verified. Nuisance removed and site restored. Case approved for formal closure."
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg p-2.5 font-medium"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setClosingItem(null)}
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
                  {submitting ? 'Closing...' : 'Approve & Formally Close'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
