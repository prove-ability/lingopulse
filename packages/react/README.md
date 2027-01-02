# @lingopulse/react

React 18/19 & Next.js App Router bindings for **LingoPulse** — OTA copy delivery, hydration-safe `applyMode`, in-context live editing overlay, DOM overflow QA, and automatic click A/B conversion tracking.

With 0.2.1, `<T trackClick>` attributes a click only when the current locale
has an eligible experiment variant. An English visitor keeps the regular text
when a campaign only targets Korean. On upgrade from 0.2.0, supply bundled
fallback text for the first run while the SDK rebuilds the OTA cache. See the
[Core upgrade guide](https://github.com/prove-ability/lingopulse/tree/main/packages/core#upgrading-from-020).

## Quick Start

Copy the public `project` value from the dashboard's **Locales · Releases · Keys** tab
(`project.deliveryKey` in the API). Existing projects keep their original value.

```tsx
import { CopyProvider, T } from '@lingopulse/react';

export function App() {
  return (
    <CopyProvider
      project="YOUR_DELIVERY_KEY"
      env="prod"
      publishableKey="pk_live_xxxx"
      locale="ko"
      applyMode="next-load"
      cdnBaseUrl="https://lingopulse-cdn.proveailab.dev"
      apiBaseUrl="https://lingopulse-api.proveailab.dev"
      fallback={{ ko: { common: { 'checkout.cta': '{planName}{planName|으로/로} 시작하기' } } }}
    >
      <button>
        <T id="checkout.cta" values={{ planName: '프로' }} trackClick checkOverflow />
      </button>
    </CopyProvider>
  );
}
```
