'use client';

import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { LingoPulseClient, type LingoPulseOptions } from '@lingopulse/core';
import { InContextOverlay } from './InContextOverlay.js';

const EDIT_TOKEN_STORAGE_KEY = 'lp_edit_session_token';

interface CopyContextValue {
  client: LingoPulseClient;
  defaultNamespace: string;
  version: number;
}

const CopyContext = createContext<CopyContextValue | null>(null);

export interface CopyProviderProps extends LingoPulseOptions {
  children: ReactNode;
  /** Optional explicit short-lived edit token (otherwise auto-detected from `?lp_edit_token=`). */
  editToken?: string;
}

export function CopyProvider({
  children,
  project,
  env,
  publishableKey,
  locale,
  defaultLocale,
  namespaces,
  cdnBaseUrl,
  apiBaseUrl,
  applyMode = 'next-load',
  fallback,
  seenSampleRate,
  flushIntervalMs,
  maxQueueSize,
  anonId,
  fetchImpl,
  ssrSafe = true,
  editToken: editTokenProp,
}: CopyProviderProps) {
  const defaultNamespace = namespaces?.[0] ?? 'common';
  const [activeEditToken, setActiveEditToken] = useState<string | null>(
    editTokenProp ?? null
  );

  const client = useMemo(
    () =>
      new LingoPulseClient({
        project,
        env,
        publishableKey,
        locale,
        defaultLocale,
        namespaces,
        cdnBaseUrl,
        apiBaseUrl,
        applyMode,
        fallback,
        seenSampleRate,
        flushIntervalMs,
        maxQueueSize,
        anonId,
        fetchImpl,
        ssrSafe,
      }),
    [project, env, publishableKey]
  );

  const [version, setVersion] = useState(0);

  useEffect(() => {
    client.start();
    const unsubscribe = client.subscribe(() => {
      setVersion((v) => v + 1);
    });
    // Hydrate cached OTA copy after React hydration completes (zero SSR mismatch)
    client.hydrateCache();
    void client.load(locale);

    return () => {
      unsubscribe();
      client.destroy();
    };
  }, [client]);

  useEffect(() => {
    if (client.getLocale() !== locale) {
      client.setLocale(locale);
      void client.load(locale);
    }
  }, [client, locale]);

  useEffect(() => {
    if (editTokenProp) {
      setActiveEditToken(editTokenProp);
      return;
    }
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      const fromQuery = url.searchParams.get('lp_edit_token');
      if (fromQuery) {
        window.sessionStorage.setItem(EDIT_TOKEN_STORAGE_KEY, fromQuery);
        setActiveEditToken(fromQuery);
        // Strip short-lived edit token from address bar to prevent accidental sharing
        url.searchParams.delete('lp_edit_token');
        window.history.replaceState({}, '', url.toString());
        return;
      }
      const stored = window.sessionStorage.getItem(EDIT_TOKEN_STORAGE_KEY);
      if (stored) setActiveEditToken(stored);
    } catch {
      // Ignore storage/URL errors in restricted browser modes
    }
  }, [editTokenProp]);

  const contextValue = useMemo<CopyContextValue>(
    () => ({ client, defaultNamespace, version }),
    [client, defaultNamespace, version]
  );

  return (
    <CopyContext.Provider value={contextValue}>
      {children}
      {activeEditToken && (
        <InContextOverlay
          client={client}
          editToken={activeEditToken}
          onExit={() => {
            setActiveEditToken(null);
            try {
              window.sessionStorage.removeItem(EDIT_TOKEN_STORAGE_KEY);
            } catch {}
          }}
        />
      )}
    </CopyContext.Provider>
  );
}

export function useLingoPulse(): LingoPulseClient {
  const ctx = useContext(CopyContext);
  if (!ctx) {
    throw new Error('useLingoPulse must be used inside <CopyProvider>');
  }
  return ctx.client;
}

export function useT(namespace?: string) {
  const ctx = useContext(CopyContext);
  if (!ctx) {
    throw new Error('useT must be used inside <CopyProvider>');
  }
  const ns = namespace ?? ctx.defaultNamespace;

  return useMemo(
    () => ({
      t: (key: string, values?: Record<string, string | number>) =>
        ctx.client.t(key, values, ns),
      resolve: (key: string, values?: Record<string, string | number>) =>
        ctx.client.resolve(key, values, ns),
      trackConversion: (experimentId: string, metricKey?: string) =>
        ctx.client.trackConversion(experimentId, metricKey),
      locale: ctx.client.getLocale(),
      dir: ctx.client.getDirection(),
      version: ctx.version,
    }),
    [ctx, ns]
  );
}

export interface TProps {
  id: string;
  ns?: string;
  values?: Record<string, string | number>;
  /** Automatically track click conversions when an A/B experiment is active on this key. */
  trackClick?: boolean;
  /** Optional Phase 3 QA flag to sample DOM horizontal overflow (`scrollWidth > clientWidth`). */
  checkOverflow?: boolean;
  className?: string;
}

export function T({
  id,
  ns,
  values,
  trackClick = false,
  checkOverflow = false,
  className,
}: TProps) {
  const ctx = useContext(CopyContext);
  if (!ctx) {
    throw new Error('<T /> must be used inside <CopyProvider>');
  }

  const namespace = ns ?? ctx.defaultNamespace;
  const resolved = ctx.client.resolve(id, values, namespace);
  const spanRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!checkOverflow || !spanRef.current) return;
    const el = spanRef.current;
    if (el.scrollWidth > el.clientWidth + 1) {
      ctx.client.reportOverflow(
        namespace,
        id,
        el.scrollWidth,
        el.clientWidth,
        typeof window !== 'undefined' ? window.location.pathname : undefined
      );
    }
  }, [checkOverflow, ctx.client, namespace, id, resolved.text]);

  const handleClick =
    trackClick && resolved.experimentId
      ? () => {
          ctx.client.trackConversion(resolved.experimentId!, 'click');
        }
      : undefined;

  return (
    <span
      ref={spanRef}
      className={className}
      data-lp-ns={namespace}
      data-lp-key={id}
      data-lp-exp={resolved.experimentId}
      data-lp-var={resolved.variantKey}
      onClick={handleClick}
    >
      {resolved.text}
    </span>
  );
}
