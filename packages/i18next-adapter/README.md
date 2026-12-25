# @lingopulse/i18next-adapter

Drop-in `i18next` backend plugin for **LingoPulse** immutable Edge CDN bundles. Keep your existing `t()` calls untouched while gaining instant OTA updates and 1-second rollbacks.

## Quick Start

```ts
import i18next from 'i18next';
import { createLingoPulseBackend } from '@lingopulse/i18next-adapter';

i18next
  .use(
    createLingoPulseBackend({
      project: 'my-saas',
      env: 'prod',
      publishableKey: 'pk_live_xxxx',
      cdnBaseUrl: 'https://lingopulse-api.sudoku.workers.dev/cdn',
    })
  )
  .init({ lng: 'ko', fallbackLng: 'ko', ns: ['common'] });
```
