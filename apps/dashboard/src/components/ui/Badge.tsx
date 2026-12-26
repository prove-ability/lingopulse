import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-subtle text-ink-muted border-line',
  brand: 'bg-brand-soft text-brand border-brand/25',
  success: 'bg-emerald-500/15 text-success border-emerald-500/25',
  warning: 'bg-amber-500/15 text-warning border-amber-500/25',
  danger: 'bg-rose-500/15 text-danger border-rose-500/25',
};

export function Badge({
  tone = 'neutral',
  className = '',
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function Banner({
  kind,
  children,
}: {
  kind: 'ok' | 'err' | 'warn';
  children: ReactNode;
}) {
  const styles =
    kind === 'err'
      ? 'border-danger/35 bg-rose-500/10 text-danger'
      : kind === 'warn'
        ? 'border-warning/35 bg-amber-500/10 text-warning'
        : 'border-success/35 bg-emerald-500/10 text-success';
  return (
    <div
      role={kind === 'err' ? 'alert' : 'status'}
      aria-live={kind === 'err' ? 'assertive' : 'polite'}
      className={`rounded-xl border px-4 py-3 text-sm font-medium ${styles}`}
    >
      {children}
    </div>
  );
}
