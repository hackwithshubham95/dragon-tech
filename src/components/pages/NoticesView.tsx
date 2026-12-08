'use client';

import { useMemo, useState } from 'react';
import { CalendarDays, Megaphone } from 'lucide-react';
import { useMeta } from '@/context/MetaContext';
import { useI18n } from '@/lib/i18n';
import { Card, EmptyState, Tabs } from '@/components/ui';
import { fmtDate } from '@/lib/ui-helpers';
import CitizenShell from '@/components/CitizenShell';

export default function NoticesView() {
  const { t, pick } = useI18n();
  const meta = useMeta();
  const [cat, setCat] = useState('all');

  const cats = useMemo(() => {
    const set = Array.from(new Set(meta.announcements.map((a) => a.category)));
    return ['all', ...set];
  }, [meta.announcements]);

  const list = useMemo(
    () => (cat === 'all' ? meta.announcements : meta.announcements.filter((a) => a.category === cat)),
    [cat, meta.announcements]
  );

  return (
    <CitizenShell>
      <div className="max-w-4xl mx-auto space-y-5">
        <div>
          <h1 className="font-display text-[30px] leading-tight">{t('navNotices')}</h1>
          <p className="text-sm text-muted mt-1">Official circulars, shutdown notices and ward programmes.</p>
        </div>

        <Tabs value={cat} onChange={setCat} items={cats.map((c) => ({ id: c, label: c === 'all' ? t('all') : c }))} />

        {list.length === 0 ? (
          <Card>
            <EmptyState icon={<Megaphone className="w-7 h-7" />} title={t('noData')} />
          </Card>
        ) : (
          <div className="space-y-3">
            {list.map((a) => (
              <Card key={a.id} className="p-5">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-brand bg-brand-50 border border-[#C6E0D9] px-2 py-0.5 rounded">
                    {a.category}
                  </span>
                  <span className="text-[11.5px] text-muted inline-flex items-center gap-1">
                    <CalendarDays className="w-3.5 h-3.5" /> {fmtDate(a.created_at)}
                  </span>
                  {a.ward_id && <span className="text-[11.5px] text-muted">· {meta.wardName(a.ward_id, pick)}</span>}
                </div>
                <h2 className="font-display text-xl leading-snug">{pick(a as unknown as Record<string, unknown>, 'title')}</h2>
                <p className="text-[14px] text-muted mt-2 leading-relaxed">{pick(a as unknown as Record<string, unknown>, 'body')}</p>
              </Card>
            ))}
          </div>
        )}
      </div>
    </CitizenShell>
  );
}
