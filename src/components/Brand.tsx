'use client';

import { useI18n } from '@/lib/i18n-ui';
import { cx } from './ui';

export function Mark({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={cx('shrink-0', className)} aria-hidden>
      <rect x="1.5" y="1.5" width="45" height="45" rx="13" fill="#0D5C56" />
      <rect x="1.5" y="1.5" width="45" height="45" rx="13" stroke="#DF8A1C" strokeWidth="2.4" />
      <path d="M24 9.5l12 6.2v7.6c0 7.6-5 13.3-12 15.2-7-1.9-12-7.6-12-15.2v-7.6L24 9.5z" fill="#0A4A46" />
      <circle cx="24" cy="23" r="6.6" stroke="#DF8A1C" strokeWidth="1.8" />
      <circle cx="24" cy="23" r="2.1" fill="#DF8A1C" />
      <path d="M24 16.4v13.2M17.4 23h13.2M19.3 18.3l9.4 9.4M28.7 18.3l-9.4 9.4" stroke="#DF8A1C" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

export function BrandLockup({ dark, compact }: { dark?: boolean; compact?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <Mark size={compact ? 34 : 40} />
      <div className="min-w-0 leading-tight">
        <p className={cx('font-display text-[17px] tracking-tight truncate', dark ? 'text-white' : 'text-ink')}>{t('appName')}</p>
        <p className={cx('text-[10.5px] font-semibold uppercase tracking-wider truncate', dark ? 'text-white/55' : 'text-muted')}>
          {t('nagarpalika')}
        </p>
      </div>
    </div>
  );
}
