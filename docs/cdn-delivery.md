# CDN delivery and existing installations

Each project has three identifiers.

| Value | Where to use it | Scope |
| --- | --- | --- |
| `project.slug` | Dashboard alias | Unique within one organization |
| `project.id` | CLI configuration and management API | Project UUID |
| `project.deliveryKey` | SDK `project` option and CDN URLs | Unique across all organizations |

Copy the SDK value from **Locales · Releases · Keys**. The API assigns a public
`lp-<uuid>` value when it creates a project. Existing projects keep their previous
slug as their permanent delivery key. Public bundles can be read without a secret.
Keep private data out of translations.

Publishing writes versioned bundles under
`v1/{deliveryKey}/{env}/bundles/v{version}/` and then updates
`v1/{deliveryKey}/{env}/manifest.json`. Rollback checks the saved project,
environment, version and bundle URLs before switching the pointer. A mismatched
release returns HTTP 409. Bundles remain unchanged.

## Upgrade an existing database

Fresh installations use [schema.sql](../packages/db/schema.sql) directly.
For an upgrade, check for ambiguous or unsafe legacy addresses first.

```sql
SELECT slug, count(*) FROM projects
GROUP BY slug
HAVING count(*) > 1 OR slug !~ '^[A-Za-z0-9_-]+$';
```

If this returns rows, pause the upgrade. Confirm ownership of the live manifests
and client configurations before assigning distinct paths. One shared address
cannot safely serve two different projects. The migration aborts on these rows.
Check historical release URLs against your configured CDN base as well.
An old domain or path in a stored manifest will block rollback to that release.
Check existing locale and namespace names before upgrading. Each component may
contain ASCII letters, digits, underscores and hyphens, with dots between nonempty
parts. Namespaces also support nested components such as `checkout/buttons`.
The reserved name `__proto__` is invalid. Rename unsupported entries before
publishing. The API rejects unsafe input before saving and returns HTTP 422 for
an existing draft with an unsafe path.

1. Prepare the new API and dashboard builds. Pause project creation during the
   switch. The previous API cannot supply the new required column.
2. Run [001-project-delivery-key.sql](../packages/db/migrations/001-project-delivery-key.sql)
   as one statement. It briefly locks the projects table, copies existing addresses
   and adds uniqueness and path constraints. Rerunning it leaves assigned keys intact.
3. Deploy the new API and dashboard. Check a known manifest at its original URL.
   Confirm that the dashboard SDK example matches the API's `deliveryKey`.
   Resume project creation and refresh any already open dashboard tabs.
4. In staging, publish two releases for a new project with a slug shared by a
   different organization. Roll back to the first release and verify the other
   project's manifest and bundles stay unchanged.

After a new delivery key has been issued, keep the delivery-aware API in place.
Reverting to a slug-based writer could overwrite another project's address.
For a deployment issue, pause writes and roll forward with the key mapping intact.
SDK clients for existing projects need no change.
