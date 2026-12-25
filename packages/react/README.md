# @lingopulse/react

React 18/19 & Next.js App Router bindings for **LingoPulse** — OTA copy delivery, hydration-safe `applyMode`, in-context live editing overlay, DOM overflow QA, and automatic click A/B conversion tracking.

## Quick Start

```tsx
import { CopyProvider, T } from '@lingopulse/react';

export function App() {
  return (
    <CopyProvider
      project="my-saas"
      env="prod"
      publishableKey="pk_live_xxxx"
      locale="ko"
      applyMode="next-load"
      cdnBaseUrl="https://lingopulse-api.sudoku.workers.dev/cdn"
      apiBaseUrl="https://lingopulse-api.sudoku.workers.dev"
      fallback={{ ko: { common: { 'checkout.cta': '{planName} {planName|으로/로} 시작하기' } } }}
    >
      <button>
        <T id="checkout.cta" values={{ planName: '프로' }} trackClick checkOverflow />
      </button>
    </CopyProvider>
  );
}
```
