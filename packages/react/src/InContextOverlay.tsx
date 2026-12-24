'use client';

import React, { useEffect, useState } from 'react';
import type { LingoPulseClient } from '@lingopulse/core';

interface SelectedTarget {
  namespace: string;
  key: string;
  value: string;
}

interface InContextOverlayProps {
  client: LingoPulseClient;
  editToken: string;
  onExit: () => void;
}

/**
 * Zero-CSS-dependency floating In-Context Live Editor overlay.
 * Uses pure inline styles so it renders cleanly inside any customer web app.
 *
 * When enabled:
 * - Hovering any `<T />` (`[data-lp-key]`) highlights it with an indigo dashed outline.
 * - Clicking opens a compact editor popover that saves directly to Neon DB via
 *   `PUT /api/v1/edit-sessions/strings` using the short-lived HMAC `x-lp-edit-token`
 *   and updates the local rendered text immediately.
 */
export function InContextOverlay({
  client,
  editToken,
  onExit,
}: InContextOverlayProps) {
  const [inspecting, setInspecting] = useState(true);
  const [selected, setSelected] = useState<SelectedTarget | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!inspecting || typeof document === 'undefined') return;

    let hoveredEl: HTMLElement | null = null;
    let prevOutline = '';

    const clearHover = () => {
      if (hoveredEl) {
        hoveredEl.style.outline = prevOutline;
        hoveredEl = null;
      }
    };

    const handleMouseOver = (e: MouseEvent) => {
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-lp-key]');
      if (!target || target === hoveredEl) return;
      clearHover();
      hoveredEl = target;
      prevOutline = target.style.outline;
      target.style.outline = '2px dashed #6366f1';
    };

    const handleMouseOut = (e: MouseEvent) => {
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-lp-key]');
      if (target && target === hoveredEl) {
        clearHover();
      }
    };

    const handleClick = (e: MouseEvent) => {
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-lp-key]');
      if (!target) return;

      e.preventDefault();
      e.stopPropagation();

      const key = target.getAttribute('data-lp-key');
      const namespace = target.getAttribute('data-lp-ns') ?? 'common';
      if (!key) return;

      setFeedback(null);
      setSelected({
        namespace,
        key,
        value: client.getRawTemplate(key, namespace),
      });
    };

    document.addEventListener('mouseover', handleMouseOver, true);
    document.addEventListener('mouseout', handleMouseOut, true);
    document.addEventListener('click', handleClick, true);

    return () => {
      clearHover();
      document.removeEventListener('mouseover', handleMouseOver, true);
      document.removeEventListener('mouseout', handleMouseOut, true);
      document.removeEventListener('click', handleClick, true);
    };
  }, [inspecting, client]);

  async function handleSave() {
    if (!selected) return;
    setSaving(true);
    setFeedback(null);
    try {
      const apiBase = client.getApiBaseUrl();
      const url = `${apiBase}/api/v1/edit-sessions/strings`;
      const res = await globalThis.fetch(url, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-lp-edit-token': editToken,
        },
        body: JSON.stringify({
          namespace: selected.namespace,
          key: selected.key,
          locale: client.getLocale(),
          value: selected.value,
        }),
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(`저장 실패 (${res.status}): ${text.slice(0, 120)}`);
      }

      client.setLocalOverride(selected.namespace, selected.key, selected.value);
      setFeedback('저장 완료! (Draft 반영됨 — 대시보드에서 배포하세요)');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : '저장 중 오류 발생');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div
        data-lp-overlay="pill"
        style={{
          position: 'fixed',
          right: 16,
          bottom: 16,
          zIndex: 2147483646,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          background: '#0f172a',
          color: '#f8fafc',
          border: '1px solid #4f46e5',
          borderRadius: 999,
          padding: '8px 14px',
          fontSize: 12,
          fontFamily: 'system-ui, -apple-system, sans-serif',
          boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
        }}
      >
        <span style={{ color: '#818cf8', fontWeight: 700 }}>LingoPulse Live Edit</span>
        <button
          type="button"
          onClick={() => setInspecting((v) => !v)}
          style={{
            background: inspecting ? '#4f46e5' : '#1e293b',
            color: '#fff',
            border: 'none',
            borderRadius: 6,
            padding: '4px 8px',
            cursor: 'pointer',
            fontSize: 11,
          }}
        >
          {inspecting ? '클릭 편집 ON' : '일시정지'}
        </button>
        <button
          type="button"
          onClick={onExit}
          style={{
            background: 'transparent',
            color: '#94a3b8',
            border: '1px solid #334155',
            borderRadius: 6,
            padding: '4px 8px',
            cursor: 'pointer',
            fontSize: 11,
          }}
        >
          종료
        </button>
      </div>

      {selected && (
        <div
          data-lp-overlay="modal"
          style={{
            position: 'fixed',
            right: 16,
            bottom: 68,
            zIndex: 2147483647,
            width: 360,
            maxWidth: 'calc(100vw - 32px)',
            background: '#0f172a',
            color: '#f8fafc',
            border: '1px solid #334155',
            borderRadius: 12,
            padding: 16,
            fontFamily: 'system-ui, -apple-system, sans-serif',
            boxShadow: '0 20px 50px rgba(0,0,0,0.6)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontFamily: 'monospace', fontSize: 12, color: '#a5b4fc' }}>
              {selected.namespace}:{selected.key} ({client.getLocale()})
            </span>
            <button
              type="button"
              onClick={() => setSelected(null)}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#94a3b8',
                cursor: 'pointer',
                fontSize: 14,
              }}
            >
              ✕
            </button>
          </div>

          <textarea
            rows={3}
            value={selected.value}
            onChange={(e) => setSelected({ ...selected, value: e.target.value })}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              background: '#020617',
              color: '#f8fafc',
              border: '1px solid #475569',
              borderRadius: 8,
              padding: 8,
              fontSize: 13,
              resize: 'vertical',
            }}
          />

          {feedback && (
            <div
              style={{
                marginTop: 8,
                fontSize: 11,
                color: feedback.startsWith('저장 완료') ? '#34d399' : '#fda4af',
              }}
            >
              {feedback}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
            <button
              type="button"
              onClick={() => setSelected(null)}
              style={{
                background: 'transparent',
                color: '#cbd5e1',
                border: '1px solid #334155',
                borderRadius: 6,
                padding: '6px 10px',
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              닫기
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              style={{
                background: '#4f46e5',
                color: '#fff',
                border: 'none',
                borderRadius: 6,
                padding: '6px 12px',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
                opacity: saving ? 0.6 : 1,
              }}
            >
              {saving ? '저장 중...' : '저장 (Draft)'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
