'use client';

import React, { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import AdminShell from '@/components/AdminShell';
import { AccessGate } from '@/components/pages/admin/shared';
import ComplaintStatusBadge from '@/components/ComplaintStatusBadge';
import {
  ArrowLeft,
  Layers,
  MapPin,
  Clock,
  Shield,
  Users,
  ExternalLink,
  CheckCircle2,
  GitMerge,
} from 'lucide-react';

export default function RootIncidentDetailPage() {
  const params = useParams();
  const id = params?.id as string;

  const [incident, setIncident] = useState<any>(null);
  const [reviews, setReviews] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function loadIncident() {
      setLoading(true);
      setError('');
      try {
        const res = await fetch(`/api/root-incidents?id=${encodeURIComponent(id)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Root incident not found');
        setIncident(data.incident);
        setReviews(data.reviews || []);
      } catch (e: any) {
        setError(e.message || 'Failed to load incident');
      } finally {
        setLoading(false);
      }
    }
    if (id) loadIncident();
  }, [id]);

  if (loading) {
    return (
      <AdminShell>
        <AccessGate module="agents_hub">
          <div className="max-w-6xl mx-auto px-4 py-16 text-center">
            <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-indigo-500 border-t-transparent" />
            <p className="text-xs text-slate-500 mt-2">Loading Root Incident cluster...</p>
          </div>
        </AccessGate>
      </AdminShell>
    );
  }

  if (error || !incident) {
    return (
      <AdminShell>
        <AccessGate module="agents_hub">
          <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
            <p className="text-sm font-bold text-red-600">{error || 'Root incident not found'}</p>
            <Link
              href="/staff/agentic-tools"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 hover:underline"
            >
              <ArrowLeft className="w-4 h-4" /> Back to Agentic Console
            </Link>
          </div>
        </AccessGate>
      </AdminShell>
    );
  }

  const complaints: any[] = incident.complaints || [];
  const firstReport = complaints[0]?.created_at;
  const latestReport = complaints[complaints.length - 1]?.created_at;

  return (
    <AdminShell>
      <AccessGate module="agents_hub">
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <Link
          href="/staff/agentic-tools"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Agentic AI Console</span>
        </Link>
        <Link
          href="/staff/supervisor"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 hover:underline"
        >
          <span>Department Supervisor Radar</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </Link>
      </div>

      {/* Header Card */}
      <div className="bg-slate-950 text-white rounded-2xl p-6 border border-slate-800 shadow-lg space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded bg-indigo-500/20 border border-indigo-400/40 text-indigo-300 font-mono font-bold text-xs">
                ROOT INCIDENT #{incident.incident_code}
              </span>
              <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-[11px] font-bold">
                {incident.status}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold">{incident.title}</h1>
            <p className="text-xs text-slate-300">{incident.description}</p>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-center shrink-0">
            <div className="text-2xl font-black text-amber-400">{complaints.length}</div>
            <div className="text-[11px] text-slate-400 font-semibold">Preserved Citizen Tokens</div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-800 text-xs">
          <div>
            <span className="text-slate-400 block text-[10px] uppercase font-bold">Department</span>
            <span className="font-semibold text-white">{incident.department?.name}</span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px] uppercase font-bold">Zone / Ward</span>
            <span className="font-semibold text-white">{incident.zone?.name || 'All Wards'}</span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px] uppercase font-bold">First Reported</span>
            <span className="font-semibold text-white">
              {firstReport ? new Date(firstReport).toLocaleString('en-IN') : 'N/A'}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px] uppercase font-bold">Most Recent Report</span>
            <span className="font-semibold text-white">
              {latestReport ? new Date(latestReport).toLocaleString('en-IN') : 'N/A'}
            </span>
          </div>
        </div>
      </div>

      {/* No Silent Drops Guarantee */}
      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 text-xs text-emerald-900 flex items-center gap-2.5">
        <Shield className="w-4 h-4 text-emerald-700 shrink-0" />
        <span>
          <strong>No Silent Drops Policy Active:</strong> All {complaints.length} linked citizen complaints retain their independent tracking tokens, individual statuses, status histories, and citizen notifications.
        </span>
      </div>

      {/* Linked Individual Complaints */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <GitMerge className="w-4 h-4 text-indigo-600" />
            <span>Individually Trackable Linked Complaints ({complaints.length})</span>
          </h2>
        </div>

        <div className="divide-y divide-slate-200">
          {complaints.map((c) => (
            <div key={c.id} className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/70">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-sm text-indigo-700">#{c.complaint_id}</span>
                  <ComplaintStatusBadge status={c.status} size="sm" />
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                    {c.category}
                  </span>
                </div>
                <p className="text-xs text-slate-700">{c.description}</p>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" /> {c.location}
                  </span>
                  <span className="flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" /> Citizen: {c.citizen?.name || 'Registered Resident'}
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" /> Filed: {new Date(c.created_at).toLocaleString('en-IN')}
                  </span>
                  {c.assigned_officer && (
                    <span className="flex items-center gap-1 text-teal-700 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Officer: {c.assigned_officer.user?.name}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Link
                  href={`/citizen/complaints/${c.complaint_id}`}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                >
                  Open Ticket
                </Link>
                <Link
                  href={`/citizen/complaints/${c.complaint_id}/trace`}
                  className="px-3 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold"
                >
                  Decision Trace
                </Link>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Duplicate Detection Similarity Records */}
      {reviews.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Layers className="w-4 h-4 text-amber-600" />
            <span>Duplicate Detection Audit Matches ({reviews.length})</span>
          </h3>
          <div className="space-y-2">
            {reviews.map((r) => (
              <div key={r.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-bold text-slate-900">
                    #{r.source_complaint?.complaint_id} ↔ #{r.candidate_complaint?.complaint_id}
                  </span>
                  <p className="text-slate-600 mt-0.5">{r.explanation}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                    {Math.round(r.similarity_score * 100)}%
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                    {r.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
      </AccessGate>
    </AdminShell>
  );
}
