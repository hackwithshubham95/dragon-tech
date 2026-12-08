'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import ComplaintStatusBadge from '@/components/ComplaintStatusBadge';
import {
  Shield,
  UserCheck,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Users,
  Search,
  Filter,
  ArrowRight,
  Eye,
  RefreshCw,
  TrendingUp,
  Flame,
  Layers,
  MapPin,
} from 'lucide-react';

interface Officer {
  id: string;
  designation: string;
  badge_no: string;
  user: { id: string; name: string; email: string; phone: string };
}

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
  assigned_officer_id?: string | null;
  assigned_officer?: {
    id: string;
    designation: string;
    user: { name: string };
  } | null;
  department: { id: string; name: string; code: string };
  citizen: { name: string; phone: string };
}

interface SlaRiskItem {
  complaint_id: string;
  category: string;
  status: string;
  sla_duration_hours: number;
  time_elapsed_hours: number;
  percentage_elapsed: number;
  risk_level: 'LOW' | 'MEDIUM' | 'HIGH' | 'BREACHED';
  predicted_breach?: boolean;
  predictive_risk_score?: number;
  prediction_note?: string;
  recommended_intervention?: string;
  reason: string;
  sla_deadline: string;
  department_name?: string;
  assigned_officer_name?: string | null;
}

interface RootIncidentItem {
  id: string;
  incident_code: string;
  title: string;
  description: string;
  status: string;
  created_at: string;
  department: { name: string; code: string };
  zone?: { name: string } | null;
  complaints: Array<{
    id: string;
    complaint_id: string;
    category: string;
    location: string;
    status: string;
    citizen: { name: string; phone: string };
  }>;
}

export default function SupervisorDashboardPage() {
  const { user } = useAuth();
  const [complaints, setComplaints] = useState<ComplaintItem[]>([]);
  const [officers, setOfficers] = useState<Officer[]>([]);
  const [slaRiskData, setSlaRiskData] = useState<{
    counts: { breached: number; high: number; medium: number; low: number };
    all_evaluations: SlaRiskItem[];
  } | null>(null);
  const [rootIncidents, setRootIncidents] = useState<RootIncidentItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [tab, setTab] = useState<'UNASSIGNED' | 'ASSIGNED' | 'SLA_RISK' | 'INCIDENTS'>('UNASSIGNED');

  // Assign modal
  const [assigningComplaint, setAssigningComplaint] = useState<ComplaintItem | null>(null);
  const [selectedOfficerId, setSelectedOfficerId] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState({ error: '', success: '' });

  const loadData = async () => {
    setLoading(true);
    try {
      const [compRes, deptRes, slaRes, incRes] = await Promise.all([
        fetch('/api/complaints?limit=100'),
        fetch('/api/departments'),
        fetch('/api/sla-risks'),
        fetch('/api/root-incidents'),
      ]);

      if (compRes.ok) {
        const cData = await compRes.json();
        setComplaints(cData.complaints || []);
      }

      if (deptRes.ok) {
        const dData = await deptRes.json();
        const allOfficers: Officer[] = [];
        dData.departments?.forEach((d: any) => {
          if (d.officers) allOfficers.push(...d.officers);
        });
        setOfficers(allOfficers);
        if (allOfficers.length > 0) setSelectedOfficerId(allOfficers[0].id);
      }

      if (slaRes.ok) {
        const sData = await slaRes.json();
        setSlaRiskData(sData);
      }

      if (incRes.ok) {
        const iData = await incRes.json();
        setRootIncidents(iData.incidents || []);
      }
    } catch (e) {
      console.error('Failed to load supervisor data', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const unassignedCases = complaints.filter(
    (c) => !c.assigned_officer_id && !['CLOSED', 'CANCELLED_WITH_REASON'].includes(c.status)
  );

  const assignedCases = complaints.filter(
    (c) => Boolean(c.assigned_officer_id) && !['CLOSED', 'CANCELLED_WITH_REASON'].includes(c.status)
  );

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigningComplaint || !selectedOfficerId) return;

    setSubmitting(true);
    setMsg({ error: '', success: '' });

    try {
      const res = await fetch(`/api/complaints/${assigningComplaint.id}/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          officer_id: selectedOfficerId,
          assigned_by_user_id: user?.id,
          notes: notes || 'Allocated for ground remediation by Department Supervisor',
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Assignment failed');
      }

      setMsg({ error: '', success: 'Officer assigned successfully!' });
      setTimeout(() => {
        setAssigningComplaint(null);
        setNotes('');
        loadData();
      }, 1200);
    } catch (err: any) {
      setMsg({ error: err.message || 'Error assigning officer', success: '' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickEscalate = async (complaintId: string) => {
    try {
      const res = await fetch(`/api/complaints/${complaintId}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to_status: 'ESCALATED',
          remarks: 'Escalated by Department Supervisor due to SLA Risk (>75% duration elapsed).',
          changed_by_id: user?.id,
        }),
      });
      if (res.ok) {
        await loadData();
      }
    } catch (e) {
      console.error('Escalation failed', e);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-100 text-indigo-900 text-xs font-bold mb-1 border border-indigo-200">
            <Users className="w-3.5 h-3.5 text-indigo-700" />
            विभाग प्रमुख कार्यक्षेत्र • Department Head Dashboard
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
            Department Operations & Officer Allocation
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Manage incoming triaged cases, allocate junior field engineers, monitor SLA risk radar, and inspect clustered root incidents.
          </p>
        </div>

        <button
          onClick={loadData}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold self-start sm:self-auto"
        >
          <RefreshCw className="w-4 h-4" /> Refresh View
        </button>
      </div>

      {/* Synthetic Demo Disclaimer Banner */}
      <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            <strong>Simulated Maharashtra Nagarpalika Department Supervisor:</strong> All complaint records, SLA risk meters, and officer rosters represent synthetic demonstration data.
          </span>
        </div>
        <span className="font-mono text-[10px] bg-amber-200/70 text-amber-950 px-2 py-0.5 rounded font-bold uppercase self-start sm:self-auto">
          Synthetic Sandbox
        </span>
      </div>

      {/* Department Workflow Pipeline Counters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs">
        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Total Dept</span>
          <span className="text-lg font-black text-slate-900 mt-0.5 block">{complaints.length}</span>
        </div>
        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Assigned</span>
          <span className="text-lg font-black text-indigo-700 mt-0.5 block">{assignedCases.length}</span>
        </div>
        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Inspection</span>
          <span className="text-lg font-black text-amber-700 mt-0.5 block">
            {complaints.filter((c) => c.status === 'INSPECTION_PENDING').length}
          </span>
        </div>
        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Planned</span>
          <span className="text-lg font-black text-cyan-700 mt-0.5 block">
            {complaints.filter((c) => c.status === 'ACTION_PLANNED').length}
          </span>
        </div>
        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Approval</span>
          <span className="text-lg font-black text-purple-700 mt-0.5 block">
            {complaints.filter((c) => c.status === 'APPROVAL_PENDING').length}
          </span>
        </div>
        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">In Progress</span>
          <span className="text-lg font-black text-yellow-700 mt-0.5 block">
            {complaints.filter((c) => c.status === 'WORK_ASSIGNED').length}
          </span>
        </div>
        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Verification</span>
          <span className="text-lg font-black text-teal-700 mt-0.5 block">
            {complaints.filter((c) => c.status === 'VERIFICATION_PENDING').length}
          </span>
        </div>
        <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Resolved</span>
          <span className="text-lg font-black text-emerald-700 mt-0.5 block">
            {complaints.filter((c) => ['CLOSED', 'CITIZEN_NOTIFIED', 'RESOLUTION_REPORTED'].includes(c.status)).length}
          </span>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setTab('UNASSIGNED')}
          className={`px-4 py-2 text-xs font-bold rounded-lg transition flex items-center gap-1.5 ${
            tab === 'UNASSIGNED'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <span>Unassigned Cases ({unassignedCases.length})</span>
        </button>

        <button
          onClick={() => setTab('ASSIGNED')}
          className={`px-4 py-2 text-xs font-bold rounded-lg transition flex items-center gap-1.5 ${
            tab === 'ASSIGNED'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <span>Active Field Cases ({assignedCases.length})</span>
        </button>

        <button
          onClick={() => setTab('SLA_RISK')}
          className={`px-4 py-2 text-xs font-bold rounded-lg transition flex items-center gap-1.5 ${
            tab === 'SLA_RISK'
              ? 'bg-red-600 text-white shadow-sm ring-2 ring-red-200'
              : 'bg-red-50 text-red-700 hover:bg-red-100 border border-red-200'
          }`}
        >
          <Flame className="w-4 h-4 text-red-500" />
          <span>SLA Risk Radar</span>
          {slaRiskData && (
            <span className="px-1.5 py-0.2 bg-red-200 text-red-950 rounded-full text-[10px]">
              {slaRiskData.counts.breached + slaRiskData.counts.high}
            </span>
          )}
        </button>

        <button
          onClick={() => setTab('INCIDENTS')}
          className={`px-4 py-2 text-xs font-bold rounded-lg transition flex items-center gap-1.5 ${
            tab === 'INCIDENTS'
              ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-200'
              : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200'
          }`}
        >
          <Layers className="w-4 h-4 text-blue-600" />
          <span>Clustered Incidents ({rootIncidents.length})</span>
        </button>
      </div>

      {/* TAB 1 & 2: UNASSIGNED & ASSIGNED LISTS */}
      {(tab === 'UNASSIGNED' || tab === 'ASSIGNED') && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3.5 px-4">Token & Dept</th>
                  <th className="py-3.5 px-4">Grievance Particulars</th>
                  <th className="py-3.5 px-4">Location</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4">Allocated Field Engineer</th>
                  <th className="py-3.5 px-4 text-right">Allocation Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(tab === 'UNASSIGNED' ? unassignedCases : assignedCases).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-12 text-slate-500 italic">
                      No complaints in this category.
                    </td>
                  </tr>
                ) : (
                  (tab === 'UNASSIGNED' ? unassignedCases : assignedCases).map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3 px-4 font-mono font-bold text-slate-900">
                        <Link
                          href={`/citizen/complaints/${c.complaint_id}`}
                          className="text-indigo-600 hover:underline"
                        >
                          {c.complaint_id}
                        </Link>
                        <div className="text-[10px] text-slate-400 font-sans">{c.department.code}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-semibold text-slate-900 block">{c.category}</span>
                        <span className="text-[11px] text-slate-500 line-clamp-1">{c.description}</span>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{c.location}</td>
                      <td className="py-3 px-4">
                        <ComplaintStatusBadge status={c.status} size="sm" showMarathi={false} />
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        {c.assigned_officer ? (
                          <div>
                            <span className="font-bold text-slate-900 block">
                              {c.assigned_officer.user.name}
                            </span>
                            <span className="text-[10px] text-slate-500">
                              {c.assigned_officer.designation}
                            </span>
                          </div>
                        ) : (
                          <span className="text-amber-700 font-bold bg-amber-50 px-2 py-0.5 rounded text-[10px] border border-amber-200">
                            Unallocated
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => {
                            setAssigningComplaint(c);
                            setMsg({ error: '', success: '' });
                          }}
                          className="px-3 py-1 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 font-semibold text-[11px] transition"
                        >
                          {c.assigned_officer ? 'Reallocate' : 'Allocate Engineer'}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: SLA RISK RADAR */}
      {tab === 'SLA_RISK' && (
        <div className="space-y-6">
          {/* SLA Metrics Ribbon */}
          {slaRiskData && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="p-4 bg-red-50 border border-red-200 rounded-xl">
                <span className="text-xs font-bold text-red-900 block">SLA Breached (डेडलाईन ओलांडली)</span>
                <span className="text-2xl font-extrabold text-red-700">{slaRiskData.counts.breached}</span>
              </div>
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl">
                <span className="text-xs font-bold text-amber-900 block">High Risk (&gt;75% Passed)</span>
                <span className="text-2xl font-extrabold text-amber-700">{slaRiskData.counts.high}</span>
              </div>
              <div className="p-4 bg-yellow-50 border border-yellow-200 rounded-xl">
                <span className="text-xs font-bold text-yellow-900 block">Medium Risk (50-74%)</span>
                <span className="text-2xl font-extrabold text-yellow-700">{slaRiskData.counts.medium}</span>
              </div>
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl">
                <span className="text-xs font-bold text-emerald-900 block">Low Risk (&lt;50%)</span>
                <span className="text-2xl font-extrabold text-emerald-700">{slaRiskData.counts.low}</span>
              </div>
            </div>
          )}

          {/* SLA Transparent Rule Card */}
          <div className="bg-white rounded-xl border border-red-200 p-4 shadow-2xs text-xs text-slate-700 flex items-start gap-3">
            <Flame className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-slate-900 block">
                Transparent Civic SLA Escalation Policy (नागरी सनद पारदर्शक नियम):
              </span>
              IF 75% or more of the chartered SLA duration has passed without resolution, risk status is flagged as{' '}
              <strong className="text-red-700">HIGH</strong> and an escalation alert is triggered. If time elapsed reaches 100%, the status is{' '}
              <strong className="text-red-800">BREACHED</strong> and prioritized for the Municipal Commissioner.
            </div>
          </div>

          {/* SLA Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {slaRiskData?.all_evaluations
              ?.filter((e) => e.risk_level === 'HIGH' || e.risk_level === 'BREACHED' || e.predicted_breach)
              .map((item) => (
                <div
                  key={item.complaint_id}
                  className={`p-5 rounded-2xl border shadow-xs space-y-3 bg-white ${
                    item.risk_level === 'BREACHED' ? 'border-red-300 ring-1 ring-red-200' : 'border-amber-300'
                  }`}
                >
                  <div className="flex items-center justify-between border-b pb-2">
                    <Link
                      href={`/citizen/complaints/${item.complaint_id}`}
                      className="font-mono font-bold text-slate-900 hover:text-indigo-600"
                    >
                      #{item.complaint_id}
                    </Link>
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                        item.risk_level === 'BREACHED'
                          ? 'bg-red-100 text-red-800 animate-pulse'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {item.risk_level} RISK
                    </span>
                  </div>

                  <div>
                    <span className="text-xs font-bold text-slate-900 block">{item.category}</span>
                    <span className="text-[11px] text-slate-500">Status: {item.status}</span>
                  </div>

                  {/* Progress Bar of Time Elapsed */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-semibold text-slate-600">
                      <span>Time Elapsed: {item.time_elapsed_hours}h / {item.sla_duration_hours}h</span>
                      <span className={item.percentage_elapsed >= 75 ? 'text-red-600 font-bold' : ''}>
                        {item.percentage_elapsed}%
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          item.percentage_elapsed >= 100
                            ? 'bg-red-600'
                            : item.percentage_elapsed >= 75
                            ? 'bg-amber-500'
                            : 'bg-emerald-500'
                        }`}
                        style={{ width: `${Math.min(100, item.percentage_elapsed)}%` }}
                      />
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg border border-slate-100 italic">
                    {item.prediction_note || item.reason}
                  </p>
                  {item.recommended_intervention && (
                    <p className="text-[11px] font-semibold text-indigo-800">
                      Recommended: {item.recommended_intervention}
                    </p>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] text-slate-500">
                      Officer: <strong>{item.assigned_officer_name || 'Unassigned'}</strong>
                    </span>
                    <button
                      onClick={() => handleQuickEscalate(item.complaint_id)}
                      className="px-3 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-[11px] transition shadow-2xs"
                    >
                      Escalate to Commissioner
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* TAB 4: ROOT INCIDENTS & DUPLICATE GROUPINGS */}
      {tab === 'INCIDENTS' && (
        <div className="space-y-6">
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-xs text-blue-900 flex items-start gap-2.5">
            <Layers className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold block text-sm">
                Clustered Incidents & Duplicate Aggregation (गटबद्ध नागरी समस्या)
              </span>
              Multiple citizen reports in the same geographical locality are grouped into a single Root Incident (e.g. INC-1001) for coordinated crew dispatch. In compliance with citizen charter rules, individual complaint tokens remain preserved.
            </div>
          </div>

          {rootIncidents.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500 italic text-xs">
              No active clustered incidents. All complaints are currently distinct.
            </div>
          ) : (
            <div className="space-y-4">
              {rootIncidents.map((inc) => (
                <div
                  key={inc.id}
                  className="bg-white rounded-2xl border border-blue-200 p-6 shadow-xs space-y-4"
                >
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-mono font-extrabold text-blue-950 bg-blue-100 px-2 py-0.5 rounded">
                          #{inc.incident_code}
                        </span>
                        <h3 className="text-sm font-bold text-slate-900">{inc.title}</h3>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">{inc.description}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-lg">
                        {inc.department.code} • {inc.zone?.name || 'General Ward'}
                      </span>
                      <Link
                        href={`/staff/incidents/${inc.incident_code}`}
                        className="text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 px-3 py-1 rounded-lg"
                      >
                        Incident Detail
                      </Link>
                    </div>
                  </div>

                  {/* Clustered Complaints List */}
                  <div className="space-y-2">
                    <span className="text-xs font-bold text-slate-800 block">
                      Grouped Citizen Reports ({inc.complaints.length} Individual Grievances):
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {inc.complaints.map((c) => (
                        <div
                          key={c.id}
                          className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between font-mono font-bold">
                            <Link
                              href={`/citizen/complaints/${c.complaint_id}`}
                              className="text-blue-600 hover:underline"
                            >
                              #{c.complaint_id}
                            </Link>
                            <ComplaintStatusBadge status={c.status} size="sm" showMarathi={false} />
                          </div>
                          <div className="text-slate-700 font-semibold">{c.category}</div>
                          <div className="text-slate-500 text-[11px] flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-slate-400" /> {c.location}
                          </div>
                          <div className="text-[10px] text-slate-400">Citizen: {c.citizen.name}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ALLOCATION MODAL */}
      {assigningComplaint && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 border-b pb-2 flex items-center justify-between">
              <span>Allocate Field Engineer / Sanitary Inspector</span>
              <span className="text-xs font-mono text-indigo-700 font-bold">
                #{assigningComplaint.complaint_id}
              </span>
            </h3>

            <form onSubmit={handleAssignSubmit} className="space-y-4 text-xs">
              <div>
                <span className="font-bold text-slate-700 block mb-1">Grievance:</span>
                <p className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-slate-800">
                  <strong>{assigningComplaint.category}</strong> at {assigningComplaint.location}
                </p>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Select Field Officer / Inspector:
                </label>
                <select
                  value={selectedOfficerId}
                  onChange={(e) => setSelectedOfficerId(e.target.value)}
                  className="w-full p-2.5 border border-slate-300 rounded-lg bg-slate-50 font-medium"
                  required
                >
                  {officers.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.user.name} — {o.designation} (Badge: {o.badge_no})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Special Instructions / Priority Notes:
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="उदा. तात्काळ पाहणी करून पंचनामा सादर करावा..."
                  className="w-full p-2 border border-slate-300 rounded-lg"
                />
              </div>

              {msg.error && (
                <div className="p-2.5 bg-red-50 text-red-700 rounded-lg font-semibold">
                  {msg.error}
                </div>
              )}
              {msg.success && (
                <div className="p-2.5 bg-emerald-50 text-emerald-800 rounded-lg font-semibold">
                  {msg.success}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAssigningComplaint(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold transition disabled:opacity-50"
                >
                  {submitting ? 'Assigning...' : 'Confirm Allocation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
