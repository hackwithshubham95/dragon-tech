'use client';

import { Languages } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import type { Lang } from '@/lib/ui-api';
import { cx } from './ui';

const OPTIONS: { id: Lang; label: string }[] = [
  { id: 'en', label: 'EN' },
  { id: 'mr', label: 'मराठी' },
  { id: 'hi', label: 'हिंदी' },
];

export default function LanguageSwitcher({ dark }: { dark?: boolean }) {
  const { lang, setLang } = useI18n();
  return (
    <div className={cx('inline-flex items-center gap-0.5 p-1 rounded-xl border', dark ? 'bg-white/10 border-white/15' : 'bg-white border-line')}>
      <Languages className={cx('w-3.5 h-3.5 ml-1.5 mr-0.5', dark ? 'text-white/60' : 'text-muted')} />
      {OPTIONS.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => setLang(o.id)}
          className={cx(
            'px-2.5 py-1 rounded-lg text-[12px] font-semibold transition',
            lang === o.id
              ? dark
                ? 'bg-accent text-[#2B1B03]'
                : 'bg-night text-white'
              : dark
                ? 'text-white/70 hover:text-white'
                : 'text-muted hover:text-ink'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
