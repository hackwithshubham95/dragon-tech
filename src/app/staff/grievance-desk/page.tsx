'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import ComplaintStatusBadge from '@/components/ComplaintStatusBadge';
import {
  Layers,
  Search,
  Filter,
  CheckCircle2,
  ArrowRight,
  AlertTriangle,
  Building2,
  Send,
  Eye,
  RefreshCw,
  ShieldAlert,
  BookOpen,
  Edit3,
  HelpCircle,
  TrendingUp,
  XCircle,
  UserCheck,
  Bot,
  Shield,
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
  created_at: string;
  sla_deadline: string;
  sensitive_flag: boolean;
  confidence_score?: number | null;
  assigned_officer?: any;
  root_incident_id?: string | null;
  department: { id: string; name: string; code: string };
  citizen: { name: string; phone: string };
}

interface Department {
  id: string;
  code: string;
  name: string;
}

interface HumanReviewItem {
  id: string;
  complaint_id: string;
  review_reason: string;
  status: string;
  created_at: string;
  complaint: {
    id: string;
    complaint_id: string;
    category: string;
    description: string;
    original_text: string;
    location: string;
    urgency: string;
    priority: string;
    status: string;
    confidence_score?: number | null;
    sensitive_flag: boolean;
    department: { id: string; name: string; code: string };
    zone?: { id: string; name: string } | null;
    citizen: { name: string; phone: string };
  };
  ai_extracted?: any;
  historical_precedents?: Array<{
    case_id: string;
    category: string;
    location_zone: string;
    previous_resolution: string;
    previous_resolution_time_hours: number;
    similarity_score: number;
  }>;
}

export default function GrievanceDeskPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'TRIAGE' | 'HUMAN_REVIEW'>('TRIAGE');

  const [complaints, setComplaints] = useState<ComplaintItem[]>([]);
  const [humanReviews, setHumanReviews] = useState<HumanReviewItem[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  // Routing modal state
  const [selectedComplaint, setSelectedComplaint] = useState<ComplaintItem | null>(null);
  const [targetDeptId, setTargetDeptId] = useState('');
  const [targetStatus, setTargetStatus] = useState('TRIAGED');
  const [remarks, setRemarks] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);

  // Human Review Action Modal state
  const [reviewingItem, setReviewingItem] = useState<HumanReviewItem | null>(null);
  const [reviewActionType, setReviewActionType] = useState<
    'APPROVE' | 'MODIFY' | 'REQUEST_INFO' | 'ESCALATE' | 'REJECT' | null
  >(null);
  const [reviewFindings, setReviewFindings] = useState('');
  const [reviewRecommendation, setReviewRecommendation] = useState('');
  const [modCategory, setModCategory] = useState('');
  const [modDeptId, setModDeptId] = useState('');
  const [citizenQuestion, setCitizenQuestion] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [compRes, deptRes, reviewRes] = await Promise.all([
        fetch(`/api/complaints?limit=100`),
        fetch('/api/departments'),
        fetch('/api/human-review?status=PENDING'),
      ]);

      if (compRes.ok) {
        const cData = await compRes.json();
        setComplaints(cData.complaints || []);
      }
      if (deptRes.ok) {
        const dData = await deptRes.json();
        setDepartments(dData.departments || []);
      }
      if (reviewRes.ok) {
        const rData = await reviewRes.json();
        setHumanReviews(rData.reviews || []);
      }
    } catch (e) {
      console.error('Failed to load queue data', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filteredComplaints = complaints.filter((c) => {
    if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
    if (deptFilter !== 'ALL' && c.department.id !== deptFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        c.complaint_id.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.location.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const openRouteModal = (c: ComplaintItem) => {
    setSelectedComplaint(c);
    setTargetDeptId(c.department.id);
    setTargetStatus(c.status === 'REGISTERED' ? 'TRIAGED' : c.status);
    setRemarks('');
    setActionError('');
    setActionSuccess('');
  };

  const handleRouteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedComplaint) return;

    setSubmittingAction(true);
    setActionError('');
    setActionSuccess('');

    try {
      const isDeptChanged = targetDeptId !== selectedComplaint.department.id;
      if (isDeptChanged) {
        await fetch(`/api/complaints/${selectedComplaint.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            department_id: targetDeptId,
            actor_id: user?.id,
            notes: remarks || 'Rerouted during grievance desk triage',
          }),
        });
      }

      const statusRes = await fetch(`/api/complaints/${selectedComplaint.id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to_status: targetStatus,
          remarks: remarks || 'Triage completed by Desk Operator',
          changed_by_id: user?.id,
        }),
      });

      const sData = await statusRes.json();
      if (!statusRes.ok) {
        throw new Error(sData.error || 'Failed to update grievance state');
      }

      setActionSuccess(`Case #${selectedComplaint.complaint_id} updated successfully.`);
      setTimeout(() => {
        setSelectedComplaint(null);
        loadData();
      }, 1200);
    } catch (err: any) {
      setActionError(err.message || 'Action failed');
    } finally {
      setSubmittingAction(false);
    }
  };

  // Handle Human Review Submission
  const handleReviewActionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingItem || !reviewActionType) return;

    setSubmittingAction(true);
    setActionError('');

    try {
      const res = await fetch(`/api/human-review/${reviewingItem.id}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: reviewActionType,
          reviewer_id: user?.id,
          reviewer_role: user?.role || 'GRIEVANCE_DESK_OPERATOR',
          findings: reviewFindings,
          recommendation: reviewRecommendation,
          modified_category: modCategory || undefined,
          modified_department_id: modDeptId || undefined,
          citizen_question: citizenQuestion || undefined,
          rejection_reason: rejectionReason || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Action failed');
      }

      setReviewingItem(null);
      setReviewActionType(null);
      await loadData();
    } catch (err: any) {
      setActionError(err.message || 'Failed to execute review action');
    } finally {
      setSubmittingAction(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-100 text-blue-900 text-xs font-bold mb-1 border border-blue-200">
            <Layers className="w-3.5 h-3.5 text-blue-700" />
            मध्यवर्ती तक्रार निवारण कक्ष • Central Grievance Desk
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
            CFC Inward & Grievance Desk Triage Queue
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Initial review, jurisdictional validation, AI review queue, and manual department routing
          </p>
        </div>

        <button
          onClick={loadData}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold self-start sm:self-auto"
        >
          <RefreshCw className="w-4 h-4" /> Refresh Queue
        </button>
      </div>

      {/* Synthetic Demo Disclaimer Banner */}
      <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            <strong>Simulated Maharashtra Nagarpalika Grievance Desk:</strong> All metrics, citizen profiles, and officer designations represent synthetic demonstration data.
          </span>
        </div>
        <span className="font-mono text-[10px] bg-amber-200/70 text-amber-950 px-2 py-0.5 rounded font-bold uppercase self-start sm:self-auto">
          Synthetic Sandbox
        </span>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Total Intake</span>
          <span className="text-xl font-black text-slate-900 mt-1 block">{complaints.length}</span>
          <span className="text-[10px] text-slate-500">Live city grievances</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Unassigned</span>
          <span className="text-xl font-black text-blue-700 mt-1 block">
            {complaints.filter((c) => ['REGISTERED', 'TRIAGED'].includes(c.status) && !c.assigned_officer).length}
          </span>
          <span className="text-[10px] text-slate-500">Pending allocation</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Human Review</span>
          <span className="text-xl font-black text-purple-700 mt-1 block">{humanReviews.length}</span>
          <span className="text-[10px] text-slate-500">Sensitive / low conf</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Low Confidence</span>
          <span className="text-xl font-black text-amber-700 mt-1 block">
            {complaints.filter((c) => c.confidence_score !== null && c.confidence_score !== undefined && c.confidence_score < 0.85).length}
          </span>
          <span className="text-[10px] text-slate-500">&lt; 85% AI confidence</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Escalated</span>
          <span className="text-xl font-black text-rose-700 mt-1 block">
            {complaints.filter((c) => c.status === 'ESCALATED' || c.urgency === 'EMERGENCY').length}
          </span>
          <span className="text-[10px] text-slate-500">SLA breached / hazard</span>
        </div>

        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Duplicates / Root</span>
          <span className="text-xl font-black text-teal-700 mt-1 block">
            {complaints.filter((c) => c.root_incident_id || c.status === 'DUPLICATE_RELATED').length}
          </span>
          <span className="text-[10px] text-slate-500">Clustered occurrences</span>
        </div>
      </div>

      {/* Tabs: General Triage vs Human Review Queue */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setActiveTab('TRIAGE')}
          className={`px-4 py-2 text-xs font-bold rounded-lg transition flex items-center gap-2 ${
            activeTab === 'TRIAGE'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>General Triage Queue ({filteredComplaints.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('HUMAN_REVIEW')}
          className={`px-4 py-2 text-xs font-bold rounded-lg transition flex items-center gap-2 ${
            activeTab === 'HUMAN_REVIEW'
              ? 'bg-purple-700 text-white shadow-sm ring-2 ring-purple-300'
              : 'bg-purple-50 text-purple-800 hover:bg-purple-100 border border-purple-200'
          }`}
        >
          <ShieldAlert className="w-4 h-4 text-purple-600" />
          <span>Human Review Queue (मानवी पुनरावलोकन)</span>
          <span className="px-1.5 py-0.2 bg-purple-200 text-purple-950 rounded-full text-[10px]">
            {humanReviews.length}
          </span>
        </button>
      </div>

      {/* TAB 1: GENERAL TRIAGE QUEUE */}
      {activeTab === 'TRIAGE' && (
        <div className="space-y-4">
          {/* Filter and Search Bar */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-col md:flex-row items-center gap-3">
            <div className="relative flex-1 w-full">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search queue by token, category, description, ward..."
                className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg pl-9 pr-3 py-2.5 focus:bg-white focus:ring-2 focus:ring-blue-500 font-medium"
              />
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            </div>

            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="w-full md:w-56 text-xs bg-slate-50 border border-slate-300 rounded-lg px-3 py-2.5 focus:bg-white focus:ring-2 focus:ring-blue-500 font-medium"
            >
              <option value="ALL">All Departments (सर्व विभाग)</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.code})
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full md:w-52 text-xs bg-slate-50 border border-slate-300 rounded-lg px-3 py-2.5 focus:bg-white focus:ring-2 focus:ring-blue-500 font-medium"
            >
              <option value="ALL">All Statuses</option>
              <option value="REGISTERED">Pending Triage (REGISTERED)</option>
              <option value="TRIAGED">Triaged</option>
              <option value="HUMAN_REVIEW_REQUIRED">Human Review Required</option>
              <option value="WAITING_FOR_CITIZEN_INFORMATION">Waiting Citizen Info</option>
              <option value="ASSIGNED">Assigned to Dept</option>
            </select>
          </div>

          {/* Queue Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3.5 px-4">Token & Dept</th>
                    <th className="py-3.5 px-4">Grievance Category</th>
                    <th className="py-3.5 px-4">Location / Area</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4">Urgency</th>
                    <th className="py-3.5 px-4">Citizen</th>
                    <th className="py-3.5 px-4 text-right">Triage Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredComplaints.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center py-12 text-slate-500 italic">
                        No grievances currently in this queue.
                      </td>
                    </tr>
                  ) : (
                    filteredComplaints.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/80 transition">
                        <td className="py-3 px-4 font-mono font-bold text-slate-900">
                          <div>
                            <Link
                              href={`/citizen/complaints/${c.complaint_id}`}
                              className="text-blue-600 hover:underline"
                            >
                              {c.complaint_id}
                            </Link>
                          </div>
                          <span className="text-[10px] font-sans px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                            {c.department.code}
                          </span>
                          {c.sensitive_flag && (
                            <span className="ml-1 text-[10px] bg-red-100 text-red-800 font-bold px-1.5 py-0.5 rounded">
                              Sensitive
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-semibold text-slate-900 block">{c.category}</span>
                          <span className="text-[11px] text-slate-500 line-clamp-1">
                            {c.description}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-700">{c.location}</td>
                        <td className="py-3 px-4">
                          <ComplaintStatusBadge status={c.status} size="sm" showMarathi={false} />
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`font-bold text-[10px] px-2 py-0.5 rounded ${
                              c.urgency === 'EMERGENCY'
                                ? 'bg-red-100 text-red-800 border border-red-300 animate-pulse'
                                : c.urgency === 'HIGH'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {c.urgency}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-600 text-[11px]">
                          <div>{c.citizen.name}</div>
                          <div className="text-slate-400">{c.citizen.phone}</div>
                        </td>
                        <td className="py-3 px-4 text-right space-x-1.5">
                          <button
                            onClick={() => openRouteModal(c)}
                            className="px-2.5 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 font-semibold text-[11px] transition"
                          >
                            Triage / Route
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: HUMAN REVIEW QUEUE */}
      {activeTab === 'HUMAN_REVIEW' && (
        <div className="space-y-4">
          <div className="bg-purple-50/70 border border-purple-200 rounded-xl p-4 text-xs text-purple-900 flex items-start gap-2.5">
            <ShieldAlert className="w-5 h-5 text-purple-700 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold block text-sm">
                Mandatory Human Oversight Queue • मानवी पुनरावलोकन कक्ष
              </span>
              Under Municipal Charter SOP, grievances enter this queue when AI confidence is below 75%,
              an illegal dumping / public safety hazard is reported, town-planning enforcement is involved,
              or whistleblower sensitivity is flagged. Authorized personnel must validate or adjust before field allocation.
            </div>
          </div>

          {humanReviews.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500 italic text-xs">
              No pending human review cases. All incoming grievances are successfully routed or verified!
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6">
              {humanReviews.map((item) => (
                <div
                  key={item.id}
                  className="bg-white rounded-2xl border border-purple-200 p-6 shadow-xs space-y-4"
                >
                  {/* Card Header */}
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-mono font-bold text-slate-900">
                        #{item.complaint.complaint_id}
                      </span>
                      <ComplaintStatusBadge status={item.complaint.status} size="sm" />
                      {item.complaint.sensitive_flag && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-red-100 text-red-800 border border-red-200">
                          Sensitive Case
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">
                      Filed by: <strong>{item.complaint.citizen.name}</strong> ({item.complaint.citizen.phone})
                    </div>
                  </div>

                  {/* Trigger Reason */}
                  <div className="p-3 bg-purple-50 rounded-lg text-xs text-purple-950 border border-purple-200 flex items-start gap-2">
                    <span className="font-bold shrink-0">Review Trigger Reason:</span>
                    <span>{item.review_reason}</span>
                  </div>

                  {/* Grievance Content & Extracted AI Fields */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                      <span className="font-bold text-slate-900 block">
                        Original Citizen Text (मूळ तक्रार मजकूर):
                      </span>
                      <p className="text-slate-700 italic">
                        &ldquo;{item.complaint.original_text || item.complaint.description}&rdquo;
                      </p>
                      <div className="text-[11px] text-slate-500 pt-1">
                        <strong>Location:</strong> {item.complaint.location}
                      </div>
                    </div>

                    <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                      <div className="flex items-center justify-between font-bold text-slate-900">
                        <span>AI Recommendation & Confidence:</span>
                        <span className="text-indigo-600 font-bold">
                          {Math.round((item.complaint.confidence_score || 0.85) * 100)}% Confidence
                        </span>
                      </div>
                      <div className="space-y-1 text-slate-700">
                        <div>
                          <strong>Dept:</strong> {item.complaint.department.name} ({item.complaint.department.code})
                        </div>
                        <div>
                          <strong>Category:</strong> {item.complaint.category}
                        </div>
                        <div>
                          <strong>Urgency:</strong> {item.complaint.urgency}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* RAG Precedents Box */}
                  {item.historical_precedents && item.historical_precedents.length > 0 && (
                    <div className="p-3.5 bg-slate-50/70 rounded-xl border border-slate-200 space-y-2">
                      <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5 text-indigo-600" />
                        Top 3 Historical Precedents (RAG Decision Context):
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {item.historical_precedents.map((prec) => (
                          <div
                            key={prec.case_id}
                            className="p-2 bg-white rounded border border-slate-200 text-[11px]"
                          >
                            <div className="font-bold text-slate-900 flex justify-between">
                              <span>#{prec.case_id}</span>
                              <span className="text-indigo-600 font-semibold">
                                {Math.round(prec.similarity_score * 100)}%
                              </span>
                            </div>
                            <p className="text-slate-600 line-clamp-2 mt-1">
                              {prec.previous_resolution}
                            </p>
                            <div className="text-[10px] text-slate-400 mt-1">
                              Resolved in {prec.previous_resolution_time_hours} hrs
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Reviewer Action Buttons */}
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                    <button
                      onClick={() => {
                        setReviewingItem(item);
                        setReviewActionType('APPROVE');
                        setReviewFindings('Verified intake and routing. Approved to proceed to field supervisor.');
                        setReviewRecommendation('Proceed with standard field inspection');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve Recommendation
                    </button>

                    <button
                      onClick={() => {
                        setReviewingItem(item);
                        setReviewActionType('MODIFY');
                        setModCategory(item.complaint.category);
                        setModDeptId(item.complaint.department.id);
                        setReviewFindings('');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs transition flex items-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Modify Classification
                    </button>

                    <button
                      onClick={() => {
                        setReviewingItem(item);
                        setReviewActionType('REQUEST_INFO');
                        setCitizenQuestion('Please specify exact crossroad or landmark to guide the inspection vehicle.');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition flex items-center gap-1"
                    >
                      <HelpCircle className="w-3.5 h-3.5" /> Request Citizen Clarification
                    </button>

                    <button
                      onClick={() => {
                        setReviewingItem(item);
                        setReviewActionType('ESCALATE');
                        setReviewRecommendation('Critical hazard / regulatory dispute requiring executive commissioner direction.');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-xs transition flex items-center gap-1"
                    >
                      <TrendingUp className="w-3.5 h-3.5" /> Escalate to Senior
                    </button>

                    <button
                      onClick={() => {
                        setReviewingItem(item);
                        setReviewActionType('REJECT');
                        setRejectionReason('Report falls outside municipal jurisdiction or is duplicate of commercial private area.');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-neutral-200 hover:bg-neutral-300 text-slate-800 font-bold text-xs transition flex items-center gap-1"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject with Reason
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODAL: Human Review Action Confirmation */}
      {reviewingItem && reviewActionType && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 border-b pb-2 flex items-center justify-between">
              <span>Execute Human Review Action: {reviewActionType}</span>
              <span className="text-xs font-mono text-purple-700 font-bold">
                #{reviewingItem.complaint.complaint_id}
              </span>
            </h3>

            <form onSubmit={handleReviewActionSubmit} className="space-y-4 text-xs">
              {reviewActionType === 'APPROVE' && (
                <div className="p-3 bg-emerald-50 text-emerald-900 rounded-lg">
                  Confirming this action will approve the AI routing and move status to{' '}
                  <strong>TRIAGED</strong> for Department Supervisor assignment.
                </div>
              )}

              {reviewActionType === 'MODIFY' && (
                <div className="space-y-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">
                      Target Department • विभाग:
                    </label>
                    <select
                      value={modDeptId}
                      onChange={(e) => setModDeptId(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg bg-slate-50 font-medium"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">
                      Correct Category • प्रवर्ग:
                    </label>
                    <input
                      type="text"
                      value={modCategory}
                      onChange={(e) => setModCategory(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg font-medium"
                      required
                    />
                  </div>
                </div>
              )}

              {reviewActionType === 'REQUEST_INFO' && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    Question for Citizen (नागरिकास विचारण्याचा प्रश्न):
                  </label>
                  <textarea
                    rows={3}
                    value={citizenQuestion}
                    onChange={(e) => setCitizenQuestion(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg"
                    required
                  />
                </div>
              )}

              {reviewActionType === 'REJECT' && (
                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    Formal Rejection Reason (सकारण रद्द करण्याचे कारण):
                  </label>
                  <textarea
                    rows={3}
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg"
                    required
                  />
                </div>
              )}

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Officer Audit Findings / Remarks:
                </label>
                <input
                  type="text"
                  value={reviewFindings}
                  onChange={(e) => setReviewFindings(e.target.value)}
                  placeholder="Official desk review findings..."
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              {actionError && (
                <div className="p-2.5 bg-red-50 text-red-700 rounded-lg font-semibold">
                  {actionError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setReviewingItem(null);
                    setReviewActionType(null);
                  }}
                  className="px-4 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={submittingAction}
                  className="px-5 py-2 rounded-lg bg-purple-700 hover:bg-purple-800 text-white font-bold transition disabled:opacity-50"
                >
                  {submittingAction ? 'Submitting...' : 'Confirm Action'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: General Triage & Department Routing */}
      {selectedComplaint && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 border-b pb-2 flex items-center justify-between">
              <span>Triage & Route Grievance</span>
              <span className="text-xs font-mono text-blue-700 font-bold">
                #{selectedComplaint.complaint_id}
              </span>
            </h3>

            <form onSubmit={handleRouteSubmit} className="space-y-4 text-xs">
              <div>
                <span className="font-bold text-slate-700 block mb-1">Grievance Summary:</span>
                <p className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-slate-800 italic">
                  &ldquo;{selectedComplaint.description}&rdquo;
                </p>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Assign Department (विभाग वाटप):
                </label>
                <select
                  value={targetDeptId}
                  onChange={(e) => setTargetDeptId(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-slate-50 font-medium"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Set Redressal Status (स्थिती निश्चित करा):
                </label>
                <select
                  value={targetStatus}
                  onChange={(e) => setTargetStatus(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-slate-50 font-medium"
                >
                  <option value="TRIAGED">TRIAGED (तक्रार वर्गीकृत - Ready for Supervisor)</option>
                  <option value="HUMAN_REVIEW_REQUIRED">HUMAN_REVIEW_REQUIRED (मानवी पुनरावलोकन आवश्यक)</option>
                  <option value="WAITING_FOR_CITIZEN_INFORMATION">WAITING_FOR_CITIZEN_INFORMATION (माहितीची प्रतीक्षा)</option>
                  <option value="CANCELLED_WITH_REASON">CANCELLED_WITH_REASON (सकारण रद्द)</option>
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Triage Remarks / Notes:</label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="उदा. SWM विभागाकडे वर्ग केले, प्रभाग १..."
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              {actionError && (
                <div className="p-2.5 bg-red-50 text-red-700 rounded-lg font-semibold">
                  {actionError}
                </div>
              )}
              {actionSuccess && (
                <div className="p-2.5 bg-emerald-50 text-emerald-800 rounded-lg font-semibold">
                  {actionSuccess}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedComplaint(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={submittingAction}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold transition disabled:opacity-50"
                >
                  {submittingAction ? 'Saving...' : 'Confirm Triage'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
