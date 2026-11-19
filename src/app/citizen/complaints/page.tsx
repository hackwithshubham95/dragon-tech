'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import ComplaintStatusBadge from '@/components/ComplaintStatusBadge';
import {
  Search,
  Filter,
  PlusCircle,
  Clock,
  MapPin,
  Calendar,
  AlertTriangle,
  ChevronRight,
  Shield,
  Layers,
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
  assigned_officer?: {
    designation: string;
    user: { name: string };
  } | null;
}

export default function MyComplaintsPage() {
  const { user } = useAuth();
  const [complaints, setComplaints] = useState<ComplaintItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');

  useEffect(() => {
    async function fetchComplaints() {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (statusFilter !== 'ALL') params.set('status', statusFilter);
        if (deptFilter !== 'ALL') params.set('department_id', deptFilter);
        if (search.trim()) params.set('search', search.trim());

        const res = await fetch(`/api/complaints?${params.toString()}`);
        if (res.ok) {
          const data = await res.json();
          setComplaints(data.complaints || []);
        }
      } catch (e) {
        console.error('Failed to load complaints', e);
      } finally {
        setLoading(false);
      }
    }
    fetchComplaints();
  }, [statusFilter, deptFilter, search]);

  const now = new Date();

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 text-slate-800 text-xs font-bold mb-1">
            <Layers className="w-3.5 h-3.5 text-slate-600" />
            नागरी तक्रार नोंदवही
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
            Citizen Grievances • तक्रारींची यादी
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            Track active progress, verification status, and SLA deadlines for municipal complaints
          </p>
        </div>

        <Link
          href="/citizen/new"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs uppercase tracking-wider shadow-sm transition"
        >
          <PlusCircle className="w-4 h-4" />
          <span>New Grievance • नवी तक्रार</span>
        </Link>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-col md:flex-row items-center gap-3">
        {/* Search Input */}
        <div className="relative flex-1 w-full">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Token, Category, Area, or Keyword..."
            className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg pl-9 pr-3 py-2.5 focus:bg-white focus:ring-2 focus:ring-orange-500 font-medium"
          />
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
        </div>

        {/* Status Filter */}
        <div className="flex items-center gap-2 w-full md:w-auto">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full md:w-48 text-xs bg-slate-50 border border-slate-300 rounded-lg px-3 py-2.5 focus:bg-white focus:ring-2 focus:ring-orange-500 font-medium"
          >
            <option value="ALL">All Statuses (सर्व स्थिती)</option>
            <option value="REGISTERED">Registered (नोंदणीकृत)</option>
            <option value="TRIAGED">Triaged (वर्गीकृत)</option>
            <option value="ASSIGNED">Assigned (नियुक्त)</option>
            <option value="INSPECTION_PENDING">Inspection Pending (तपासणी)</option>
            <option value="WORK_ASSIGNED">Work Assigned (काम सुरू)</option>
            <option value="RESOLUTION_REPORTED">Resolution Reported</option>
            <option value="CITIZEN_NOTIFIED">Citizen Notified</option>
            <option value="CLOSED">Closed (निवारित)</option>
            <option value="ESCALATED">Escalated (तातडीचे)</option>
          </select>
        </div>
      </div>

      {/* Complaints List */}
      {loading ? (
        <div className="text-center py-16 bg-white rounded-xl border border-slate-200">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-orange-500 border-t-transparent" />
          <p className="text-xs text-slate-500 mt-2 font-medium">Loading municipal complaints...</p>
        </div>
      ) : complaints.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-xl border border-slate-200 p-6 space-y-3">
          <p className="text-sm font-bold text-slate-700">No grievances found matching your criteria</p>
          <p className="text-xs text-slate-500">Try modifying search filters or submit a new grievance.</p>
          <Link
            href="/citizen/new"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-orange-600 text-white font-bold text-xs"
          >
            <PlusCircle className="w-3.5 h-3.5" /> Submit Grievance
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {complaints.map((item) => {
            const isOverdue =
              item.status !== 'CLOSED' &&
              item.status !== 'CANCELLED_WITH_REASON' &&
              new Date(item.sla_deadline) < now;

            return (
              <div
                key={item.id}
                className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs hover:border-slate-300 transition flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                {/* Main Details */}
                <div className="space-y-1.5 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                      {item.complaint_id}
                    </span>
                    <span className="text-xs font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                      {item.department.name}
                    </span>
                    <ComplaintStatusBadge status={item.status} size="sm" />
                    {item.sensitive_flag && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-red-100 text-red-800 border border-red-200 flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" />
                        SENSITIVE
                      </span>
                    )}
                    {isOverdue && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-red-600 text-white animate-pulse">
                        SLA BREACHED
                      </span>
                    )}
                  </div>

                  <h3 className="text-sm font-bold text-slate-900">{item.category}</h3>
                  <p className="text-xs text-slate-600 line-clamp-2">{item.description}</p>

                  <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 pt-1">
                    <span className="flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-slate-400" />
                      {item.location}
                    </span>
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-slate-400" />
                      {new Date(item.created_at).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3 text-slate-400" />
                      SLA Target:{' '}
                      <span className={isOverdue ? 'text-red-600 font-bold' : 'text-slate-700 font-medium'}>
                        {new Date(item.sla_deadline).toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </span>
                    {item.assigned_officer && (
                      <span className="font-medium text-indigo-700">
                        Officer: {item.assigned_officer.user.name} ({item.assigned_officer.designation})
                      </span>
                    )}
                  </div>
                </div>

                {/* Action button */}
                <div className="shrink-0 pt-2 md:pt-0">
                  <Link
                    href={`/citizen/complaints/${item.complaint_id}`}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition w-full md:w-auto"
                  >
                    <span>View Timeline</span>
                    <ChevronRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

