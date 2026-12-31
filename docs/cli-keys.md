# Use CLI keys in GitHub Actions

[한국어](./cli-keys.ko.md) · [CLI reference](../packages/cli/README.md) · [Replacing a full Secret key](#replace-a-full-secret-key)

Start with **CLI read**. Add **CLI write** only to a job that saves translations. Both work with `@lingopulse/cli@0.3.0`. That version calls the credential a “project secret” in its help. The variable name stays `LINGOPULSE_SECRET_KEY`.

| Task | Minimum key | Can change |
| --- | --- | --- |
| `init`, `pull` | CLI read | Local config or JSON files |
| `pull` or `push` with `--check` or `--dry-run` | CLI read | No files or translations |
| `push` with changes | CLI write | Editable translations via checked import |
| Publish, roll back, administer a project | Neither CLI key | Use an authorized dashboard account |

**Both keys can read unpublished drafts across the whole project.** Locale and namespace flags narrow a command. GitHub environments control access to credentials. Neither restricts the key to a locale, namespace or LingoPulse deployment environment. Use a separate project for test data. A push can affect the next release, so review drafts before publishing.

## Set up a local project

1. In the [dashboard](https://lingopulse.proveailab.dev/), open the project as an owner or admin. Under **Locales · Releases · Keys → API keys**, copy the **Project ID** (UUID). The SDK project value is a different identifier.
2. Enter a unique **Key name** such as `store-local-read`. Select **CLI read** under **Key type**. The default Publishable key is for the browser SDK. Choose **Create key**, save the one-time value in your secret manager and select **Hide key**. Issue separate keys for CI.
3. Use Node.js 22+ in the app directory. Install the pinned CLI before exposing any credentials.

```sh
npm install --save-dev --save-exact @lingopulse/cli@0.3.0
```

Inject the read key into the CLI process as `LINGOPULSE_SECRET_KEY` using your secret manager. The CLI does not load dotenv files. Keep keys out of command arguments, frontend variables, Git and logs. Supply the UUID through `LINGOPULSE_PROJECT_ID` for `init`. If the config exists, keep it and skip `init`. Later commands read `projectId` from the config.

```sh
npx --no-install lingopulse init
npx --no-install lingopulse pull --locale en --namespace common --dry-run
```

The examples use Korean (`ko`) as the default locale, English (`en`) enabled and an existing `common` namespace. Check `lingopulse.config.json` and prepare `locales/ko/common.json` and `locales/en/common.json`. For a new namespace, [add the source first](../packages/cli/README.md#first-sync). Commit the config, reviewed translations, `package.json` and `package-lock.json`. The config holds the UUID and paths, never a key.

## Run the examples

These are opt-in workflows for **your app repository**. They assume the config and npm lockfile are at its root. Adapt the branch, locale and namespace together, including both upload steps.

| Copy into `.github/workflows/` | When it runs | Result |
| --- | --- | --- |
| [lingopulse-check.yml](../examples/github-actions/lingopulse-check.yml) | Push to `main` or manual run on `main` | Checks the English draft against the local file. Exit 2 fails the job on a difference. |
| [lingopulse-push.yml](../examples/github-actions/lingopulse-push.yml) | Manual run on `main` | Previews Korean additions. Upload requires an explicit `apply` selection, a successful preview and at least one addition. |

### Protect the secrets first

In **Settings → Environments**, create the following [GitHub environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments). Allow only the protected `main` branch and no tags. Configure required reviewers for writes where available. A workflow's `environment` line alone does not require approval. If those controls are unavailable, use the read workflow with equivalent safeguards and keep writes in a trusted local session.

| GitHub environment | Environment secret | Value from LingoPulse |
| --- | --- | --- |
| `lingopulse-read` | `LINGOPULSE_CLI_READ_KEY` | Dedicated CLI read key (`sk_cli_read_…`) |
| `lingopulse-write` | `LINGOPULSE_CLI_WRITE_KEY` | Separate CLI write key (`sk_cli_write_…`) |

Use distinct [environment secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets). Avoid repository or organization secrets with the same names. Only the CLI step maps its key to `LINGOPULSE_SECRET_KEY`. Each example checks the prefix to catch mix-ups. The server enforces permissions.

Keep secret-bearing jobs on trusted code. Review changes to workflows, the lockfile, CLI config and source translations before merging. Never run untrusted PR code with either key, including via `pull_request_target`. The examples pin actions, install locked dependencies with scripts disabled before injecting a key, and use `jq` to keep key names and paths out of logs. Keep raw JSON reports private.

### Check and upload

1. Merge the chosen workflow files into the default branch. In **Actions**, select the English check and [Run workflow](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow) on `main`. A pull check sees remote additions and differing values. Local-only keys are kept. Inspect differences in a trusted checkout with the read key.
2. Run the Korean upload with **apply unchecked**. The preview fails on conflicts even though `--dry-run` alone can return 0. A preview with zero additions skips the write job. `push --check` would return 2 for intended additions, so it is used for verification after the upload.
3. Review the source file and commit. For an intended addition, start a new run with **apply checked**. Review that run's commit and counts before approving the write environment. Both jobs check out the same commit within a run. The CLI compares again at upload time and stops on conflicts. The example never passes `--overwrite`.
4. Confirm `status` is `applied` and inspect the draft in the dashboard. If the same values arrived while waiting for approval, the job may report `unchanged` and skip the write. With the read key and the same checkout, verify the source file below. Expect exit 0. OTA publication is a separate dashboard action.

```sh
npx --no-install lingopulse push --locale ko --namespace common --check
```

## Replace a full Secret key

1. **Inventory consumers.** Identify the old key by project, label and prefix. List local secret stores, CI jobs, scheduled tasks and backend services that use it. Keep browser Publishable keys separate. Move management operations to their own authorized credentials before retiring a shared Secret.
2. **Stage new keys alongside the old one.** Create separate read and write keys for the jobs above. Change one job at a time. For example, replace `secrets.LINGOPULSE_SECRET_KEY` with `secrets.LINGOPULSE_CLI_READ_KEY` on the right side of the step mapping. Keep the environment variable on the left unchanged. Remove any fallback to the full Secret.
3. **Verify each consumer.** Run the read check. For a writer, verify one reviewed addition using that job's actual project and key. A preview or an unchanged push sends no write request and cannot prove write permission. Wait for infrequent jobs to run or trigger them safely. If verification fails, pause that job and correct its key or config before continuing.
4. **Retire the old key.** Once every consumer has moved, double-check the key's project, name and prefix. Choose **Revoke** in the dashboard. Revocation is immediate. Remove the old secret from all stores, rerun the checks and monitor scheduled jobs. If a missed consumer fails, issue a new key with the minimum required permissions. A revoked key cannot be restored.

If a key was exposed, revoke it immediately, then replace it and review recent changes.

For an existing read step, the change looks like this. Use the write environment and `LINGOPULSE_CLI_WRITE_KEY` only for the upload step.

```diff
  env:
-   LINGOPULSE_SECRET_KEY: ${{ secrets.LINGOPULSE_SECRET_KEY }}
+   LINGOPULSE_SECRET_KEY: ${{ secrets.LINGOPULSE_CLI_READ_KEY }}
```

## Diagnose a failed run

| Signal | Next step |
| --- | --- |
| Missing key or wrong prefix | Check the job's environment, secret name and selected key type. Avoid printing the value. |
| Exit 1 | Check the config and file paths, then run a private preview. HTTP 401 can mean a revoked key or wrong project. For 403 on a changed push, confirm CLI write. For 422, check the source and placeholders. |
| Exit 2 | The requested direction has differences. Compare drafts and local files before deciding which to keep. |
| Exit 3 or HTTP 409 | A value conflicts, changed during sync or was archived. Fetch a fresh preview and resolve the difference. Avoid blind retries. |

An upload is atomic per file. After an interrupted multi-file sync, inspect the private report's `files[].status` and recheck the affected files before retrying.
