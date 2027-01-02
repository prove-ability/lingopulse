# LingoPulse

**Dynamic i18n OTA delivery, automated & visual translation QA, and copy A/B testing — with $0 per-seat pricing.**

[![npm @lingopulse/core](https://img.shields.io/npm/v/@lingopulse/core?label=%40lingopulse%2Fcore&color=6366f1)](https://www.npmjs.com/package/@lingopulse/core)
[![npm @lingopulse/react](https://img.shields.io/npm/v/@lingopulse/react?label=%40lingopulse%2Freact&color=6366f1)](https://www.npmjs.com/package/@lingopulse/react)
[![npm @lingopulse/i18next-adapter](https://img.shields.io/npm/v/@lingopulse/i18next-adapter?label=%40lingopulse%2Fi18next-adapter&color=6366f1)](https://www.npmjs.com/package/@lingopulse/i18next-adapter)
[![npm @lingopulse/cli](https://img.shields.io/npm/v/@lingopulse/cli?label=%40lingopulse%2Fcli&color=6366f1)](https://www.npmjs.com/package/@lingopulse/cli)
[![License: MIT](https://img.shields.io/badge/license-MIT-emerald.svg)](./packages/core/package.json)

> **Live Dashboard, Playground & Free Client-side JSON QA Checker (No Signup):** https://lingopulse.proveailab.dev/

앱 재배포 없이 다국어 문구를 수정·롤백하고, 변수 누락·한국어 조사·글로벌 복수형/RTL·실제 화면 DOM 잘림 QA·카피 A/B 테스트까지 SDK 한 줄로 끝내는 오픈소스 i18n 플랫폼입니다.

---

## Why LingoPulse?

| Pillar | What you get out of the box |
|---|---|
| **A. OTA Delivery & Rollback** | Immutable content-hashed JSON bundles on **Cloudflare R2 Edge CDN** + short-TTL `manifest.json` pointer. Rollback by switching the manifest pointer (client visibility depends on caching and SDK apply mode), offline-safe bundled `fallback`, and SSR-safe hydration (`ssrSafe: true` default in React). |
| **B. Zero-Cost Rule & Visual QA** | Release-blocking `{placeholder}` validation (`HTTP 422`), glossary enforcement, zero-dep **BCP 47 regional fallback** (`zh-TW → zh-Hant → zh`, `en-US → en`), native **`Intl.PluralRules`** pluralization, automatic **RTL** detection, deterministic **Korean particle (조사)** engine (`{planName\|으로/로}` including `ㄹ` batchim), production **DOM overflow** (`scrollWidth > clientWidth`) telemetry, **HMAC in-context live editor**, and **Slack webhook alerts**. |
| **C. Copy A/B Testing** | Deterministic **FNV-1a** traffic bucketing, daily aggregated telemetry, **two-proportion Z-test** significance evaluation, and 1-click winner promotion. |
| **Unlimited Seats ($0)** | Invite engineers, PMs, designers, and translators with multi-tenant RBAC (`owner` / `admin` / `editor` / `viewer`) and zero per-seat surcharges. |

---

## 5-Minute Quickstart

Copy the SDK `project` value from **Locales · Releases · Keys** into the examples below.
The API returns it as `project.deliveryKey`. It is a public CDN identifier. New projects
get a unique `lp-…` value even when two organizations pick the same slug. Existing
integrations keep their original address. The CLI uses the separate project UUID.

Self-hosting an existing database? Follow the [CDN migration instructions](./docs/cdn-delivery.md) before upgrading the API.

### Option 1: React / Next.js (`@lingopulse/react`)

```bash
npm install @lingopulse/react
```

```tsx
import { CopyProvider, T } from '@lingopulse/react';

export function App() {
  return (
    <CopyProvider
      project="YOUR_DELIVERY_KEY"
      env="prod"
      publishableKey="pk_live_xxxx"
      locale="ko"
      defaultLocale="en"
      fallback={{
        ko: {
          common: {
            'checkout.cta': '{planName}{planName|으로/로} 지금 시작하기',
          },
        },
        en: {
          common: {
            'checkout.cta': 'Start with {planName} now',
            'billing.seats': '{count|=0:No seats/one:1 active seat/other:# active seats}',
          },
        },
      }}
    >
      <button>
        <T id="checkout.cta" values={{ planName: '프로' }} trackClick checkOverflow />
      </button>
    </CopyProvider>
  );
}
```

### Option 2: Existing `i18next` Projects (`@lingopulse/i18next-adapter`)

```bash
npm install @lingopulse/i18next-adapter
```

```ts
import i18next from 'i18next';
import { createLingoPulseBackend } from '@lingopulse/i18next-adapter';

i18next
  .use(
    createLingoPulseBackend({
      project: 'YOUR_DELIVERY_KEY',
      env: 'prod',
      publishableKey: 'pk_live_xxxx',
    })
  )
  .init({ lng: 'en-US', fallbackLng: 'en', ns: ['common'] });
```

### Placeholder QA

The free JSON checker, CLI 0.3.1+, dashboard and API compare required
variables against the source text. A translation may reorder or repeat variables.
Missing variables block checked translation imports and OTA releases with HTTP 422.

| Source | Translation | Result |
| --- | --- | --- |
| `Total {{price}}` | `합계 {{ price, number }}` | Pass |
| `Hi {{user.name}}` | `안녕 {{user.id}}` | Missing `{{user.name}}` |
| `Hi {{name}}` | `안녕 {name}` | Missing `{{name}}` |
| `Hi {name}` | `안녕 {{name}}` | Missing `{name}` |

Names are case-sensitive. With the default [i18next delimiters](https://www.i18next.com/translation-function/interpolation),
spacing, the unescape marker (`-`) and [formatters](https://www.i18next.com/translation-function/formatting)
do not change variable identity. QA does not rewrite the text or check whether
unescaped output is safe. Keep escaping enabled for untrusted values.
See the [CLI compatibility note](./packages/cli/README.md#placeholder-qa).

---

### Target an A/B test by locale

Choose one or more project locales under Experiments. Supply both variants in
every selected locale, including the variables required by the source. A
Korean-only test leaves English readers on their regular translations. Regional
matches such as `en-GB` → `en` still work. Unsupported locales contribute no
experiment exposures or conversions.

Publish the environment after starting or pausing an experiment. Inspect each
language in the release review. The API rechecks the current source on start,
winner promotion and release, including approved releases. Fix a rejected draft
or pause a legacy experiment that fails validation before publishing again.
The i18next backend serves regular translations. Use Core or React for A/B
assignment.

Upgrading from 0.2.0? See the [cache migration guide](./packages/core/README.md#upgrading-from-020).
Update the SDK in the consuming app and redeploy it to receive these fixes.

## Architecture

- **SDKs (`packages/core`, `packages/react`, `packages/i18next-adapter`):** Dual ESM + CJS builds via `tsup`, Node 18+ compatible, zero runtime dependencies in `@lingopulse/core`, `'use client'` banner preserved for Next.js RSC.
- **API (`apps/api`):** Hono on Cloudflare Workers (V8 Isolates + Smart Placement) + R2 native binding (`lingopulse-bundles`) + Neon PostgreSQL (`@neondatabase/serverless` + Drizzle ORM).
- **Dashboard (`apps/dashboard`):** Vite + React 19 + Tailwind CSS v4 semantic Light/Dark design system, self-dogfooding `@lingopulse/react`.
- **Zero Runtime AI Costs:** Static Edge JSON serving at runtime; context-aware AI batch translation (Gemini / OpenAI) runs design-time only with BYOK support.

## Local JSON and CI

Install [`@lingopulse/cli` v0.3.2](https://www.npmjs.com/package/@lingopulse/cli) with Node.js 22+. In **Locales · Releases · Keys**, copy the project UUID and create a **CLI read** key for checks or a **CLI write** key for the push example below.

Both keys can read draft translations. Only CLI write can save changes through checked import. Neither key can publish, roll back or manage a project.

**GitHub Actions** · [Set up CLI keys](./docs/cli-keys.md) · [한국어 가이드](./docs/cli-keys.ko.md) · [Replace a full Secret key](./docs/cli-keys.md#replace-a-full-secret-key)

Copy the [read-only draft check](./examples/github-actions/lingopulse-check.yml) into your app to detect English copy changes on `main`. The [manual source upload](./examples/github-actions/lingopulse-push.yml) previews new Korean keys by default. Configure the protected environments in the guide before enabling uploads.

```sh
npm install --save-dev --save-exact @lingopulse/cli@0.3.2
npx lingopulse --version
# Now inject LINGOPULSE_PROJECT_ID and LINGOPULSE_SECRET_KEY from your secret store.
npx lingopulse init
```

`init` creates only `lingopulse.config.json`. For a project with Korean as the default locale and English enabled, create `locales/ko/common.json` with `{"checkout":{"pay":"결제하기"}}` or use your existing source file. Check that `common` is in the configuration.

```sh
npx lingopulse push --locale ko --namespace common --dry-run
npx lingopulse push --locale ko --namespace common
# After adding the English translation in the dashboard
npx lingopulse pull --locale en --namespace common
```

Sync reads and writes editable translations, including drafts. See the [CLI guide](./packages/cli/README.md) for conflict handling and CI checks.

### Review saved drafts before publishing

In the dashboard, select **dev**, **staging** or **prod** and open **Compare drafts** in the workspace header. Search by namespace, key or text and filter by locale or change type. Each row shows one translation in the active release alongside its saved value. An empty string and an absent translation are different.

Before the first release, every saved translation appears as an addition. After a rollback the comparison follows the restored version. Use **Refresh** to pick up changes from a teammate or CLI push. The totals count translations only. Review dialogs also show the default locale and flag changes to active A/B tests. Publishing is a separate action and includes all saved translations, even when you filter the comparison.

**Publish to prod** opens a final review. Check the project, current version, totals and every translation marked for removal. Removing a key translated into three locales counts as three removals. Expand the full comparison to inspect the text. Cancel or press Escape to leave without publishing.

If the saved translations or active release change after comparison, select **Review latest changes** and confirm again. LingoPulse checks the reviewed revision on the server and never retries a rejected publish automatically. For owners and admins, **dev** and **staging** keep their direct publish flow when there is no pending request.

**API clients** publishing to prod must first fetch `GET /api/v1/projects/:id/releases/diff?env=prod`. Review the full response, then send its `reviewToken` with `env: "prod"` to `POST /api/v1/projects/:id/releases`. A missing or outdated token returns HTTP 409 with `details.code` set to `REVIEW_REQUIRED`. Fetch a new comparison and obtain a new confirmation. The token does not grant publish access.

### Request and approve a release

The workflow applies separately to **dev**, **staging** and **prod**.

1. **Editor** — Save your drafts, choose **Request release to prod** (or the selected environment), review the changes and add an optional release note. **Send request** leaves the active release and CDN untouched.
2. **Owner or admin** — Open the same project and environment. Use **Refresh** if the workspace is already open. Choose **Review request** to check the requester, note, additions, edits, removals, default locale and A/B test warning. Choose **Approve and publish** to publish that revision immediately, or **Reject…** to return it with an optional reason. The requester cannot decide their own request, even if promoted.
3. **Team** — Open **Locales · Releases · Keys → Release audit log**. Match the request ID across the request, decision and publish result. Approval and CDN delivery have separate outcomes. A failed delivery does not reopen the approved request.

One request can be pending per environment. Changes to the saved revision, live release, default locale or active experiments can invalidate it. Removing the requester or reducing them to viewer also prevents approval. An editor can replace an outdated request after reviewing the latest changes. An owner or admin can reject it. Direct publishing, including automation with full secret keys, is blocked until the request is resolved. With no pending request, owners, admins and full secret keys retain direct publishing. Viewers have read-only access. CLI keys cannot access the release workflow.

For API clients, use paths relative to `/api/v1/projects/:id`. Request and decision actions require signed-in users.

| Action | Endpoint and input |
| --- | --- |
| Check the queue | `GET /releases/requests?env=prod` returns the current request or `null`. |
| Review | `GET /releases/diff?env=prod` returns the diff, `reviewToken` and `pendingRequest`. |
| Request | Editor sends `env`, `reviewToken` and optional `notes` to `POST /releases/requests`. |
| Approve and publish | A different owner or admin fetches the diff, reviews it and sends `env`, `requestId` and `reviewToken` to `POST /releases`. The release keeps the original note. |
| Reject | A different owner or admin sends `{}` or optional `notes` to `POST /releases/requests/:id/reject`. |

HTTP 409 with `REQUEST_PENDING` calls for reviewing the pending request. For `REVIEW_REQUIRED`, refresh and review the latest state before taking another action. Never automatically retry a decision.

### Optional Slack notifications and decisions

Add a Slack Incoming Webhook in project settings to receive request, approval and rejection notifications. **View request in LingoPulse** opens the exact review or its completed audit trail after sign-in. An approval message also reports the CDN delivery outcome.

Open the link in the same browser profile to reuse your LingoPulse sign-in. If the wrong account opens, [switch accounts and return to the request](./docs/slack-approvals.md#open-a-link-from-slack).

Owners can [enable decisions in Slack](./docs/slack-approvals.md) with a configured Slack app. Each owner or admin connects their own account and reviews the changes privately. The audit log records the LingoPulse reviewer, decision time and Slack workspace and user IDs. Dashboard approvals remain available with Slack disabled or offline.

## Compare releases and review a rollback

Open **Locales · Releases · Keys → Release history** in the environment you want to inspect. Pick two versions and choose **Compare versions**. Swap them to reverse the comparison. An addition exists only in the destination, a removal only in the starting version. Each key and locale counts separately. Search and filters narrow the list without changing the totals. The dashboard lists up to 30 releases per environment, including the active one.

**Review rollback** always compares the current live release with the selected target. Check the direction, removals, changed translations, default locale and any change in the published A/B test configuration. Cancel or press Escape to leave without a write. Confirming changes the active release and CDN manifest for all locales. It preserves drafts, experiment editor settings, the original release records and immutable bundles. The audit log records the rollback separately. Cache and SDK settings affect when clients see the change.

For API clients, all paths below are relative to `/api/v1/projects/:id`. Use release UUIDs from `GET /releases?env=prod`.

1. Compare two releases with `GET /releases/compare?env=prod&from=<release-id>&to=<target-id>`. This read-only comparison cannot authorize a rollback.
2. Fetch the current impact with `GET /releases/compare?env=prod&from=active&to=<target-id>`. Review the returned versions, changes and experiment summary.
3. After confirmation, send `{"reviewToken":"<token from step 2>"}` to `POST /releases/<target-id>/rollback`. All environments require this token. A missing or stale review returns HTTP 409 with `REVIEW_REQUIRED`. Refresh the history, review again and obtain a new confirmation. Never automatically retry the action.

Project viewers can compare releases. Rollback requires an owner, admin or full secret key. CLI keys cannot use these routes.

## Release audit log

Open **Locales · Releases · Keys → Release audit log** to see who published or rolled back an environment, when it happened, and which versions were involved. The log shows the newest 20 actions first. Select **Load older activity** for earlier pages. Release history still shows the original publisher and release note when a version is reactivated. Older releases without attribution show **Not recorded**.

- Add an optional release note in the prod review dialog or use **Add a release note** next to the dev or staging publish controls. You can enter a separate reason when confirming a rollback. Each field accepts up to 500 UTF-16 code units. Project members can read both. Slack webhooks receive direct publish notes. Approval notifications omit request notes and rejection reasons. Keep credentials and sensitive information out of these fields.
- A signed-in action uses the session identity. Secret-key activity uses the key’s database ID. The dashboard abbreviates IDs to distinguish actors with similar names. Bootstrap admin activity has a separate label. No credential material is used for attribution.
- Each activation starts as `pending` and becomes `succeeded` after the manifest write. Delivery errors are `failed`, and a newer action can leave an older one `superseded`. An interrupted operation may remain unconfirmed. Refresh the history and check delivery before taking further action. Cancellation and rejections before activation leave no execution record.

Direct publication, release requests, rejections and rollbacks accept the optional JSON field `notes` (500 UTF-16 code units). Rejection reasons stay in the audit log. Read the log with `GET /api/v1/projects/:id/releases/audit?env=prod`. Add `requestId` to filter by request. For the next page, send the returned `nextCursor` as `cursor` with the same environment and filter. Project members and full secret keys can read the log. CLI keys cannot. Audit data stays out of public CDN files.

**Self-hosting** requires [migration 003](./packages/db/migrations/003-release-audit.sql), [migration 004](./packages/db/migrations/004-release-approvals.sql) and [migration 005](./packages/db/migrations/005-slack-approvals.sql) in order before deploying the updated API to an existing database. New installations use [schema.sql](./packages/db/schema.sql). No history is inferred for past actions.

## Dashboard languages

The editor uses `@lingopulse/react` with bundled Korean, English, Simplified Chinese and Traditional Chinese translations. On first visit, Chinese browser preferences select the script by region (CN/SG → zh-Hans, TW/HK/MO → zh-Hant) unless a script is specified. A saved selection takes precedence. Other interface languages fall back to English in the editor. [Watch the 14-second playground demo](./docs/media/LingoPulse-playground.gif) for Korean particles and Arabic plurals.

## Monorepo Structure

```text
lingopulse/
├── packages/
│   ├── cli/               # @lingopulse/cli — JSON sync and CI checks (Node 22+)
│   ├── core/              # @lingopulse/core — zero-dep runtime, BCP 47 fallback, Intl.PluralRules, Korean josa, QA, FNV-1a, Z-test
│   ├── react/             # @lingopulse/react — CopyProvider (SSR-safe), useT (with dir), <T />, InContextOverlay
│   ├── i18next-adapter/   # @lingopulse/i18next-adapter — drop-in i18next backend plugin
│   └── db/                # PostgreSQL schema.sql & Drizzle ORM schema (21 tables)
├── apps/
│   ├── api/               # Hono Workers API (Auth, RBAC, R2 publish/rollback, QA, A/B, Slack webhooks)
│   ├── dashboard/         # Landing, Free JSON QA Checker, and multi-tenant Dashboard SPA
│   └── demo/              # Sample React consumer app
└── docs/                  # Product plan, design system, marketing & launch guides
```

## Package releases

Read the [GitHub release notes](https://github.com/prove-ability/lingopulse/releases) for each published version.
The three SDKs ship together. The CLI has its own release cycle.
See the [release guide](./docs/releases/README.md) for tag names and automatic publication.

## Local Development

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm test
```

## License

MIT (SDK packages) · Built & maintained by [@prove-ability](https://github.com/prove-ability).
