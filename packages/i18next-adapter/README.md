# @lingopulse/i18next-adapter

Drop-in `i18next` backend plugin for **LingoPulse** immutable Edge CDN bundles. Keep your existing `t()` calls untouched while gaining OTA updates and manifest-pointer rollbacks without an app redeploy.

## Quick Start

Copy the public `project` value from the dashboard's **Locales · Releases · Keys** tab
(`project.deliveryKey` in the API). Existing projects keep their original value.

```ts
import i18next from 'i18next';
import { createLingoPulseBackend } from '@lingopulse/i18next-adapter';

i18next
  .use(
    createLingoPulseBackend({
      project: 'YOUR_DELIVERY_KEY',
      env: 'prod',
      publishableKey: 'pk_live_xxxx',
      cdnBaseUrl: 'https://lingopulse-cdn.proveailab.dev',
    })
  )
  .init({ lng: 'ko', fallbackLng: 'ko', ns: ['common'] });
```
