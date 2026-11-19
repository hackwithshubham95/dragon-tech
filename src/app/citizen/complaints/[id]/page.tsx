'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import ComplaintStatusBadge from '@/components/ComplaintStatusBadge';
import ComplaintTimeline from '@/components/ComplaintTimeline';
import { getAvailableNextStates, STATE_METADATA, ComplaintState } from '@/lib/state-machine';
import {
  ArrowLeft,
  Calendar,
  Clock,
  MapPin,
  User,
  Shield,
  AlertTriangle,
  CheckCircle2,
  FileText,
  Wrench,
  Camera,
  RefreshCw,
  Send,
} from 'lucide-react';

export default function ComplaintDetailPage() {
  const params = useParams();
  const router = useRouter();
  const { user } = useAuth();
  const id = params?.id as string;

  const [complaint, setComplaint] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionRemarks, setActionRemarks] = useState('');
  const [selectedNextState, setSelectedNextState] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [transitionError, setTransitionError] = useState('');

  const loadComplaint = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/complaints/${id}`);
      if (!res.ok) {
        throw new Error('Complaint not found or invalid identifier');
      }
      const data = await res.json();
      setComplaint(data.complaint);
    } catch (err: any) {
      setError(err.message || 'Failed to load grievance details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (id) {
      loadComplaint();
    }
  }, [id]);

  const handleStatusChange = async (targetStatus: string) => {
    setUpdatingStatus(true);
    setTransitionError('');

    try {
      const res = await fetch(`/api/complaints/${complaint.id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to_status: targetStatus,
          remarks: actionRemarks || `Administrative action by ${user?.name || 'Officer'}`,
          changed_by_id: user?.id,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update state');
      }

      setActionRemarks('');
      setSelectedNextState('');
      await loadComplaint();
    } catch (err: any) {
      setTransitionError(err.message || 'Status transition failed');
    } finally {
      setUpdatingStatus(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-16 text-center">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-orange-500 border-t-transparent" />
        <p className="text-xs text-slate-500 mt-2 font-medium">Loading grievance record...</p>
      </div>
    );
  }

  if (error || !complaint) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900">Grievance Record Not Found</h2>
        <p className="text-xs text-slate-500">{error || 'Unable to locate complaint with this reference ID.'}</p>
        <Link
          href="/citizen/complaints"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white font-bold text-xs"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Grievances List
        </Link>
      </div>
    );
  }

  const role = user?.role || 'CITIZEN';
  const availableNextStates = getAvailableNextStates(complaint.status, role);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Back button & Token Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <Link
          href="/citizen/complaints"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" /> Back to All Grievances
        </Link>

        <div className="flex items-center gap-2">
          {complaint && (
            <Link
              href={`/citizen/complaints/${complaint.complaint_id}/trace`}
              className="px-3 py-1.5 rounded-lg bg-orange-50 border border-orange-200 text-orange-800 hover:bg-orange-100 text-xs font-bold flex items-center gap-1.5 transition"
            >
              <Shield className="w-3.5 h-3.5 text-orange-600" />
              <span>Decision Trace & Audit</span>
            </Link>
          )}
          <button
            onClick={loadComplaint}
            className="p-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 text-xs flex items-center gap-1"
            title="Refresh record"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* Main Header Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="font-mono text-sm font-extrabold text-slate-900 bg-slate-100 px-3 py-1 rounded-lg border border-slate-200">
                {complaint.complaint_id}
              </span>
              <span className="text-xs font-bold px-2.5 py-1 rounded-md bg-orange-100 text-orange-800 border border-orange-200">
                {complaint.department.name} ({complaint.department.code})
              </span>
              <ComplaintStatusBadge status={complaint.status} size="md" />
              {complaint.sensitive_flag && (
                <span className="text-xs font-bold px-2 py-0.5 rounded bg-red-100 text-red-800 border border-red-300 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" /> SENSITIVE
                </span>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-950 mt-2">
              {complaint.category}
            </h1>
          </div>

          <div className="text-right sm:shrink-0 text-xs">
            <span className="text-slate-400 font-medium block">SLA Target Deadline</span>
            <span className="text-sm font-bold text-slate-900">
              {new Date(complaint.sla_deadline).toLocaleString('en-IN', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </div>
        </div>

        {/* Grievance Body & Location Details */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2">
          <div className="md:col-span-2 space-y-4">
            <div>
              <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">
                Citizen Grievance Description • तक्रार तपशील
              </h4>
              <p className="text-sm text-slate-900 bg-slate-50 p-4 rounded-xl border border-slate-200 leading-relaxed font-medium">
                {complaint.original_text}
              </p>
            </div>

            {/* Evidence photos */}
            {complaint.evidence && complaint.evidence.length > 0 && (
              <div>
                <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-1">
                  <Camera className="w-3.5 h-3.5" /> Attached Photographic Evidence ({complaint.evidence.length})
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {complaint.evidence.map((ev: any) => (
                    <div key={ev.id} className="rounded-xl border border-slate-200 overflow-hidden bg-slate-100">
                      <img
                        src={ev.file_url}
                        alt={ev.caption || 'Evidence'}
                        className="w-full h-44 object-cover"
                      />
                      {ev.caption && (
                        <div className="p-2 text-[11px] text-slate-600 bg-white border-t border-slate-100">
                          {ev.caption}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Metadata Sidebar */}
          <div className="bg-slate-50/80 rounded-xl p-5 border border-slate-200 space-y-3.5 text-xs">
            <div>
              <span className="text-slate-400 font-medium block">Location / Ward</span>
              <span className="font-bold text-slate-900 flex items-center gap-1 mt-0.5">
                <MapPin className="w-3.5 h-3.5 text-slate-500" />
                {complaint.location}
              </span>
              {complaint.zone && (
                <span className="text-[11px] text-slate-600 block mt-0.5">
                  Ward: {complaint.zone.name} ({complaint.zone.zone_code})
                </span>
              )}
            </div>

            <div className="border-t border-slate-200 pt-3">
              <span className="text-slate-400 font-medium block">Urgency / Priority</span>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="font-bold text-slate-900">{complaint.urgency} Urgency</span>
                <span>•</span>
                <span className="font-bold text-slate-700">{complaint.priority} Priority</span>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-3">
              <span className="text-slate-400 font-medium block">Lodged By</span>
              <span className="font-bold text-slate-900 block mt-0.5">
                {complaint.identity_protection_flag ? 'Protected Citizen Identity' : complaint.citizen?.name}
              </span>
              {!complaint.identity_protection_flag && complaint.citizen?.phone && (
                <span className="text-slate-500 text-[11px] block">{complaint.citizen.phone}</span>
              )}
            </div>

            <div className="border-t border-slate-200 pt-3">
              <span className="text-slate-400 font-medium block">Assigned Municipal Officer</span>
              {complaint.assigned_officer ? (
                <div className="mt-0.5">
                  <span className="font-bold text-indigo-900 block">
                    {complaint.assigned_officer.user.name}
                  </span>
                  <span className="text-[11px] text-slate-600 block">
                    {complaint.assigned_officer.designation} (Badge: {complaint.assigned_officer.badge_no})
                  </span>
                </div>
              ) : (
                <span className="text-amber-700 font-semibold block mt-0.5">
                  Pending Supervisor Allocation
                </span>
              )}
            </div>
          </div>
        </div>

        {/* State Machine Action Bar */}
        <div className="border-t border-slate-200 pt-6 mt-4">
          <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-2">
            Permissible Workflow Action for {role.replace('_', ' ')}
          </h4>

          {transitionError && (
            <div className="mb-3 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{transitionError}</span>
            </div>
          )}

          {availableNextStates.length === 0 ? (
            <p className="text-xs text-slate-500 italic">
              No direct actions available in state '{complaint.status}' for current role ({role}).
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row items-center gap-2">
                <input
                  type="text"
                  value={actionRemarks}
                  onChange={(e) => setActionRemarks(e.target.value)}
                  placeholder="Optional remarks or field notes for transition..."
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                {availableNextStates.map((st) => {
                  const meta = STATE_METADATA[st as ComplaintState];
                  return (
                    <button
                      key={st}
                      onClick={() => handleStatusChange(st)}
                      disabled={updatingStatus}
                      className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 transition disabled:opacity-50"
                    >
                      <Send className="w-3 h-3 text-orange-400" />
                      <span>Move to: {meta?.label || st}</span>
                      {meta?.labelMarathi && (
                        <span className="text-[10px] text-slate-400">({meta.labelMarathi})</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Visual Timeline Component */}
      <ComplaintTimeline
        currentStatus={complaint.status}
        statusHistory={complaint.status_history}
        events={complaint.events}
      />
    </div>
  );
}

