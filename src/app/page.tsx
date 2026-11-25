'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  PlusCircle,
  Search,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Building2,
  PhoneCall,
  FileCheck,
  ChevronRight,
  TrendingUp,
  MapPin,
  Sparkles,
} from 'lucide-react';
import ComplaintStatusBadge from '@/components/ComplaintStatusBadge';

interface ComplaintItem {
  id: string;
  complaint_id: string;
  category: string;
  description: string;
  location: string;
  status: string;
  urgency: string;
  created_at: string;
  department: { name: string; code: string };
}

interface Metrics {
  totalComplaints: number;
  closedCount: number;
  activeCount: number;
  escalatedCount: number;
  slaBreachedCount: number;
  departments: Array<{ id: string; name: string; code: string; complaintsCount: number }>;
}

export default function HomePage() {
  const router = useRouter();
  const [trackToken, setTrackToken] = useState('');
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [recentComplaints, setRecentComplaints] = useState<ComplaintItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      try {
        const [metricsRes, complaintsRes] = await Promise.all([
          fetch('/api/admin/metrics'),
          fetch('/api/complaints?limit=6'),
        ]);

        if (metricsRes.ok) {
          const mData = await metricsRes.json();
          setMetrics(mData);
        }

        if (complaintsRes.ok) {
          const cData = await complaintsRes.json();
          setRecentComplaints(cData.complaints || []);
        }
      } catch (e) {
        console.error('Error loading home data:', e);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, []);

  const handleTrackSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (trackToken.trim()) {
      router.push(`/citizen/complaints/${trackToken.trim().toUpperCase()}`);
    }
  };

  return (
    <div className="space-y-10 pb-16">
      {/* Hero Section */}
      <section className="bg-gradient-to-b from-orange-50 via-white to-slate-50 border-b border-orange-100/60 pt-10 pb-14 px-4 sm:px-6">
        <div className="max-w-5xl mx-auto text-center space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-orange-100 text-orange-900 text-xs font-bold border border-orange-200">
            <span className="w-2 h-2 rounded-full bg-orange-600 animate-ping" />
            महाराष्ट्र शासन • नागरी तक्रार निवारण सेवा (JanSahayak AI)
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold text-slate-950 tracking-tight leading-tight">
            नागरिक तक्रार निवारण प्रणाली <br />
            <span className="text-orange-600">Simulated Municipal Grievance Redressal</span>
          </h1>

          <p className="text-base sm:text-lg text-slate-600 max-w-3xl mx-auto">
            Report municipal grievances for Solid Waste, Sanitation, Potable Water, PWD Roads, and
            Street Lighting. Transparent real-time tracking from citizen lodging to field verification.
          </p>

          {/* Quick Action Buttons */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Link
              href="/citizen/new"
              className="w-full sm:w-auto px-6 py-3.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm shadow-md transition flex items-center justify-center gap-2 group"
            >
              <PlusCircle className="w-5 h-5 group-hover:scale-110 transition" />
              <span>तक्रार नोंदवा • Submit Grievance</span>
            </Link>

            <Link
              href="/agents"
              className="w-full sm:w-auto px-6 py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-md transition flex items-center justify-center gap-2 group"
            >
              <Sparkles className="w-5 h-5 text-amber-300 group-hover:scale-110 transition" />
              <span>Agent 2 & 3 Command Studio</span>
            </Link>

            <Link
              href="/trace"
              className="w-full sm:w-auto px-6 py-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm border border-slate-700 shadow-xs transition flex items-center justify-center gap-2"
            >
              <TrendingUp className="w-5 h-5 text-emerald-400" />
              <span>Live Trace Hub</span>
            </Link>
          </div>

          {/* Token Tracking Box */}
          <div className="max-w-xl mx-auto pt-4">
            <form onSubmit={handleTrackSubmit} className="flex items-center gap-2 bg-white p-2 rounded-2xl border border-slate-300 shadow-sm focus-within:ring-2 focus-within:ring-orange-500">
              <div className="pl-3 text-slate-400">
                <Search className="w-5 h-5" />
              </div>
              <input
                type="text"
                value={trackToken}
                onChange={(e) => setTrackToken(e.target.value)}
                placeholder="Track with Token (e.g. MH-MC-2026-00101)..."
                className="w-full text-sm bg-transparent border-none focus:outline-none text-slate-900 placeholder-slate-400 font-medium"
              />
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs uppercase tracking-wider shrink-0 transition"
              >
                Track
              </button>
            </form>
          </div>

          {/* HackFusion Evaluator Quick Presets Box */}
          <div className="max-w-4xl mx-auto pt-4 text-left bg-gradient-to-r from-slate-900 to-indigo-950 p-4 rounded-2xl border border-indigo-900/50 shadow-md text-slate-100">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-800 mb-3">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  HackFusion 4.0 1-Click Evaluator Showcase
                </span>
              </div>
              <span className="text-[11px] text-slate-400 font-mono">
                Mandatory Test Scenarios Pre-loaded
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <Link
                href="/citizen/complaints/MH-MC-2026-DEMO-01/trace"
                className="bg-slate-950/80 hover:bg-slate-900 p-2.5 rounded-xl border border-slate-800 hover:border-emerald-500/60 transition group flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold text-emerald-400 uppercase">Scenario 1</span>
                    <span className="text-[10px] font-mono text-slate-400">DEMO-01</span>
                  </div>
                  <p className="text-xs font-bold text-white group-hover:text-emerald-300 transition">
                    Routine Intake & RAG Memory
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                    High confidence (0.93) solid waste grievance retrieving 3 compactor precedents.
                  </p>
                </div>
                <div className="mt-2 text-[10px] text-emerald-400 font-semibold flex items-center gap-1">
                  <span>Inspect Decision Trace</span>
                  <ChevronRight className="w-3 h-3 group-hover:translate-x-0.5 transition" />
                </div>
              </Link>

              <Link
                href="/citizen/complaints/MH-MC-2026-DEMO-02/trace"
                className="bg-slate-950/80 hover:bg-slate-900 p-2.5 rounded-xl border border-slate-800 hover:border-rose-500/60 transition group flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold text-rose-400 uppercase">Scenario 2</span>
                    <span className="text-[10px] font-mono text-slate-400">DEMO-02</span>
                  </div>
                  <p className="text-xs font-bold text-white group-hover:text-rose-300 transition">
                    Sensitive Whistleblower (A2 Gate)
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                    Chemical dumping report with photo. Auto-close strictly blocked; requires Senior panchnama.
                  </p>
                </div>
                <div className="mt-2 text-[10px] text-rose-400 font-semibold flex items-center gap-1">
                  <span>Inspect Safety Gate Trace</span>
                  <ChevronRight className="w-3 h-3 group-hover:translate-x-0.5 transition" />
                </div>
              </Link>

              <Link
                href="/staff/supervisor"
                className="bg-slate-950/80 hover:bg-slate-900 p-2.5 rounded-xl border border-slate-800 hover:border-amber-500/60 transition group flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold text-amber-400 uppercase">Scenario 3</span>
                    <span className="text-[10px] font-mono text-slate-400">INC-1001</span>
                  </div>
                  <p className="text-xs font-bold text-white group-hover:text-amber-300 transition">
                    Clustered Incident & SLA Escalation
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                    3 complaints clustered under INC-1001. SLA at 83.3% triggers &gt;75% risk radar.
                  </p>
                </div>
                <div className="mt-2 text-[10px] text-amber-400 font-semibold flex items-center gap-1">
                  <span>View Supervisor Radar</span>
                  <ChevronRight className="w-3 h-3 group-hover:translate-x-0.5 transition" />
                </div>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Municipal Workflow Explainer */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-4 mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                8-Stage Official Municipal Redressal Process • नागरी सनद प्रक्रिया
              </h2>
              <p className="text-xs text-slate-500">
                Every grievance moves through verified departmental stages according to Maharashtra Nagarpalika SOP
              </p>
            </div>
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
              Citizen Charter Standard
            </span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3 text-center text-xs">
            {[
              { num: '01', title: 'Citizen / CFC', sub: 'नोंदणी', icon: '📝' },
              { num: '02', title: 'Grievance Desk', sub: 'वर्गीकरण', icon: '🔍' },
              { num: '03', title: 'Dept Head', sub: 'विभाग वाटप', icon: '🏛️' },
              { num: '04', title: 'Field Inspector', sub: 'स्थळ तपासणी', icon: '👷' },
              { num: '05', title: 'Work Order', sub: 'काम सुरू', icon: '🛠️' },
              { num: '06', title: 'Engineer Check', sub: 'पडताळणी', icon: '✅' },
              { num: '07', title: 'Citizen Notice', sub: 'नागरिक सूचना', icon: '📱' },
              { num: '08', title: 'Audit Closure', sub: 'निवारण बंद', icon: '🎉' },
            ].map((st) => (
              <div key={st.num} className="bg-slate-50 rounded-xl p-3 border border-slate-100 flex flex-col items-center">
                <span className="text-xl mb-1">{st.icon}</span>
                <span className="text-[10px] font-bold text-orange-600">{st.num}</span>
                <span className="font-bold text-slate-800">{st.title}</span>
                <span className="text-[10px] text-slate-500">{st.sub}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Live Redressal Metrics (Clear Demo Data Label) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-slate-900">
              Municipal Portal Status & Redressal Performance
            </h2>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
              DEMO DATA
            </span>
          </div>
          <span className="text-xs text-slate-500 hidden sm:inline">
            Active Municipal Division: Chhatrapati Sambhajinagar / Pune Zone
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Total Grievances</span>
              <FileCheck className="w-4 h-4 text-slate-400" />
            </div>
            <div className="text-2xl font-black text-slate-900 mt-2">
              {metrics ? metrics.totalComplaints : '--'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">Recorded in municipal registry</div>
          </div>

          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Active In Process</span>
              <Clock className="w-4 h-4 text-amber-500" />
            </div>
            <div className="text-2xl font-black text-amber-600 mt-2">
              {metrics ? metrics.activeCount : '--'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">Under investigation & repair</div>
          </div>

          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Successfully Resolved</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            </div>
            <div className="text-2xl font-black text-emerald-600 mt-2">
              {metrics ? metrics.closedCount : '--'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">Closed with citizen verification</div>
          </div>

          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">Escalated / High Urgency</span>
              <AlertTriangle className="w-4 h-4 text-rose-500" />
            </div>
            <div className="text-2xl font-black text-rose-600 mt-2">
              {metrics ? metrics.escalatedCount : '--'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">Under Additional Commissioner review</div>
          </div>
        </div>
      </section>

      {/* 5 Core Municipal Departments */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6">
        <h2 className="text-base font-bold text-slate-900 mb-4">
          Covered Municipal Departments • प्रमुख नागरी विभाग
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {[
            {
              code: 'SWM',
              name: 'Solid Waste Management',
              nameMr: 'घनकचरा व्यवस्थापन',
              desc: 'Door-to-door ghanta-gadi, overflowing bins, open dumps',
              icon: '🚛',
              badge: '24h SLA',
            },
            {
              code: 'SAN',
              name: 'Sanitation & Drainage',
              nameMr: 'स्वच्छता व सांडपाणी',
              desc: 'Gutter choke-up, stormwater drains, chamber overflow',
              icon: '🚰',
              badge: '12h SLA',
            },
            {
              code: 'WTR',
              name: 'Water Supply',
              nameMr: 'पाणी पुरवठा विभाग',
              desc: 'Distribution stoppage, pipeline leakage, contamination',
              icon: '💧',
              badge: '12h SLA',
            },
            {
              code: 'PWD',
              name: 'Public Works (PWD)',
              nameMr: 'सार्वजनिक बांधकाम',
              desc: 'Road potholes, asphalt crater repair, pavement slabs',
              icon: '🚧',
              badge: '48h SLA',
            },
            {
              code: 'ELE',
              name: 'Street Lighting & Poles',
              nameMr: 'विद्युत व पथदिवे',
              desc: 'Fused lamps, dark roads, leaning electrical poles',
              icon: '💡',
              badge: '6h SLA',
            },
          ].map((d) => (
            <div
              key={d.code}
              className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs hover:border-orange-300 transition flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-2xl">{d.icon}</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                    {d.badge}
                  </span>
                </div>
                <h3 className="text-sm font-bold text-slate-900 leading-snug">{d.name}</h3>
                <p className="text-[11px] font-medium text-orange-700">{d.nameMr}</p>
                <p className="text-xs text-slate-500 mt-2">{d.desc}</p>
              </div>

              <Link
                href={`/citizen/new?dept=${d.code}`}
                className="mt-4 inline-flex items-center text-xs font-bold text-orange-600 hover:text-orange-700"
              >
                File in this Dept <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* Recent Public Grievance Feed */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Recent Grievances in Ward Areas • नुकत्याच नोंदवलेल्या तक्रारी
            </h2>
            <p className="text-xs text-slate-500">Public transparency feed of municipal citizen requests</p>
          </div>
          <Link
            href="/citizen/complaints"
            className="text-xs font-bold text-orange-600 hover:text-orange-700 flex items-center gap-1"
          >
            View All <ChevronRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {recentComplaints.map((item) => (
            <Link
              key={item.id}
              href={`/citizen/complaints/${item.complaint_id}`}
              className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs hover:shadow-md transition block space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-slate-800">
                  {item.complaint_id}
                </span>
                <ComplaintStatusBadge status={item.status} size="sm" />
              </div>

              <div>
                <h4 className="text-sm font-bold text-slate-900 line-clamp-1">
                  {item.category}
                </h4>
                <p className="text-xs text-slate-600 line-clamp-2 mt-1">
                  {item.description}
                </p>
              </div>

              <div className="text-[11px] text-slate-500 flex items-center justify-between pt-2 border-t border-slate-100">
                <span className="flex items-center gap-1 truncate max-w-[200px]">
                  <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                  {item.location}
                </span>
                <span className="font-semibold text-slate-700 shrink-0">
                  {item.department.code}
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

