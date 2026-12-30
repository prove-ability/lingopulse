import { useEffect, useId, useRef, useState } from 'react';
import { useDashboardCopy } from '../lib/dashboardMessages';

interface InfoTooltipProps {
  text: string;
  label?: string;
}

/**
 * Accessible toggletip (`?` button) using native Popover API (`popover="hint"` with `auto`
 * fallback when `hint` is unsupported) + CSS Anchor Positioning.
 * Satisfies WCAG 1.4.13 (Escape-dismissible, hoverable, persistent) and syncs `aria-expanded`
 * from the popover's `toggle` event.
 */
export function InfoTooltip({ text, label }: InfoTooltipProps) {
  const { t } = useDashboardCopy();
  const id = useId();
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const el = popoverRef.current;
    if (!el) return;

    // Fallback: switch `popover="hint"` to `"auto"` on browsers where `hint` degrades to `manual`
    const probe = document.createElement('div');
    probe.setAttribute('popover', 'hint');
    const supportsHint = (probe as HTMLElement & { popover?: string }).popover === 'hint';
    if (!supportsHint) {
      el.setAttribute('popover', 'auto');
    }

    const onToggle = (event: Event) => {
      const toggleEvent = event as Event & { newState?: string };
      setExpanded(toggleEvent.newState === 'open');
    };

    el.addEventListener('toggle', onToggle);
    return () => el.removeEventListener('toggle', onToggle);
  }, []);

  return (
    <span className="relative inline-flex items-center align-middle">
      <button
        type="button"
        aria-label={label ? `${t('app.help')} · ${label}` : t('app.help')}
        aria-expanded={expanded}
        aria-controls={id}
        popoverTarget={id}
        popoverTargetAction="show"
        {...({ interestfor: id } as Record<string, string>)}
        className="ml-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full border border-line-strong text-[10px] font-bold text-ink-muted transition-colors hover:border-brand hover:text-brand cursor-pointer"
      >
        ?
      </button>
      <div
        ref={popoverRef}
        id={id}
        role="tooltip"
        {...({ popover: 'hint' } as Record<string, string>)}
        className="lp-tooltip-popover"
      >
        {text}
      </div>
    </span>
  );
}
