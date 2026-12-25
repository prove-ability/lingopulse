# @lingopulse/core

Zero-dependency TypeScript runtime engine for **LingoPulse** — dynamic i18n OTA delivery, Korean josa (조사) interpolation, translation QA rules, and deterministic A/B copy testing.

- **Node.js 18+** & modern browsers (dual ESM + CJS)
- Zero runtime dependencies, silent fallback on CDN outage

## Quick Start

```ts
import { LingoPulseClient } from '@lingopulse/core';

const client = new LingoPulseClient({
  project: 'my-saas',
  env: 'prod',
  publishableKey: 'pk_live_xxxx',
  locale: 'ko',
  cdnBaseUrl: 'https://lingopulse-api.sudoku.workers.dev/cdn',
  apiBaseUrl: 'https://lingopulse-api.sudoku.workers.dev',
  fallback: {
    ko: { common: { 'checkout.cta': '{planName} {planName|으로/로} 시작하기' } },
  },
});

await client.load();
client.t('checkout.cta', { planName: '프로' }); // "프로 로 시작하기"
client.t('checkout.cta', { planName: '팀플랜' }); // "팀플랜 으로 시작하기"
```
