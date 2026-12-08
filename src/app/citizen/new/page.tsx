'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Camera,
  CheckCircle2,
  CircleHelp,
  Construction,
  Copy,
  Droplets,
  FileCheck2,
  Globe,
  HeartPulse,
  Lightbulb,
  MapPin,
  ShieldAlert,
  Trash2,
  Trees,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import CitizenShell from '@/components/CitizenShell';
import { CATEGORIES, useI18n } from '@/lib/i18n-ui';
import { useAuth } from '@/context/AuthContext';
import { Button, Card, ErrorNote, Field, Input, Select, Textarea, cx } from '@/components/ui';
import { fetchGovDashboard } from '@/lib/gov-client';
import { fmtDate } from '@/lib/gov-ui-helpers';

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  Droplets,
  Waves,
  Construction,
  Lightbulb,
  Trash2,
  HeartPulse,
  ShieldAlert,
  Trees,
  CircleHelp,
};

export default function NewGrievancePage() {
  const { t, lang } = useI18n();
  const { user } = useAuth();

  const [departments, setDepartments] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [wards, setWards] = useState<Array<{ id: string; code: string; name: string }>>([]);

  const [step, setStep] = useState(0);
  const [categoryKey, setCategoryKey] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('MEDIUM');
  const [wardId, setWardId] = useState('');
  const [address, setAddress] = useState('');
  const [landmark, setLandmark] = useState('');
  const [photoName, setPhotoName] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [created, setCreated] = useState<{ complaint_id: string; description: string; sla_deadline: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetchGovDashboard()
      .then((d) => {
        setDepartments(d.departments);
        setWards(d.wards);
        if (d.wards[0]) setWardId(d.wards[0].id);
      })
      .catch(() => undefined);
  }, []);

  const steps = [t('stepCategory'), t('stepDetails'), t('stepLocation'), t('stepEvidence'), t('stepReview')];
  const selectedCat = CATEGORIES.find((c) => c.key === categoryKey);
  const dept = useMemo(() => {
    const code = selectedCat?.deptCode || 'SWM';
    return departments.find((d) => d.code === code) || departments[0];
  }, [selectedCat, departments]);

  const canNext = () => {
    if (step === 0) return !!categoryKey;
    if (step === 1) return title.trim().length >= 5 && description.trim().length >= 10;
    if (step === 2) return address.trim().length >= 3;
    return true;
  };

  const submit = async () => {
    setErr('');
    setBusy(true);
    try {
      const fullText = `${title.trim()}. ${description.trim()}${landmark ? ` (Near ${landmark.trim()})` : ''}`;
      const res = await fetch('/api/complaints/register-confirmed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          citizen_id: user?.id || 'citizen-demo-1',
          original_text: fullText,
          language: lang,
          category: selectedCat?.categoryName || 'General Civic Issue',
          subcategory: selectedCat?.label[0] || '',
          description: fullText,
          location: address.trim(),
          urgency: priority === 'CRITICAL' ? 'EMERGENCY' : priority,
          priority,
          department_id: dept?.id,
          zone_id: wardId || null,
          sensitive_flag: categoryKey === 'safety',
          identity_protection_flag: categoryKey === 'safety',
          confidence_score: 0.94,
          actor_id: user?.id || 'citizen-demo-1',
          actor_role: 'CITIZEN',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Submission failed');
      setCreated(data.complaint);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Submission failed');
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <CitizenShell>
        <div className="max-w-xl mx-auto">
          <Card className="p-8 text-center animate-rise">
            <div className="w-16 h-16 rounded-2xl bg-ok-50 text-ok grid place-items-center mx-auto">
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <h1 className="font-display text-2xl mt-5">{t('submitted')}</h1>
            <p className="text-sm text-muted mt-1.5">{created.description}</p>

            <div className="mt-6 rounded-2xl border-2 border-dashed border-brand/30 bg-brand-50 p-5">
              <p className="text-[11px] uppercase tracking-wider font-bold text-brand">{t('yourToken')}</p>
              <div className="flex items-center justify-center gap-2 mt-1.5">
                <span className="font-mono text-2xl font-bold text-ink tracking-wider">{created.complaint_id}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(created.complaint_id);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  }}
                  className="p-1.5 rounded-lg hover:bg-white text-brand transition"
                >
                  <Copy className="w-4 h-4" />
                </button>
              </div>
              {copied && <p className="text-[11px] text-ok font-semibold mt-1">Copied</p>}
              <p className="text-[12px] text-muted mt-2">
                {t('slaPromise')}: <span className="font-semibold text-ink">{fmtDate(created.sla_deadline)}</span>
              </p>
            </div>

            <div className="flex flex-wrap justify-center gap-3 mt-6">
              <Link href={`/citizen/complaints/${created.complaint_id}`}>
                <Button size="lg">
                  <FileCheck2 className="w-4 h-4" /> {t('view')}
                </Button>
              </Link>
              <Link href="/citizen/complaints">
                <Button variant="outline" size="lg">
                  {t('navMine')}
                </Button>
              </Link>
            </div>
          </Card>
        </div>
      </CitizenShell>
    );
  }

  return (
    <CitizenShell>
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-[30px] leading-tight">{t('navNew')}</h1>
            <p className="text-sm text-muted mt-1">{t('tagline')}</p>
          </div>
          <Link href="/citizen/chat">
            <Button variant="outline" size="sm">
              <Bot className="w-4 h-4 text-brand" /> Prefer Voice / AI Chat?
            </Button>
          </Link>
        </div>

        {/* Stepper */}
        <div className="flex items-center gap-2">
          {steps.map((label, i) => (
            <div key={label} className="flex items-center gap-2 flex-1 min-w-0">
              <button
                type="button"
                onClick={() => i < step && setStep(i)}
                className={cx(
                  'w-7 h-7 rounded-full grid place-items-center text-[12px] font-bold shrink-0 transition',
                  i === step ? 'bg-accent text-[#2B1B03] pulse-ring' : i < step ? 'bg-brand text-white' : 'bg-[#EAE4D8] text-muted'
                )}
              >
                {i < step ? <CheckCircle2 className="w-4 h-4" /> : i + 1}
              </button>
              <span className={cx('hidden sm:block text-[12px] truncate', i === step ? 'font-bold text-ink' : 'text-muted')}>
                {label}
              </span>
              {i < steps.length - 1 && <span className={cx('h-[2px] flex-1 rounded', i < step ? 'bg-brand' : 'bg-line')} />}
            </div>
          ))}
        </div>

        <Card className="p-5 sm:p-7">
          {step === 0 && (
            <div>
              <h2 className="font-display text-xl mb-4">{t('stepCategory')}</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {CATEGORIES.map((c) => {
                  const active = categoryKey === c.key;
                  const idx = lang === 'mr' ? 1 : lang === 'hi' ? 2 : 0;
                  const IconComp = CATEGORY_ICONS[c.icon] || CircleHelp;
                  return (
                    <button
                      type="button"
                      key={c.key}
                      onClick={() => setCategoryKey(c.key)}
                      className={cx(
                        'p-3.5 rounded-2xl border-2 text-left transition-all',
                        active ? 'border-brand bg-brand-50 shadow-sm' : 'border-line bg-white hover:border-brand-400'
                      )}
                    >
                      <span
                        className={cx(
                          'w-9 h-9 rounded-xl grid place-items-center',
                          active ? 'bg-brand text-white' : 'bg-paper text-brand'
                        )}
                      >
                        <IconComp className="w-4 h-4" />
                      </span>
                      <p className="text-[13px] font-bold mt-2 leading-tight">{c.label[idx]}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <h2 className="font-display text-xl">{t('stepDetails')}</h2>
              <Field label={t('titleLabel')} required>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Broken water main flooding Shivaji Chowk"
                />
              </Field>
              <Field label={t('descLabel')} required>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe what happened, since when, and how many households are affected..."
                />
              </Field>
              <Field label={t('priority')}>
                <div className="grid grid-cols-4 gap-2">
                  {(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const).map((p) => (
                    <button
                      type="button"
                      key={p}
                      onClick={() => setPriority(p)}
                      className={cx(
                        'py-2 rounded-xl border text-[13px] font-semibold transition',
                        priority === p ? 'border-night bg-night text-white' : 'border-line bg-white text-muted hover:text-ink'
                      )}
                    >
                      {t(p.toLowerCase()) || p}
                    </button>
                  ))}
                </div>
              </Field>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <h2 className="font-display text-xl">{t('stepLocation')}</h2>
              <Field label={t('ward')} required>
                <Select value={wardId} onChange={(e) => setWardId(e.target.value)}>
                  {wards.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} · {w.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('addressLabel')} required>
                <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Near Main Bus Stand, Ward 2" />
              </Field>
              <Field label={t('landmarkLabel')} hint={t('optional')}>
                <Input value={landmark} onChange={(e) => setLandmark(e.target.value)} placeholder="Opposite Hanuman Mandir" />
              </Field>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <h2 className="font-display text-xl">{t('stepEvidence')}</h2>
              <Field label={t('photoLabel')} hint={t('optional')}>
                <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line bg-paper p-8 cursor-pointer hover:border-brand-400 transition">
                  <Camera className="w-8 h-8 text-brand" />
                  <span className="text-sm font-semibold">{photoName || t('uploadPhoto')}</span>
                  <span className="text-[12px] text-muted">JPG or PNG up to 5 MB</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && setPhotoName(e.target.files[0].name)}
                  />
                </label>
              </Field>

              <label className="flex items-center gap-3 p-3.5 rounded-xl border border-line bg-paper cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(e) => setIsPublic(e.target.checked)}
                  className="w-4 h-4 accent-brand"
                />
                <Globe className="w-4 h-4 text-brand shrink-0" />
                <span className="text-sm font-medium">{t('makePublic')}</span>
              </label>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <h2 className="font-display text-xl">{t('stepReview')}</h2>
              <div className="rounded-2xl border border-line bg-paper p-4 space-y-2.5 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="text-muted">{t('category')}</span>
                  <span className="font-semibold">{tCategoryLabel(selectedCat?.categoryName || categoryKey)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted">{t('department')}</span>
                  <span className="font-semibold">{dept?.name || 'Auto-routed by Policy Engine'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted">{t('priority')}</span>
                  <span className="font-semibold">{priority}</span>
                </div>
                <div className="pt-2 border-t border-line">
                  <p className="font-semibold">{title}</p>
                  <p className="text-muted text-[13px] mt-1">{description}</p>
                  <p className="text-[12px] text-muted mt-2 inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" /> {address} {landmark && `· ${landmark}`}
                  </p>
                </div>
              </div>
            </div>
          )}

          {err && (
            <div className="mt-4">
              <ErrorNote message={err} />
            </div>
          )}

          <div className="flex items-center justify-between gap-3 mt-6 pt-5 border-t border-line">
            <Button type="button" variant="outline" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
              <ArrowLeft className="w-4 h-4" /> {t('back')}
            </Button>
            {step < steps.length - 1 ? (
              <Button type="button" onClick={() => setStep((s) => s + 1)} disabled={!canNext()}>
                {t('next')} <ArrowRight className="w-4 h-4" />
              </Button>
            ) : (
              <Button type="button" variant="accent" size="lg" onClick={submit} loading={busy}>
                <CheckCircle2 className="w-4 h-4" /> {t('submitGrievance')}
              </Button>
            )}
          </div>
        </Card>
      </div>
    </CitizenShell>
  );

  function tCategoryLabel(v: string) {
    return v || 'Civic Issue';
  }
}
