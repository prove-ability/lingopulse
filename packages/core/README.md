# @lingopulse/core

Zero-dependency TypeScript runtime engine for **LingoPulse** — dynamic i18n OTA delivery, Korean josa (조사) interpolation, translation QA rules, and deterministic A/B copy testing.

- **Node.js 18+** & modern browsers (dual ESM + CJS)
- Zero runtime dependencies, silent fallback on CDN outage

## Quick Start

Copy the public `project` value from the dashboard's **Locales · Releases · Keys** tab
(`project.deliveryKey` in the API). Existing projects keep their original value.

```ts
import { LingoPulseClient } from '@lingopulse/core';

const client = new LingoPulseClient({
  project: 'YOUR_DELIVERY_KEY',
  env: 'prod',
  publishableKey: 'pk_live_xxxx',
  locale: 'ko',
  cdnBaseUrl: 'https://lingopulse-cdn.proveailab.dev',
  apiBaseUrl: 'https://lingopulse-api.proveailab.dev',
  fallback: {
    ko: { common: { 'checkout.cta': '{planName}{planName|으로/로} 시작하기' } },
  },
});

await client.load();
client.t('checkout.cta', { planName: '프로' }); // "프로로 시작하기"
client.t('checkout.cta', { planName: '팀플랜' }); // "팀플랜으로 시작하기"
```

## Cache updates and rollback

- `load()` reads the manifest for the configured project and environment. It
  accepts a lower release number on rollback. A missing key, namespace or locale
  stops contributing OTA text. The app's bundled translations and normal locale
  fallbacks apply, or the key itself if no translation exists.
- The SDK checks every referenced bundle it needs for the selected locale and
  namespaces before switching. A failed download or mismatched bundle keeps
  the last complete snapshot. A later call to `load()` can try again.
- The default `applyMode: 'next-load'` keeps the current render stable. The
  next client can hydrate the saved snapshot. Use `'immediate'` to apply it as
  soon as the refresh succeeds. CDN caching still affects when a change arrives.

### Upgrading from 0.2.0

Update the SDK in your app and redeploy it. Version 0.2.0 cached app defaults
and OTA strings together, so an old cache can contain deleted text even when its
version and hashes match. The updated client starts from the app's fallback
and fetches a clean snapshot. Include fallback copy for offline starts.

After a successful save, the SDK removes the old translation entry for this
project and environment. It preserves other projects, environments and the
anonymous ID. No manual browser data reset is required. New snapshots are
scoped to the CDN base URL, project and environment. If storage is unavailable,
only immediate mode can display freshly downloaded copy in the current session.
