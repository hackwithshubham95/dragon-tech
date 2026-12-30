'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from '@/lib/motion';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  CircleHelp,
  Construction,
  Copy,
  Droplets,
  Fence,
  FileCheck2,
  Globe,
  HeartPulse,
  ImagePlus,
  Lightbulb,
  MapPin,
  PawPrint,
  ReceiptIndianRupee,
  Trash2,
  Trees,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import { apiSend, uploadEvidence, type Grievance } from '@/lib/ui-api';
import { CATEGORIES, useI18n } from '@/lib/i18n';
import { useAuth } from '@/context/AuthContext';
import { useMeta } from '@/context/MetaContext';
import { Button, Card, ErrorNote, Field, Input, Select, Textarea, cx } from '@/components/ui';
import { fmtDate } from '@/lib/ui-helpers';
import CitizenShell from '@/components/CitizenShell';

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  Droplets,
  Waves,
  Construction,
  Lightbulb,
  Trash2,
  PawPrint,
  Fence,
  ReceiptIndianRupee,
  HeartPulse,
  Trees,
  CircleHelp,
};

const CATEGORY_DEPT: Record<string, string> = {
  water: 'WTR',
  drainage: 'SAN',
  road: 'PWD',
  streetlight: 'ELE',
  garbage: 'SWM',
  stray: 'SWM',
  encroachment: 'PWD',
  property_tax: 'SWM',
  health: 'SAN',
  garden: 'PWD',
  other: 'GENERAL',
};

export default function NewGrievanceView() {
  const { t, lang } = useI18n();
  const { user, profile } = useAuth();
  const meta = useMeta();
  const router = useRouter();

  const [step, setStep] = useState(0);
  const [category, setCategory] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('medium');
  const [wardId, setWardId] = useState('');
  const [address, setAddress] = useState('');
  const [landmark, setLandmark] = useState('');
  const [photo, setPhoto] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [created, setCreated] = useState<Grievance | null>(null);
  const [copied, setCopied] = useState(false);

  const steps = [t('stepCategory'), t('stepDetails'), t('stepLocation'), t('stepEvidence'), t('stepReview')];

  const dept = useMemo(() => {
    const code = CATEGORY_DEPT[category] || 'SWM';
    return meta.departments.find((d) => d.code === code) || meta.departments[0];
  }, [category, meta.departments]);

  const wardIdResolved = wardId || profile?.ward_id || meta.wards[0]?.id || '';

  const canNext = () => {
    if (step === 0) return !!category;
    if (step === 1) return title.trim().length >= 6 && description.trim().length >= 10;
    if (step === 2) return address.trim().length >= 3;
    return true;
  };

  const handleUpload = async (file: File) => {
    setErr('');
    setUploading(true);
    try {
      const url = await uploadEvidence(file);
      setPhoto(url);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    setErr('');
    setBusy(true);
    try {
      const g = await apiSend<Grievance>('grievances', 'POST', {
        title: title.trim(),
        description: description.trim(),
        category,
        department_id: dept?.id,
        ward_id: wardIdResolved,
        citizen_user_id: user?.id,
        citizen_name: profile?.full_name || 'Citizen',
        citizen_phone: profile?.phone || '',
        location_text: address.trim(),
        landmark: landmark.trim(),
        priority,
        photo_url: photo || null,
        is_public: isPublic,
        channel: 'web',
        language: lang,
        actor_role: 'citizen',
        actor_name: profile?.full_name || 'Citizen',
      });
      setCreated(g);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Submission failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <CitizenShell>
      {created ? (
        <div className="max-w-xl mx-auto">
          <Card className="p-8 text-center">
            <div className="w-16 h-16 rounded-2xl bg-ok-50 text-ok grid place-items-center mx-auto">
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <h1 className="font-display text-2xl mt-5">{t('submitted')}</h1>
            <p className="text-sm text-muted mt-1.5">{created.title}</p>

            <div className="mt-6 rounded-2xl border-2 border-dashed border-brand/30 bg-brand-50 p-5">
              <p className="text-[11px] uppercase tracking-wider font-bold text-brand">{t('yourToken')}</p>
              <p className="font-mono font-bold text-2xl text-brand mt-1 tracking-wide">{created.token}</p>
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(created.token);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-bold text-brand hover:underline"
              >
                <Copy className="w-3.5 h-3.5" /> {copied ? 'Copied!' : 'Copy token'}
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 text-left">
              <div className="rounded-xl border border-line p-3">
                <p className="text-[11px] uppercase tracking-wider text-muted font-bold">{t('department')}</p>
                <p className="text-[13px] font-semibold mt-0.5">{dept ? dept[`name_${lang}` as 'name_en'] : '—'}</p>
              </div>
              <div className="rounded-xl border border-line p-3">
                <p className="text-[11px] uppercase tracking-wider text-muted font-bold">{t('slaPromise')}</p>
                <p className="text-[13px] font-semibold mt-0.5">{fmtDate(created.due_at)}</p>
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <Link href={`/g/${created.id}`} className="flex-1">
                <Button className="w-full">
                  <FileCheck2 className="w-4 h-4" /> {t('view')}
                </Button>
              </Link>
              <Button variant="outline" className="flex-1" onClick={() => router.push('/my')}>
                {t('navMine')}
              </Button>
            </div>
          </Card>
        </div>
      ) : (
        <div className="max-w-3xl mx-auto">
          <h1 className="font-display text-[30px] leading-tight">{t('navNew')}</h1>
          <p className="text-sm text-muted mt-1 mb-6">{t('heroSub')}</p>

          <div className="flex items-center gap-1 mb-6 overflow-x-auto pb-1">
            {steps.map((s, i) => (
              <div key={s} className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => i < step && setStep(i)}
                  className={cx(
                    'flex items-center gap-2 px-3 py-2 rounded-xl text-[12px] font-bold transition',
                    i === step ? 'bg-night text-white' : i < step ? 'bg-brand-50 text-brand' : 'bg-white border border-line text-muted'
                  )}
                >
                  <span
                    className={cx(
                      'w-5 h-5 rounded-full grid place-items-center text-[10px]',
                      i === step ? 'bg-accent text-[#2B1B03]' : i < step ? 'bg-brand text-white' : 'bg-paper'
                    )}
                  >
                    {i < step ? <CheckCircle2 className="w-3 h-3" /> : i + 1}
                  </span>
                  <span className="hidden sm:inline">{s}</span>
                </button>
                {i < steps.length - 1 && <span className="w-4 h-px bg-line" />}
              </div>
            ))}
          </div>

          <Card className="p-5 sm:p-7">
            <AnimatePresence mode="wait">
              <motion.div key={step}>
                {step === 0 && (
                  <div>
                    <h2 className="font-display text-xl mb-4">{t('stepCategory')}</h2>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {CATEGORIES.map((c) => {
                        const Icon = CATEGORY_ICONS[c.icon] || CircleHelp;
                        const active = category === c.key;
                        return (
                          <button
                            key={c.key}
                            onClick={() => setCategory(c.key)}
                            className={cx(
                              'p-4 rounded-2xl border-2 text-left transition-all duration-200 hover:-translate-y-0.5',
                              active ? 'border-brand bg-brand-50 shadow-md' : 'border-line bg-white hover:border-brand-400'
                            )}
                          >
                            <Icon className={cx('w-6 h-6 mb-2', active ? 'text-brand' : 'text-muted')} />
                            <p className={cx('text-[13px] font-bold leading-tight', active && 'text-brand')}>
                              {c.label[lang === 'mr' ? 1 : lang === 'hi' ? 2 : 0]}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {step === 1 && (
                  <div className="space-y-4">
                    <h2 className="font-display text-xl">{t('stepDetails')}</h2>
                    <Field label={t('titleLabel')} required hint="min 6 characters">
                      <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Overflowing drain near bus stand" maxLength={110} />
                    </Field>
                    <Field label={t('descLabel')} required hint="min 10 characters">
                      <Textarea
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Describe what is wrong, since when, and how it affects residents."
                        maxLength={900}
                      />
                    </Field>
                    <Field label={t('priority')}>
                      <Select value={priority} onChange={(e) => setPriority(e.target.value)}>
                        <option value="low">Low / कमी / कम</option>
                        <option value="medium">Medium / मध्यम</option>
                        <option value="high">High / जास्त / उच्च</option>
                        <option value="critical">Critical / अतितात्काळ</option>
                      </Select>
                    </Field>
                  </div>
                )}

                {step === 2 && (
                  <div className="space-y-4">
                    <h2 className="font-display text-xl">{t('stepLocation')}</h2>
                    <Field label={t('ward')} required>
                      <Select value={wardId} onChange={(e) => setWardId(e.target.value)}>
                        <option value="">{t('selectWard')}</option>
                        {meta.wards.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.code} · {w[`name_${lang}` as 'name_en']}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label={t('addressLabel')} required>
                      <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Shivaji Chowk to Market Road" />
                    </Field>
                    <Field label={t('landmarkLabel')} hint={t('optional')}>
                      <Input value={landmark} onChange={(e) => setLandmark(e.target.value)} placeholder="Opposite Zilla Parishad school" />
                    </Field>
                    <div className="flex items-start gap-2.5 rounded-xl bg-brand-50 border border-[#C6E0D9] p-3.5">
                      <MapPin className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                      <p className="text-[12.5px] text-brand leading-relaxed">
                        Accurate ward and landmark details let the grievance desk route your case to the right field engineer on the same day.
                      </p>
                    </div>
                  </div>
                )}

                {step === 3 && (
                  <div className="space-y-4">
                    <h2 className="font-display text-xl">{t('stepEvidence')}</h2>
                    <Field label={t('photoLabel')} hint={t('optional')}>
                      {photo ? (
                        <div className="relative inline-block">
                          <img src={photo} alt="evidence" className="h-44 rounded-xl border border-line object-cover" />
                          <button
                            onClick={() => setPhoto('')}
                            className="absolute top-2 right-2 w-8 h-8 rounded-lg bg-white/90 grid place-items-center text-danger hover:bg-white"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-line rounded-2xl py-10 cursor-pointer hover:border-brand-400 hover:bg-brand-50/40 transition">
                          {uploading ? (
                            <>
                              <Camera className="w-7 h-7 text-brand animate-pulse" />
                              <span className="text-[13px] font-semibold text-brand">{t('uploading')}</span>
                            </>
                          ) : (
                            <>
                              <ImagePlus className="w-7 h-7 text-muted" />
                              <span className="text-[13px] font-semibold text-muted">{t('uploadPhoto')}</span>
                              <span className="text-[11px] text-muted/70">JPG / PNG up to 5 MB</span>
                            </>
                          )}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handleUpload(f);
                            }}
                          />
                        </label>
                      )}
                    </Field>
                    <label className="flex items-start gap-3 rounded-xl border border-line p-3.5 cursor-pointer hover:border-brand-400 transition">
                      <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} className="mt-1 w-4 h-4 accent-[#0D5C56]" />
                      <span>
                        <span className="block text-[13px] font-bold flex items-center gap-1.5">
                          <Globe className="w-4 h-4 text-brand" /> {t('makePublic')}
                        </span>
                        <span className="block text-[12px] text-muted mt-0.5">
                          Other residents can view this civic issue for public awareness. Official priority is based strictly on severity, urgency, and affected population.
                        </span>
                      </span>
                    </label>
                  </div>
                )}

                {step === 4 && (
                  <div className="space-y-4">
                    <h2 className="font-display text-xl">{t('stepReview')}</h2>
                    <div className="rounded-2xl border border-line divide-y divide-[#EFE9DD]">
                      {[
                        [t('category'), CATEGORIES.find((c) => c.key === category)?.label[lang === 'mr' ? 1 : lang === 'hi' ? 2 : 0] || '—'],
                        [t('titleLabel'), title],
                        [t('descLabel'), description],
                        [t('priority'), priority],
                        [t('ward'), meta.wards.find((w) => w.id === wardIdResolved)?.[`name_${lang}` as 'name_en'] || '—'],
                        [t('addressLabel'), address],
                        [t('landmarkLabel'), landmark || '—'],
                        [t('department'), dept ? dept[`name_${lang}` as 'name_en'] : '—'],
                        [t('slaPromise'), `${dept?.sla_hours || 48} hours`],
                      ].map(([k, v]) => (
                        <div key={k as string} className="flex gap-4 px-4 py-2.5">
                          <span className="text-[12px] font-bold text-muted w-32 shrink-0 uppercase tracking-wide">{k}</span>
                          <span className="text-[13.5px] flex-1 break-words">{v}</span>
                        </div>
                      ))}
                    </div>
                    {photo && <img src={photo} alt="evidence" className="h-32 rounded-xl border border-line object-cover" />}
                    {err && <ErrorNote message={err} />}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            <div className="flex items-center justify-between gap-3 mt-7 pt-5 border-t border-line">
              <Button variant="ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
                <ArrowLeft className="w-4 h-4" /> {t('back')}
              </Button>
              {step < steps.length - 1 ? (
                <Button onClick={() => setStep((s) => s + 1)} disabled={!canNext()}>
                  {t('next')} <ArrowRight className="w-4 h-4" />
                </Button>
              ) : (
                <Button variant="accent" size="lg" loading={busy} onClick={submit}>
                  <CheckCircle2 className="w-4 h-4" /> {t('submitGrievance')}
                </Button>
              )}
            </div>
          </Card>
        </div>
      )}
    </CitizenShell>
  );
}
