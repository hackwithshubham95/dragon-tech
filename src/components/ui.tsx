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
import { Loader2, X } from 'lucide-react';
import { motion, AnimatePresence } from '@/lib/motion';

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ');
}

type Variant = 'primary' | 'accent' | 'ghost' | 'outline' | 'danger' | 'dark';
type Size = 'sm' | 'md' | 'lg';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand text-white hover:bg-brand-600 shadow-[0_8px_20px_-12px_rgba(13,92,86,.9)]',
  accent: 'bg-accent text-[#2B1B03] hover:bg-accent-600 hover:text-white shadow-[0_8px_20px_-12px_rgba(223,138,28,.9)]',
  ghost: 'bg-transparent text-ink hover:bg-black/5',
  outline: 'bg-white text-ink border border-line hover:border-brand-400 hover:text-brand',
  danger: 'bg-danger text-white hover:brightness-110',
  dark: 'bg-night text-white hover:bg-night-2',
};

const SIZES: Record<Size, string> = {
  sm: 'h-8 px-3 text-[13px] rounded-lg gap-1.5',
  md: 'h-10 px-4 text-sm rounded-xl gap-2',
  lg: 'h-12 px-6 text-base rounded-xl gap-2.5',
};

interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button(
  { variant = 'primary', size = 'md', loading, className, children, disabled, ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center font-semibold transition-all duration-200 focus-ring disabled:opacity-50 disabled:cursor-not-allowed active:scale-[.97]',
        VARIANTS[variant],
        SIZES[size],
        className
      )}
      {...rest}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
      {children}
    </button>
  );
});

export function Card({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx('card', className)} {...rest}>
      {children}
    </div>
  );
}

export function SectionTitle({
  title,
  subtitle,
  icon,
  right,
}: {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div className="flex items-start gap-3">
        {icon && <div className="mt-0.5 w-10 h-10 rounded-xl bg-brand-50 text-brand grid place-items-center shrink-0">{icon}</div>}
        <div>
          <h2 className="font-display text-2xl sm:text-[28px] leading-tight tracking-tight">{title}</h2>
          {subtitle && <p className="text-sm text-muted mt-1 max-w-2xl">{subtitle}</p>}
        </div>
      </div>
      {right}
    </div>
  );
}

export function Badge({
  children,
  tone = 'bg-brand-50 text-brand border-[#C6E0D9]',
  className,
}: {
  children: ReactNode;
  tone?: string;
  className?: string;
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap',
        tone,
        className
      )}
    >
      {children}
    </span>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  required,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  required?: boolean;
}) {
  return (
    <label className="block">
      <span className="block text-[13px] font-semibold text-ink mb-1.5">
        {label} {required && <span className="text-danger">*</span>}
        {hint && <span className="font-normal text-muted ml-1">({hint})</span>}
      </span>
      {children}
      {error && <span className="block text-[12px] text-danger mt-1 font-medium">{error}</span>}
    </label>
  );
}

const inputBase =
  'w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink placeholder:text-muted/60 transition focus:border-brand-400 focus:ring-4 focus:ring-brand/10 outline-none';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref
) {
  return <input ref={ref} className={cx(inputBase, className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, ...rest },
  ref
) {
  return <textarea ref={ref} className={cx(inputBase, 'min-h-[96px] resize-y', className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, children, ...rest },
  ref
) {
  return (
    <select ref={ref} className={cx(inputBase, 'appearance-none pr-9 cursor-pointer', className)} {...rest}>
      {children}
    </select>
  );
});

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-muted">
      <Loader2 className="w-5 h-5 animate-spin text-brand" />
      <span className="text-sm font-medium">{label || 'Loading...'}</span>
    </div>
  );
}

export function SkeletonRows({ n = 4 }: { n?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="skeleton h-20 rounded-2xl" />
      ))}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  hint,
  action,
}: {
  icon?: ReactNode;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="text-center py-14 px-6">
      <div className="w-14 h-14 rounded-2xl bg-brand-50 text-brand grid place-items-center mx-auto mb-4">{icon}</div>
      <p className="font-display text-lg">{title}</p>
      {hint && <p className="text-sm text-muted mt-1.5 max-w-sm mx-auto">{hint}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorNote({ message, onRetry, retryLabel }: { message: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <div className="rounded-xl border border-[#EFC6BE] bg-danger-50 text-[#8C2718] px-4 py-3 text-sm flex items-center justify-between gap-3">
      <span className="font-medium">{message}</span>
      {onRetry && (
        <button onClick={onRetry} className="underline font-semibold shrink-0">
          {retryLabel || 'Retry'}
        </button>
      )}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6">
          <div className="absolute inset-0 bg-night/50 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            className={cx(
              'relative bg-paper-2 w-full rounded-t-2xl sm:rounded-2xl border border-line shadow-2xl max-h-[92vh] overflow-y-auto',
              wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'
            )}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between gap-4 px-5 py-4 border-b border-line bg-paper-2/95 backdrop-blur">
              <h3 className="font-display text-xl">{title}</h3>
              <button onClick={onClose} className="w-8 h-8 grid place-items-center rounded-lg hover:bg-black/5">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Progress({ pct, tone = 'bg-brand' }: { pct: number; tone?: string }) {
  return (
    <div className="h-2 rounded-full bg-[#EAE4D8] overflow-hidden">
      <div className={cx('h-full rounded-full transition-all duration-500', tone)} style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
    </div>
  );
}

export function Stat({
  label,
  value,
  sub,
  icon,
  tone,
}: {
  label: string;
  value: ReactNode;
  sub?: string;
  icon?: ReactNode;
  tone?: string;
}) {
  return (
    <Card className="p-4 sm:p-5 relative overflow-hidden">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-wider text-muted font-bold">{label}</p>
          <p className="font-display text-[28px] leading-tight mt-1 tabular-nums">{value}</p>
          {sub && <p className="text-[12px] text-muted mt-0.5">{sub}</p>}
        </div>
        {icon && <div className={cx('w-10 h-10 rounded-xl grid place-items-center shrink-0', tone || 'bg-brand-50 text-brand')}>{icon}</div>}
      </div>
    </Card>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  items,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { id: T; label: string; count?: number }[];
}) {
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
      {items.map((it) => (
        <button
          key={it.id}
          onClick={() => onChange(it.id)}
          className={cx(
            'relative px-3.5 py-2 rounded-xl text-[13px] font-semibold whitespace-nowrap transition border',
            value === it.id
              ? 'bg-night text-white border-night'
              : 'bg-white text-muted border-line hover:border-brand-400 hover:text-brand'
          )}
        >
          {it.label}
          {it.count !== undefined && (
            <span className={cx('ml-1.5 px-1.5 py-0.5 rounded-md text-[11px]', value === it.id ? 'bg-white/20' : 'bg-paper')}>
              {it.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
