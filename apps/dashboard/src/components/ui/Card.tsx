import type { HTMLAttributes, ReactNode } from 'react';

export interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: 'section' | 'article' | 'div';
  padded?: boolean;
  tone?: 'default' | 'brand';
}

export function Card({
  as: Tag = 'section',
  padded = true,
  tone = 'default',
  className = '',
  ...props
}: CardProps) {
  const toneClass =
    tone === 'brand'
      ? 'border-brand/35 bg-brand-soft/40'
      : 'border-line bg-surface';
  return (
    <Tag
      className={`rounded-xl border ${toneClass} ${padded ? 'p-6' : ''} ${className}`}
      {...props}
    />
  );
}

export function CardHeader({
  title,
  description,
  action,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-base font-semibold tracking-tight text-ink">{title}</h2>
        {description && (
          <p className="mt-1 text-xs leading-relaxed text-ink-muted">{description}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
