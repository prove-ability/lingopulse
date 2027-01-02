# AGENTS.md — LingoPulse

This repository is **LingoPulse**, an open-source dynamic i18n OTA delivery, translation QA, and copy A/B testing platform with $0 per-seat pricing.

## Live URLs & Published Packages

- **Dashboard & Free JSON QA Checker:** https://lingopulse.proveailab.dev/
- **API (Cloudflare Workers):** https://lingopulse-api.proveailab.dev
- **Edge CDN (Cloudflare R2):** https://lingopulse-cdn.proveailab.dev
- **Repository:** https://github.com/prove-ability/lingopulse (`main` branch)
- **npm SDKs (MIT, release group `v0.2.1`):**
  - `@lingopulse/core`
  - `@lingopulse/react`
  - `@lingopulse/i18next-adapter`
- **npm CLI (`v0.3.2`, MIT, Node 22+):** [`@lingopulse/cli`](https://www.npmjs.com/package/@lingopulse/cli)
- **Disquiet product page:** https://disquiet.io/products/lingopulse

## Monorepo Layout

- `packages/core` — `@lingopulse/core`: zero-dependency runtime (BCP 47 fallback chains, `Intl.PluralRules`, RTL detection, Korean particle/조사 engine, QA rules, FNV-1a bucketing, two-proportion Z-test).
- `packages/react` — `@lingopulse/react`: `CopyProvider` (`ssrSafe: true` by default), `useT`, `<T />` (`checkOverflow`, `trackClick`), `InContextOverlay`.
- `packages/i18next-adapter` — `@lingopulse/i18next-adapter`: drop-in `i18next` backend plugin.
- `packages/db` — Drizzle ORM schema & `schema.sql` for Neon PostgreSQL (21 tables).
- `packages/cli` — Node 22+ JSON sync CLI. See `packages/cli/README.md`. Push must use `/import/checked` with expected values and never retry via the dashboard's legacy import.
- `apps/api` — Hono API on Cloudflare Workers (`wrangler.toml`, R2 binding `BUNDLES` → `lingopulse-bundles`, Neon Postgres via `@neondatabase/serverless`).
- `apps/dashboard` — Vite + React 19 + Tailwind CSS v4 SPA (`wrangler.jsonc`, static assets deployed to `lingopulse-dashboard`). Seven locale options on landing and sign-in, bundled KO/EN/zh-Hans/zh-Hant project editor with `@lingopulse/react`, 32 regional locale presets.
- `apps/demo` — Sample React consumer app.
- `docs/` — Reference specs (`product-plan.md`, `phase1-spec.md`, `design-system.md`, `launch-kit.md`, `marketing-automation.md`).

## Tooling, Build, Test & Deploy Commands

- **Toolchain:** Node `>=22.0.0`, `pnpm@12.30.1`, TypeScript `7.1.2` (Go-native `tsc` with `--emitDeclarationOnly` for SDK packages), Vitest `5.1.2`, Husky pre-push hook (`pnpm typecheck && pnpm test`).
- **Standard verification order** (build packages first so workspace declarations are fresh):
  ```bash
  pnpm build
  pnpm typecheck
  pnpm test
  ```
- **Local dev:**
  - API: `pnpm --filter @lingopulse/api dev`
  - Dashboard: `pnpm --filter @lingopulse/dashboard dev`
- **Deploy:**
  - API Worker: `pnpm --filter @lingopulse/api deploy`
  - Dashboard SPA: set `VITE_API_BASE_URL=https://lingopulse-api.proveailab.dev` for the production build, then `pnpm --filter @lingopulse/dashboard build` and `pnpm --filter @lingopulse/api exec wrangler deploy --config ../dashboard/wrangler.jsonc --keep-vars`.
  - Publish SDKs to npm: `pnpm publish:sdk` (bump versions in `packages/core`, `packages/react`, `packages/i18next-adapter` first)
  - The CLI has its own release cycle. `pnpm publish:sdk` covers only the three SDKs.
  - [GitHub release notes](./docs/releases/README.md) are automatic after main CI and public npm publication. Ship from a clean main checkout. Preview with `node scripts/github-releases.mjs` after fetching full history and tags. Leave existing releases and tags in place.

## Engineering Rules & Invariants

1. **Zero runtime deps in `@lingopulse/core`:** Keep `packages/core` dependency-free, Node `>=18` compatible, dual ESM + CJS via `tsup` + native `tsc --emitDeclarationOnly`.
2. **Next.js App Router safety in `@lingopulse/react`:** Preserve `'use client'` banners in bundled outputs and keep `ssrSafe: true` as the default to prevent hydration mismatches.
3. **Immutable OTA rollback model:** Never mutate published content-hashed JSON bundles in R2; rollbacks must only update `manifest.json`.
   Use `projects.deliveryKey` for all CDN paths and SDK configuration. Slugs are organization-scoped. See [the migration and rollout guide](./docs/cdn-delivery.md).
4. **Release-blocking QA:** Preserve HTTP 422 for missing SDK `{name}` or i18next `{{name}}` variables. Use the source-aware helpers in `packages/core/src/qa.ts` across the free checker, CLI and API. Add shared examples in `tests/placeholder-cases.ts`.
5. **Secrets hygiene:** Never read, print, or commit `.env.local` or `apps/api/.dev.vars`.
6. **Before pushing:** Husky runs `pnpm typecheck && pnpm test` on `pre-push`. Always run `pnpm build && pnpm typecheck && pnpm test` after cross-package changes.
7. **CLI permissions** — Keep management routes closed to CLI keys. The three sync reads accept both CLI grants. Only `cli_write` adds checked import. Existing databases need [migration 002](./packages/db/migrations/002-cli-key-types.sql) before enabling issuance. See the [CLI permissions guide](./packages/cli/README.md#choose-a-cli-key).
8. **Production review** — Require the prod diff's `reviewToken` for every prod publish. Recheck the reviewed data before activation. A 409 requires a fresh review and explicit confirmation. Never auto-retry with a new token. Keep direct dev and staging publishing intact.
9. **Rollback review** — Compare immutable snapshots within one project and environment. All rollbacks require a fresh active-to-target review. Reject stale approvals and guard the R2 manifest against out-of-order writes. Preserve drafts, snapshots and immutable bundles.
10. **Release audit** — Apply [migration 003](./packages/db/migrations/003-release-audit.sql) before deploying the API. Bind attribution to authenticated principals, insert the event with the activation, and record success only after R2 delivery. Never copy credentials or audit metadata into public manifests or bundles.
11. **Release approvals** — Apply [migration 004](./packages/db/migrations/004-release-approvals.sql) after 003. Editors request, a different signed-in owner/admin approves and publishes or rejects. Block direct publishing while any request is pending. Recheck the request, revision and roles at activation. Test with `pnpm exec vitest run apps/api/src/__tests__/releaseApprovals.test.ts`.
12. **Optional Slack decisions** — Apply [migration 005](./packages/db/migrations/005-slack-approvals.sql) after 004. Keep dashboard review independent of Slack delivery. Require a signed Slack interaction, project opt-in, account link and current reviewer permissions. Preserve decision source on the request and keep private replies off public webhooks. See [setup and tests](./docs/slack-approvals.md).

## Current Project Handoff State

### Already Completed
- Full MVP deployed (Cloudflare Workers API, R2 CDN, Neon Postgres, Cloudflare Workers static dashboard).
- SDK `v0.2.1` groups cache recovery with locale-aware experiments. Verify all three npm packages and the `sdk-v0.2.1` release before announcing availability. Preserve the [0.2.0 cache upgrade path](./packages/core/README.md#upgrading-from-020) and validate variables on every experiment variant against the current source.
- CLI 0.3.2 supports `--version`, `-v`, `version` and `help` before setup. It shares source-aware placeholder QA with the checker and API. `init` creates only the config. `push` and `pull` sync editable translations. Publishing is a separate dashboard action.
- 32 regional locale presets, SEO/OG/favicons/webmanifest, accessibility improvements, Husky pre-push hook, and TypeScript `7.1.2` upgrade all merged on `main`.

### Active Launch & Product Priorities
- **Launch milestones:**
  - Disquiet (`https://disquiet.io/products/lingopulse`): still `승인 대기중` as of 2026-12-30; once approved, publish the first Makerlog.
  - **2027-01-02 (Sat):** GeekNews (`https://news.hada.io/write`) 7-day new-account posting restriction lifts → Show GN + Show HN + Reddit launch day. Check the deployed language coverage against `docs/launch-kit.md` before posting.
- **Next engineering roadmap candidates:**
  1. **Monetization (`Polar.sh`):** Plan gating & billing integration (intentionally disabled during Early Access).
  2. **Launch polish / feedback fixes:** Rapid bugfixes and DX improvements from Early Access users after the 2027-01-02 launch.
