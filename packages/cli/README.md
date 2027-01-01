# @lingopulse/cli

Sync local JSON files with an existing LingoPulse project. Requires Node.js 22 or newer.
The CLI works with the dashboard's **current editable translations**, including drafts.
It never publishes, rolls back, deletes, or chooses a deployment environment. Review changes
before the next release, which can include unapproved translations.

## Install

```sh
npm install --save-dev --save-exact @lingopulse/cli@0.3.2
npx lingopulse --version
npx lingopulse --help
```

`--version`, `-v` and `version` print the installed CLI version. `--help`, `-h`,
`help` and running without arguments show usage. Both work before `init`,
without a project or API key.

## Choose a CLI key

In **Locales · Releases · Keys → API keys**, an owner or admin can issue a dedicated key.
Choose **CLI read** or **CLI write** explicitly. The default Publishable key is for the browser SDK.
For `init`, supply the **Project ID** UUID through `LINGOPULSE_PROJECT_ID` or `--project-id`.
Subsequent commands use the UUID in `lingopulse.config.json`. Both key types work
with the same `LINGOPULSE_SECRET_KEY` environment variable.

| Key | Permissions within one project |
| --- | --- |
| CLI read (`sk_cli_read_…`) | `init`, `pull`, and previews or checks in both directions |
| CLI write (`sk_cli_write_…`) | All read operations plus `push` through `/import/checked` |

Both keys can access unpublished translations across the project's locales
and namespaces. Neither can publish, roll back, use unconditional imports,
manage members or keys, or change project settings. A read key receives
HTTP 403 if a push tries to upload a change. A push with no changes sends
no write request.

The raw key is shown only at creation. Save it in your secret manager.
Keep it out of client code, flags, version control, and untrusted PR builds.
The CLI does not load dotenv files or accept a custom API URL.

### GitHub Actions and Secret key migration

Map an environment secret into the CLI step after installing dependencies.
Use separate keys and protected environments for the two workflows.

| Example | GitHub environment | Secret mapped to `LINGOPULSE_SECRET_KEY` |
| --- | --- | --- |
| [Read-only English draft check](https://github.com/prove-ability/lingopulse/blob/main/examples/github-actions/lingopulse-check.yml) | `lingopulse-read` | `LINGOPULSE_CLI_READ_KEY` |
| [Manual Korean source upload](https://github.com/prove-ability/lingopulse/blob/main/examples/github-actions/lingopulse-push.yml) | `lingopulse-read` for preview, `lingopulse-write` for upload | Read key for preview, `LINGOPULSE_CLI_WRITE_KEY` for upload |

Existing full-project Secret keys keep their permissions. Switch one consumer at a time.
Verify a writer with an intended addition and confirm the draft. Revoke the old key only
after all consumers have moved, including scheduled jobs and non-CLI services.
See the [setup and migration guide](https://github.com/prove-ability/lingopulse/blob/main/docs/cli-keys.md)
or [한국어 가이드](https://github.com/prove-ability/lingopulse/blob/main/docs/cli-keys.ko.md).

## First sync

Use a CLI write key for this example. It uses a project with Korean (`ko`) as the default locale,
English (`en`) enabled, and a `common` namespace.

```sh
# Replace the sample UUID or set LINGOPULSE_PROJECT_ID and omit --project-id.
npx lingopulse init --project-id 11111111-2222-4333-8444-555555555555
```

`init` creates only `lingopulse.config.json`. Before pushing, check that the config
includes `common`. If needed, create the `locales/ko` directory and save the following
as `locales/ko/common.json`. If that file already exists, use its contents instead.

```json
{
  "checkout": {
    "pay": "결제하기"
  }
}
```

```sh
npx lingopulse push --locale ko --namespace common --dry-run
npx lingopulse push --locale ko --namespace common
```

In the dashboard, add an English translation for `checkout.pay`, such as `Pay now`.
Pull it into `locales/en/common.json` and review the file. Git lists new, untracked
files in `git status` even when `git diff` shows no changes.

```sh
npx lingopulse pull --locale en --namespace common --dry-run
npx lingopulse pull --locale en --namespace common
git status --short -- locales/
git diff -- locales/
```

These commands sync the project's editable translations. To deliver changes to users,
review and publish a release separately in the dashboard.

**Server compatibility** — push requires the checked import route. If it is
unavailable, the CLI stops without falling back to an unconditional import.
Do not use pull as an automatic source for production fallback files. It can
include copy that has never been published.

## Configuration

Run commands from the directory containing `lingopulse.config.json`. Init validates
the project and creates this file once, with the supported locales and existing namespaces.
It uses `common` when the project has no namespaces. Commit the configuration with your app.

```json
{
  "version": 1,
  "projectId": "11111111-2222-4333-8444-555555555555",
  "format": "nested",
  "path": "./locales/{locale}/{namespace}.json",
  "locales": ["ko", "en"],
  "namespaces": ["common"]
}
```

Use `init --dir ./translations --format flat` to change defaults.
Paths use forward slashes and must stay inside this directory. Include both placeholders
once, e.g. `./locales/{locale}.{namespace}.json`. Symlinks, duplicate destinations, and
nonportable namespace names are rejected. Use letters A–Z, numbers, underscores, dots
and hyphens in namespace names, starting with a letter, number or underscore.

| Format | Example JSON |
| --- | --- |
| nested | `{"checkout":{"pay":"Pay {price}"}}` |
| flat | `{"checkout.pay":"Pay {price}"}` |

Use UTF-8, unique keys and string leaves. An empty string is a value. Use flat for
literal dotted paths. Mixing dotted keys and nested input is rejected. The nested
format cannot represent both `a` and `a.b`. Changed files use sorted keys and two spaces.

## Sync and CI

- `--locale` and `--namespace` each narrow the configured selection to one value.
  Without filters, every configured combination is included. Push requires each
  selected input file and processes the project's default locale first.
- Missing values on the receiving side are added. Destination-only keys are kept.
  Different values stop the operation. Review the keys in `--dry-run`, then scope
  `--overwrite` carefully. It uses the incoming value for **every** difference
  in the selection. Each invocation compares again. There is no saved merge base.
- Push checks source text, required variables and i18next syntax for affected keys
  across locales. Server release checks still apply. The server rejects a value
  changed since the comparison or an archived key (HTTP 409), even with overwrite.
  Archived keys are invisible in previews. A new namespace can be created by push.
- Each upload is atomic for one file. On failure, earlier files can remain applied.
  Inspect `files[].status` for applied, failed, unchanged, or pending files.
  Recheck after an interrupted write. Avoid editing local files during pull.
- `--dry-run` previews changes and conflicts. `--check` exits 2 for a directional
  difference, including conflicts. Both modes leave translations and files unchanged.
  The server can still record secret usage. A QA or input error takes priority.
- `--json` emits one JSON object with command, mode, counts, files, errors, and code.
  Counts describe planned differences. The report includes key names and paths,
  without translations or credentials.

### Placeholder QA

Run `lingopulse push --dry-run` to check the affected translations before saving.
CLI 0.3.1 and later treat `{{price}}` and `{{ price, number }}` as the same
variable. Keep dotted names and case intact. SDK `{name}` and i18next `{{name}}`
are separate requirements, even in the same message. In Korean, pair a particle
with its value, for example `{name}{name|이/가}`.

Upgrading from **0.3.0**? Use the [install command](#install) above and commit
your updated lockfile so CI uses the same checks. The CLI has bundled the QA
rules since 0.3.1. Your app's SDK version and CLI configuration can
stay the same. Publishing remains a separate dashboard action.

### CI checks and exit codes

```sh
# In a trusted checkout with a CLI read key injected as LINGOPULSE_SECRET_KEY
npx --no-install lingopulse pull --locale en --check --json
```

| Exit | Meaning |
| --- | --- |
| 0 | Success, valid preview, or check with no changes |
| 1 | Usage, configuration, data, QA, auth, network, or I/O error |
| 2 | Differences detected by check |
| 3 | Conflicting values on apply, concurrent change, or archived key |
