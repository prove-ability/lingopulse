# GitHub release notes

[GitHub Releases](https://github.com/prove-ability/lingopulse/releases) tracks public npm versions. The [workflow](../../.github/workflows/releases.yml) publishes notes and the corresponding Git tag. npm publishing, app deployments and translation releases remain separate operations.

| Package group | Historical releases | New tag format |
| --- | --- | --- |
| Core, React and i18next adapter | [v0.1.0](./v0.1.0.md) · [v0.2.0](https://github.com/prove-ability/lingopulse/releases/tag/v0.2.0) | `sdk-vX.Y.Z` |
| CLI | [v0.3.0](./v0.3.0.md) | `cli-vX.Y.Z` |

Separate prefixes let the SDK and CLI use the same version number. The two backfilled releases use reviewed notes and historical implementation commits. The original v0.2.0 release stays intact.

## Ship a version

1. Bump all three SDK manifests together or bump `packages/cli/package.json` independently. Use meaningful PR titles so readers can understand the changes in the generated notes. Merge the PR and wait for main CI.
2. Build, test and publish the intended packages to npm from the same clean, green main checkout. Keep package sources unchanged while publishing the SDK group. All three SDK versions must be public before the group gets a release.
3. Check [GitHub Releases runs](https://github.com/prove-ability/lingopulse/actions/workflows/releases.yml) and confirm the tag, installation command and comparison link. The workflow runs after successful main push CI and checks again hourly at minute 23 UTC for later npm publishes. Use **Run workflow** on main for an immediate check. No manual tag or npm token in Actions is needed.

The script scans changes to public package manifests along main's first-parent history. A bump alone is insufficient. The version must exist in the public npm registry. When npm supplies `gitHead`, the workflow uses it. Otherwise it infers the source from the last main commit touching that package group by the npm publication time. This fallback assumes a clean main build. It cannot identify uncommitted changes. Both the new source and the workflow checkout must have successful main CI. A prerelease such as `0.4.0-rc.1` stays off Latest. Temporary npm staging versions absent from the manifests are ignored.

Each new release lists the versioned npm packages, up to 50 recent commits touching that package group since its previous stable release, a full comparison link and a pinned install example. Existing published notes are preserved, including manual edits.

## Preview or retry

Use a full checkout with fresh tags. The default command makes read-only requests to GitHub and npm. It previews candidates without checking CI or creating tags. Publishing runs only in the main workflow.

```sh
git fetch origin main --tags
node scripts/github-releases.mjs
pnpm exec vitest run scripts/github-releases.test.mjs
```

- **Waiting for npm** means a package version has not appeared yet. Check all expected packages before retrying. A registry failure or mismatched metadata fails the job.
- **CI required** means the selected main commit needs a successful push build. Inspect that run and retry after it passes.
- **Tag conflict, draft or empty release** requires review. Compare the tag with the npm source and main history. The script never moves tags, edits notes or publishes an existing draft. Resolve the discrepancy before rerunning. A failure in one group leaves the other eligible to publish.
- If the schedule is inactive, check the [GitHub Actions schedule rules](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) and use the manual run on main.
