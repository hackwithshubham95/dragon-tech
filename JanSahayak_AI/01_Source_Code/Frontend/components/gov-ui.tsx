'use client';

import {
  forwardRef,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { AnimatePresence, motion } from '@/lib/motion';
import { Loader2, X } from 'lucide-react';
import { TONE_BADGE, TONE_BAR, type Tone } from '@/lib/gov';

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ');
}

type GVariant = 'primary' | 'accent' | 'outline' | 'ghost' | 'danger' | 'success';
type GSize = 'xs' | 'sm' | 'md';

const GV: Record<GVariant, string> = {
  primary: 'bg-[#0F172A] text-white hover:bg-[#1E293B] border border-[#0F172A]',
  accent: 'bg-orange-600 text-white hover:bg-orange-700 border border-orange-600',
  outline: 'bg-white text-slate-700 border border-slate-300 hover:border-slate-400 hover:bg-slate-50',
  ghost: 'bg-transparent text-slate-600 hover:bg-slate-100 border border-transparent',
  danger: 'bg-red-600 text-white hover:bg-red-700 border border-red-600',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 border border-emerald-600',
};
const GS: Record<GSize, string> = {
  xs: 'h-7 px-2.5 text-[11.5px] rounded-md gap-1',
  sm: 'h-8 px-3 text-[12.5px] rounded-md gap-1.5',
  md: 'h-10 px-4 text-[13px] rounded-lg gap-2',
};

interface GBtn extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: GVariant;
  size?: GSize;
  loading?: boolean;
}

export const GButton = forwardRef<HTMLButtonElement, GBtn>(function GButton(
  { variant = 'primary', size = 'sm', loading, className, children, disabled, ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center font-semibold tracking-tight transition-all duration-150 disabled:opacity-45 disabled:cursor-not-allowed active:scale-[.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600',
        GV[variant],
        GS[size],
        className
      )}
      {...rest}
    >
      {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
      {children}
    </button>
  );
});

export function Panel({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx('bg-white border border-slate-200 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,.06)]', className)} {...rest}>
      {children}
    </div>
  );
}

export function PanelHead({
  title,
  sub,
  icon,
  right,
  dense,
}: {
  title: string;
  sub?: string;
  icon?: ReactNode;
  right?: ReactNode;
  dense?: boolean;
}) {
  return (
    <div className={cx('flex items-start justify-between gap-3 border-b border-slate-200', dense ? 'px-4 py-3' : 'px-5 py-4')}>
      <div className="flex items-start gap-2.5 min-w-0">
        {icon && <span className="mt-0.5 w-7 h-7 rounded-lg bg-slate-100 text-slate-700 grid place-items-center shrink-0">{icon}</span>}
        <div className="min-w-0">
          <h3 className="text-[14px] font-bold text-slate-900 tracking-tight leading-tight">{title}</h3>
          {sub && <p className="text-[12px] text-slate-500 mt-0.5 leading-snug">{sub}</p>}
        </div>
      </div>
      {right && <div className="shrink-0 flex items-center gap-2">{right}</div>}
    </div>
  );
}

export function StateBadge({ tone, children, dot = true }: { tone: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-bold border whitespace-nowrap uppercase tracking-wide',
        TONE_BADGE[tone]
      )}
    >
      {dot && <span className={cx('w-1.5 h-1.5 rounded-full', TONE_BAR[tone])} />}
      {children}
    </span>
  );
}

export function Chip({
  active,
  onClick,
  children,
  tone,
}: {
  active?: boolean;
  onClick?: () => void;
  children: ReactNode;
  tone?: Tone;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'px-2.5 py-1 rounded-md text-[11.5px] font-semibold border transition whitespace-nowrap',
        active
          ? 'bg-[#0F172A] text-white border-[#0F172A]'
          : tone
            ? TONE_BADGE[tone]
            : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'
      )}
    >
      {children}
    </button>
  );
}

const gInput =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[13px] text-slate-900 placeholder:text-slate-400 transition outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 disabled:bg-slate-50';

export const GInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function GInput(
  { className, ...rest },
  ref
) {
  return <input ref={ref} className={cx(gInput, className)} {...rest} />;
});

export const GSelect = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function GSelect(
  { className, children, ...rest },
  ref
) {
  return (
    <select ref={ref} className={cx(gInput, 'cursor-pointer pr-8', className)} {...rest}>
      {children}
    </select>
  );
});

export const GTextarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function GTextarea(
  { className, ...rest },
  ref
) {
  return <textarea ref={ref} className={cx(gInput, 'min-h-[84px] resize-y', className)} {...rest} />;
});

export function GField({
  label,
  hint,
  error,
  required,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="block text-[11.5px] font-bold uppercase tracking-wide text-slate-600 mb-1.5">
        {label} {required && <span className="text-red-600">*</span>}
        {hint && <span className="normal-case font-medium text-slate-400 ml-1">{hint}</span>}
      </span>
      {children}
      {error && <span className="block text-[11.5px] text-red-600 mt-1 font-semibold">{error}</span>}
    </label>
  );
}

export function TrendBadge({ pct, invert, label = 'vs last week' }: { pct: number; invert?: boolean; label?: string }) {
  const up = pct > 0;
  const flat = pct === 0;
  const good = flat ? false : invert ? !up : up;
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums border',
        flat
          ? 'bg-slate-100 text-slate-500 border-slate-200'
          : good
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : 'bg-red-50 text-red-700 border-red-200'
      )}
    >
      {flat ? '±' : up ? '▲' : '▼'} {Math.abs(pct)}% {label}
    </span>
  );
}

export function Kpi({
  label,
  value,
  delta,
  trend,
  tone = 'slate',
  icon,
  footer,
}: {
  label: string;
  value: ReactNode;
  delta?: string;
  trend?: ReactNode;
  tone?: Tone;
  icon?: ReactNode;
  footer?: ReactNode;
}) {
  const accent: Record<Tone, string> = {
    green: 'before:bg-emerald-500',
    amber: 'before:bg-amber-500',
    red: 'before:bg-red-500',
    indigo: 'before:bg-indigo-500',
    slate: 'before:bg-orange-600',
  };
  return (
    <div
      className={cx(
        'relative overflow-hidden bg-white border border-slate-200 rounded-xl px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,.06)]',
        'before:absolute before:left-0 before:top-0 before:bottom-0 before:w-1',
        accent[tone]
      )}
    >
      <div className="flex items-start justify-between gap-2 pl-1.5">
        <div className="min-w-0">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.07em] text-slate-500 leading-tight">{label}</p>
          <p className="text-[26px] font-bold text-slate-900 leading-[1.15] mt-1 tabular-nums tracking-tight">{value}</p>
          {trend && <div className="mt-1">{trend}</div>}
          {delta && <p className="text-[11.5px] text-slate-500 mt-0.5 font-medium">{delta}</p>}
        </div>
        {icon && <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 grid place-items-center shrink-0">{icon}</span>}
      </div>
      {footer && <div className="mt-2.5 pl-1.5">{footer}</div>}
    </div>
  );
}

export function Meter({ pct, tone = 'slate', height = 'h-1.5' }: { pct: number; tone?: Tone; height?: string }) {
  return (
    <div className={cx('w-full rounded-full bg-slate-200 overflow-hidden', height)}>
      <div
        className={cx('h-full rounded-full transition-all duration-500', TONE_BAR[tone])}
        style={{ width: `${Math.min(100, Math.max(2, pct))}%` }}
      />
    </div>
  );
}

export function Drawer({
  open,
  onClose,
  title,
  sub,
  children,
  footer,
  width = 'max-w-xl',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  sub?: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-slate-900/45 backdrop-blur-[2px]" onClick={onClose} />
          <motion.aside className={cx('absolute right-0 top-0 bottom-0 w-full bg-slate-50 flex flex-col shadow-2xl', width)}>
            <div className="bg-[#0F172A] px-5 py-4 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h3 className="text-white font-bold text-[15px] tracking-tight leading-tight">{title}</h3>
                {sub && <p className="text-slate-400 text-[12px] mt-0.5">{sub}</p>}
              </div>
              <button onClick={onClose} className="w-8 h-8 grid place-items-center rounded-lg text-slate-300 hover:bg-white/10 shrink-0">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">{children}</div>
            {footer && <div className="border-t border-slate-200 bg-white px-5 py-3.5 flex flex-wrap gap-2">{footer}</div>}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function GModal({
  open,
  onClose,
  title,
  sub,
  children,
  footer,
  width = 'max-w-2xl',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  sub?: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6">
          <div className="absolute inset-0 bg-slate-900/45 backdrop-blur-[2px]" onClick={onClose} />
          <motion.div
            className={cx('relative w-full bg-slate-50 rounded-t-2xl sm:rounded-xl overflow-hidden max-h-[92vh] flex flex-col', width)}
          >
            <div className="bg-[#0F172A] px-5 py-4 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h3 className="text-white font-bold text-[15px] tracking-tight">{title}</h3>
                {sub && <p className="text-slate-400 text-[12px] mt-0.5">{sub}</p>}
              </div>
              <button onClick={onClose} className="w-8 h-8 grid place-items-center rounded-lg text-slate-300 hover:bg-white/10 shrink-0">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">{children}</div>
            {footer && <div className="border-t border-slate-200 bg-white px-5 py-3.5 flex flex-wrap gap-2 justify-end">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function GLoading({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-12 rounded-lg bg-slate-200/70 animate-pulse" />
      ))}
    </div>
  );
}

export function GError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-lg border border-red-200 bg-red-50 text-red-700 px-4 py-3 text-[13px] font-semibold flex items-center justify-between gap-3">
      <span>{message}</span>
      {onRetry && (
        <button onClick={onRetry} className="underline shrink-0">
          Retry
        </button>
      )}
    </div>
  );
}

export function GEmpty({ icon, title, hint, action }: { icon?: ReactNode; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="text-center py-12 px-6">
      <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 grid place-items-center mx-auto mb-3">{icon}</div>
      <p className="text-[14px] font-bold text-slate-800">{title}</p>
      {hint && <p className="text-[12.5px] text-slate-500 mt-1 max-w-sm mx-auto">{hint}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="inline-flex items-center gap-2 group" aria-pressed={checked}>
      <span
        className={cx('w-9 h-5 rounded-full p-0.5 transition-colors duration-200 shrink-0', checked ? 'bg-orange-600' : 'bg-slate-300')}
      >
        <span className={cx('block w-4 h-4 rounded-full bg-white shadow transition-transform duration-200', checked && 'translate-x-4')} />
      </span>
      {label && <span className="text-[12.5px] font-semibold text-slate-700 group-hover:text-slate-900">{label}</span>}
    </button>
  );
}

export function PageTitle({
  title,
  sub,
  icon,
  right,
}: {
  title: string;
  sub?: string;
  icon?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
      <div className="flex items-start gap-3 min-w-0">
        {icon && <span className="w-10 h-10 rounded-xl bg-[#0F172A] text-orange-500 grid place-items-center shrink-0">{icon}</span>}
        <div className="min-w-0">
          <h1 className="text-[20px] sm:text-[23px] font-bold text-slate-900 tracking-tight leading-tight">{title}</h1>
          {sub && <p className="text-[12.5px] sm:text-[13px] text-slate-500 mt-1 max-w-3xl leading-snug">{sub}</p>}
        </div>
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}
