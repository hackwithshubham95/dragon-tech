'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  PlusCircle,
  Search,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  Building2,
  PhoneCall,
  FileCheck,
  ChevronRight,
  TrendingUp,
  MapPin,
  Sparkles,
  Mic,
  ShieldCheck,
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
    <div className="space-y-10 pb-16 bg-[#F8FAFC]">
      {/* Official Indian Government Split Hero Section (Clean White, Saffron, Green & Charcoal) */}
      <section className="bg-white border-b border-slate-200 pt-8 pb-12 px-4 sm:px-6 shadow-xs">
        <div className="max-w-7xl mx-auto space-y-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            {/* Left Column: Official Title, Actions & Token Search */}
            <div className="lg:col-span-7 space-y-5 text-left">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded bg-orange-50 text-orange-900 text-xs font-bold border border-orange-200">
                <span className="w-2 h-2 rounded-full bg-orange-600" />
                महाराष्ट्र शासन • नागरी तक्रार निवारण सेवा (JanSahayak AI)
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-slate-900 tracking-tight leading-tight">
                नागरिक तक्रार निवारण प्रणाली <br />
                <span className="text-orange-600">Official Municipal Grievance Redressal</span>
              </h1>

              <p className="text-sm sm:text-base text-slate-600 max-w-2xl leading-relaxed">
                Report municipal grievances for Solid Waste, Sanitation, Potable Water, PWD Roads, and
                Street Lighting under Maharashtra Citizen Charter (नागरी सनद) with verified officer inspection.
              </p>

              {/* Quick Action Buttons */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href="/citizen/chat"
                  className="px-5 py-3 rounded-lg bg-[#15803D] hover:bg-emerald-800 text-white font-bold text-sm shadow-sm transition-colors inline-flex items-center gap-2"
                >
                  <Mic className="w-4 h-4" />
                  <span>AI Voice &amp; Chat • बोलून तक्रार द्या</span>
                </Link>

                <Link
                  href="/citizen/new"
                  className="px-5 py-3 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm shadow-sm transition-colors inline-flex items-center gap-2"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>तक्रार नोंदवा • Grievance Form</span>
                </Link>

                <Link
                  href="/agents"
                  className="px-5 py-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm shadow-sm transition-colors inline-flex items-center gap-2"
                >
                  <Sparkles className="w-4 h-4 text-orange-400" />
                  <span>Agent Workbench</span>
                </Link>

                <Link
                  href="/trace"
                  className="px-4 py-3 rounded-lg bg-white hover:bg-slate-50 text-slate-800 font-bold text-sm border border-slate-300 shadow-xs transition-colors inline-flex items-center gap-2"
                >
                  <TrendingUp className="w-4 h-4 text-orange-600" />
                  <span>Live Trace Hub</span>
                </Link>
              </div>

              {/* Token Tracking Box */}
              <div className="max-w-xl pt-2">
                <form onSubmit={handleTrackSubmit} className="flex items-center gap-2 bg-[#F8FAFC] p-1.5 rounded-xl border border-slate-300 shadow-xs focus-within:ring-2 focus-within:ring-orange-500 focus-within:bg-white">
                  <div className="pl-3 text-slate-400">
                    <Search className="w-4 h-4" />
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
                    className="px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs uppercase tracking-wider shrink-0 transition-colors cursor-pointer"
                  >
                    Track
                  </button>
                </form>
              </div>
            </div>

            {/* Right Column: Official Indian Civic Photo Card */}
            <div className="lg:col-span-5">
              <div className="bg-white rounded-xl border border-slate-200 shadow-md overflow-hidden">
                <div className="relative aspect-[16/10] w-full bg-slate-100">
                  <img
                    src="/images/indian-govt-hero.jpg"
                    alt="Maharashtra Municipal Corporation Civic Building with Indian National Flag"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="grid grid-cols-3 h-1 w-full">
                  <div className="bg-orange-600" />
                  <div className="bg-white" />
                  <div className="bg-[#15803D]" />
                </div>
                <div className="p-3.5 bg-slate-50 flex items-center justify-between gap-2 text-xs border-t border-slate-200">
                  <div>
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-orange-600" />
                      <span>Maharashtra Nagarpalika • नागरी सेवा कक्ष</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Citizen Charter Compliant • 24x7 Helpline: <strong className="text-slate-700">1800-120-8040</strong>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-emerald-50 text-[#15803D] border border-emerald-200 text-[10px] font-bold shrink-0">
                    नागरी सनद
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* HackFusion Evaluator Quick Presets Card (Institutional White) */}
          <div className="text-left bg-[#F8FAFC] p-4 sm:p-5 rounded-xl border border-slate-200 shadow-xs text-slate-800">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-200 mb-3">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#15803D]" />
                <span className="text-xs font-bold uppercase tracking-wider text-slate-900">
                  HackFusion 4.0 Verification Scenarios (1-Click Showcase)
                </span>
              </div>
              <span className="text-[11px] text-slate-500 font-mono">
                Synthetic Charter Scenarios
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Link
                href="/citizen/complaints/MH-MC-2026-DEMO-01/trace"
                className="bg-white hover:bg-slate-50 p-3 rounded-lg border border-slate-200 border-l-4 border-l-[#15803D] hover:shadow-sm transition-all group flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold text-[#15803D] uppercase">Scenario 1</span>
                    <span className="text-[10px] font-mono text-slate-500">DEMO-01</span>
                  </div>
                  <p className="text-xs font-bold text-slate-900 group-hover:text-orange-700 transition-colors">
                    Routine Intake &amp; RAG Memory
                  </p>
                  <p className="text-[11px] text-slate-600 mt-1 line-clamp-2">
                    High confidence (0.93) solid waste grievance retrieving 3 compactor precedents.
                  </p>
                </div>
                <div className="mt-2 text-[10px] text-[#15803D] font-bold flex items-center gap-1">
                  <span>Inspect Decision Trace</span>
                  <ChevronRight className="w-3 h-3" />
                </div>
              </Link>

              <Link
                href="/citizen/complaints/MH-MC-2026-DEMO-02/trace"
                className="bg-white hover:bg-slate-50 p-3 rounded-lg border border-slate-200 border-l-4 border-l-red-600 hover:shadow-sm transition-all group flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold text-red-700 uppercase">Scenario 2</span>
                    <span className="text-[10px] font-mono text-slate-500">DEMO-02</span>
                  </div>
                  <p className="text-xs font-bold text-slate-900 group-hover:text-orange-700 transition-colors">
                    Sensitive Whistleblower (A2 Gate)
                  </p>
                  <p className="text-[11px] text-slate-600 mt-1 line-clamp-2">
                    Chemical dumping report with photo. Auto-close strictly blocked; requires Senior panchnama.
                  </p>
                </div>
                <div className="mt-2 text-[10px] text-red-700 font-bold flex items-center gap-1">
                  <span>Inspect Safety Gate Trace</span>
                  <ChevronRight className="w-3 h-3" />
                </div>
              </Link>

              <Link
                href="/staff/supervisor"
                className="bg-white hover:bg-slate-50 p-3 rounded-lg border border-slate-200 border-l-4 border-l-orange-500 hover:shadow-sm transition-all group flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold text-orange-700 uppercase">Scenario 3</span>
                    <span className="text-[10px] font-mono text-slate-500">INC-1001</span>
                  </div>
                  <p className="text-xs font-bold text-slate-900 group-hover:text-orange-700 transition-colors">
                    Clustered Incident &amp; SLA Escalation
                  </p>
                  <p className="text-[11px] text-slate-600 mt-1 line-clamp-2">
                    3 complaints clustered under INC-1001. SLA at 83.3% triggers &gt;75% risk radar.
                  </p>
                </div>
                <div className="mt-2 text-[10px] text-orange-700 font-bold flex items-center gap-1">
                  <span>View Supervisor Radar</span>
                  <ChevronRight className="w-3 h-3" />
                </div>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Paradigm Shift: Traditional Portals vs JanSahayak Agentic AI Redressal */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-orange-700">
                PARADIGM SHIFT • AGENTIC REDRESSAL ECOSYSTEM
              </span>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 mt-0.5">
                How JanSahayak AI Transforms Traditional Submit-and-Wait Grievance Portals
              </h2>
            </div>
            <Link
              href="/staff/agentic-tools"
              className="text-xs font-bold text-slate-800 hover:text-orange-700 inline-flex items-center gap-1 shrink-0"
            >
              <ShieldCheck className="w-4 h-4 text-[#15803D]" />
              <span>Inspect Agents 04–06 Console</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="rounded-lg border border-red-200 bg-red-50/40 p-4 space-y-2.5">
              <div className="font-bold text-red-800 flex items-center gap-2 text-sm">
                <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                <span>Traditional Submit-and-Wait Portals</span>
              </div>
              <ul className="space-y-1.5 text-slate-700">
                <li>• Rigid submit-and-wait forms requiring manual field selection</li>
                <li>• Language barriers &amp; lost colloquial Marathi/Hindi nuances</li>
                <li>• Siloed departments with manual dispatch &amp; routing delays</li>
                <li>• Duplicate complaints silently choke operator queues</li>
                <li>• Reactive triage only after statutory SLA deadlines breach</li>
              </ul>
            </div>

            <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-4 space-y-2.5">
              <div className="font-bold text-[#15803D] flex items-center gap-2 text-sm">
                <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                <span>JanSahayak Agentic AI Redressal</span>
              </div>
              <ul className="space-y-1.5 text-slate-800 font-medium">
                <li>• Conversational voice + text intake in Marathi, Hindi &amp; English</li>
                <li>• Structures messy colloquial complaints with citizen confirmation</li>
                <li>• Vector RAG memory referencing 800 past precedents &amp; SOPs</li>
                <li>• Semantic duplicate clustering preserves every citizen token</li>
                <li>• Proactive SLA breach alerts &amp; autonomous routing with human review gates</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Municipal Workflow Explainer */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="gov-card rounded-xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-4 mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                8-Stage Official Municipal Redressal Process • नागरी सनद प्रक्रिया
              </h2>
              <p className="text-xs text-slate-500">
                Every grievance moves through verified departmental stages according to Maharashtra Nagarpalika SOP
              </p>
            </div>
            <span className="text-xs font-semibold px-2.5 py-1 rounded bg-slate-100 text-slate-700 border border-slate-200">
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
              <div key={st.num} className="bg-[#F8FAFC] rounded-lg p-3 border border-slate-200 flex flex-col items-center hover:border-orange-300 transition-colors">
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
              Municipal Portal Status &amp; Redressal Performance
            </h2>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
              DEMO DATA
            </span>
          </div>
          <span className="text-xs text-slate-500 hidden sm:inline">
            Active Municipal Division: Chhatrapati Sambhajinagar / Pune Zone
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="gov-card p-5 rounded-xl border-t-4 border-t-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">Total Grievances</span>
              <FileCheck className="w-4 h-4 text-slate-500" />
            </div>
            <div className="text-2xl font-black text-slate-900 mt-2">
              {metrics ? metrics.totalComplaints : '--'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">Recorded in municipal registry</div>
          </div>

          <div className="gov-card p-5 rounded-xl border-t-4 border-t-orange-500">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">Active In Process</span>
              <Clock className="w-4 h-4 text-orange-500" />
            </div>
            <div className="text-2xl font-black text-orange-700 mt-2">
              {metrics ? metrics.activeCount : '--'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">Under investigation &amp; repair</div>
          </div>

          <div className="gov-card p-5 rounded-xl border-t-4 border-t-[#15803D]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">Successfully Resolved</span>
              <CheckCircle2 className="w-4 h-4 text-[#15803D]" />
            </div>
            <div className="text-2xl font-black text-[#15803D] mt-2">
              {metrics ? metrics.closedCount : '--'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">Closed with citizen verification</div>
          </div>

          <div className="gov-card p-5 rounded-xl border-t-4 border-t-red-600">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">Escalated / High Urgency</span>
              <AlertTriangle className="w-4 h-4 text-red-600" />
            </div>
            <div className="text-2xl font-black text-red-700 mt-2">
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
              className="gov-card rounded-xl p-4 hover:border-orange-300 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-2xl">{d.icon}</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                    {d.badge}
                  </span>
                </div>
                <h3 className="text-sm font-bold text-slate-900 leading-snug">{d.name}</h3>
                <p className="text-[11px] font-semibold text-orange-700">{d.nameMr}</p>
                <p className="text-xs text-slate-600 mt-2">{d.desc}</p>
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
              className="gov-card rounded-xl p-4 hover:border-orange-300 block space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-slate-900">
                  {item.complaint_id}
                </span>
                <ComplaintStatusBadge status={item.status} size="sm" />
              </div>

              <div>
                <h4 className="text-sm font-bold text-slate-800 line-clamp-1">
                  {item.category}
                </h4>
                <p className="text-xs text-slate-600 line-clamp-2 mt-1">
                  {item.description}
                </p>
              </div>

              <div className="text-[11px] text-slate-500 flex items-center justify-between pt-2 border-t border-slate-200">
                <span className="flex items-center gap-1 truncate max-w-[200px]">
                  <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                  {item.location}
                </span>
                <span className="font-bold text-orange-700 shrink-0">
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

