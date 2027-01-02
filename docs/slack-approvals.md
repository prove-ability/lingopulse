# Slack release approvals

Dashboard review works without Slack. To receive notifications only, add an [Incoming Webhook](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/) in project settings. Choose a channel that can see the project name, environment, request reference, actor and change counts.

**View request in LingoPulse** opens the exact project, environment and request after sign-in. Completed or superseded requests open their own history. A link never approves a request or grants access. The channel receives the decision and, for approval, the publication outcome. A failed notification does not undo a decision. Check the dashboard audit log if a message is missing.

## Open a link from Slack

- Use the browser profile where you signed in to LingoPulse. A new tab can reopen the request even after you close the first tab. If Slack uses its own browser or a different profile, open the link in your regular browser or sign in there. Private browsing has separate session storage.
- Use the LingoPulse account that belongs to the project. If the invitation predates your account, sign in with Google using the invited email. If access is missing, check the email shown, switch accounts or ask an owner or admin for an invitation. Switching signs out the current browser session and keeps the request link in the tab.
- Check the account and environment before making a decision. Opening the link only reads the request. A review still requires the appropriate role and a separate confirmation. If a link is malformed, reopen the full notification.

### Dashboard deployment

Deploy the API before the dashboard. Configure `DASHBOARD_URL` as the exact dashboard origin and build the dashboard with `VITE_API_BASE_URL` pointing to a separate HTTPS API origin on the same site (as on the hosted service). Allow first-party cookies. Admin tokens, custom API connections and the local HTTP proxy retain their tab-scoped behavior.

The API exchanges a signed user session for a host-only `__Host-lp_session` cookie with `Secure`, `HttpOnly` and `SameSite=Lax`. Restoring a tab keeps the original expiry (up to seven days from sign-in). The API checks the dashboard origin, expected user and current membership on protected project requests. Browser storage carries only a change notification for cross-tab sign-out. Signing out clears this browser's cookie. Sessions in other profiles and separately issued bearer credentials retain their own expiry.

Removing a member blocks the next protected request. An open review closes and the dashboard removes that organization’s projects from its list when a project request reports missing membership or when an access check confirms removal. Reviews check on tab return or window focus, and every 30 seconds while visible. Already loaded content can remain until the next successful check, particularly offline or if a browser suspends timers. The account stays signed in and can switch accounts at the original link.

After upgrading from a tab-only release, refresh the existing signed-in dashboard once to move its valid login to the browser session. A later logout or account change prevents older tabs from restoring a prior identity. Test with `pnpm exec vitest run browserSession dashboardSession SlackApprovals`.

### Session restore limits

A zone rate limit on all of `/api/v1/auth/` also counts browser preflights and tab restores. A block before the Worker runs can look like a CORS error because the browser cannot read the edge response. Check Cloudflare Security Events for the restore path, method and time before changing allowed origins.

1. Deploy the API with the [Workers rate limit binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) `SESSION_RESTORE_LIMITER` from `apps/api/wrangler.toml`. Use a separate namespace per environment. Valid restore requests have their own budget of 10 per 10 seconds per connecting IP at each Cloudflare location. A missing or unavailable binding returns 503.
2. Verify a dashboard-origin `OPTIONS` with requested header `x-lingopulse-session` returns 204 and an anonymous `POST` with `X-LingoPulse-Session: restore` returns 200 with a null user. Both must allow the exact dashboard origin and credentials. Deploy the dashboard.
3. If the zone has a shared authentication rate limit, update only that rule's expression. Keep its action, threshold and other authentication paths unchanged. The hosted expression is

   ```text
   (http.host eq "lingopulse-api.proveailab.dev" and starts_with(http.request.uri.path, "/api/v1/auth/") and not (http.request.uri.path eq "/api/v1/auth/browser-session/restore" and http.request.method in {"OPTIONS" "POST"}))
   ```

4. Sign in and open the same Slack link in two new tabs. Confirm the same account and request history. A restore over quota returns a credentialed, non-cacheable 429 with `Retry-After: 10`. Wait ten seconds before retrying. It does not clear or extend the cookie.

For rollback, restore the previous zone rule **before** rolling back the API. Keep both checks active during the transition.

## Enable buttons

1. **API operator** — Apply [migration 005](../packages/db/migrations/005-slack-approvals.sql) after 004 before upgrading the API. Fresh installations use [schema.sql](../packages/db/schema.sql). Set `DASHBOARD_URL` to the HTTPS dashboard origin.
2. **Slack app manager** — Enable Incoming Webhooks and [Interactivity](https://docs.slack.dev/interactivity/handling-user-interaction/) on the same app. Set the Request URL to `https://lingopulse-api.proveailab.dev/api/v1/slack/interactions` or your API origin with the same path. Create a webhook for a private test channel. The integration does not require access to message history or email addresses.
3. **API operator** — Set the app ID and [Signing Secret](https://docs.slack.dev/authentication/verifying-requests-from-slack/) from that app's Basic Information. From the repo root, use the interactive prompts below. Keep both the signing secret and webhook URL out of source control, tickets and logs.

   ```sh
   pnpm --filter @lingopulse/api exec wrangler secret put SLACK_APP_ID
   pnpm --filter @lingopulse/api exec wrangler secret put SLACK_SIGNING_SECRET
   ```

4. **Project owner** — Save the webhook under **Locales · Releases · Keys**. Check that the displayed app ID matches the app that created it. The API accepts one signing app per deployment. Enable Slack decisions for this project. Requests submitted before enabling keep their original messages.
5. **Each owner or admin** — Choose **Connect account** on a new pending request. Paste only the code you requested yourself into the same project's Slack settings within five minutes. Never share a code or enter one supplied by someone else. The code is single-use and stored only as a hash.

## Review a request

- Choose **Review in Slack** to see a private diff, then **Approve and publish** to confirm. A reviewer cannot decide their own request. Changes to the draft or active release require a fresh review. Approval activates a release and triggers CDN delivery.
- Use the dashboard for more than ten changed translations, long or potentially sensitive values, default locale changes or changed experiment settings. Slack receives no partial diff for those cases.
- Choose **Reject request** and confirm, or reject in the dashboard to enter a reason. Request notes and rejection reasons stay out of these channel messages. Existing direct publication notifications can include notes.
- An HTTP acknowledgement confirms receipt. Check the private reply and **Release audit log** for the result. The decision includes the linked LingoPulse reviewer and server timestamp, plus the Slack workspace and user IDs. Publication and CDN delivery have a separate audit entry. To inspect one request, use `GET /api/v1/projects/:id/releases/audit?env=prod&requestId=<uuid>` with project access.

## Disconnect and verify

Unlink your own account in settings. Disabling Slack decisions or changing the webhook clears the project's links and codes. Earlier decisions remain attributable. Reconnect each reviewer before resuming Slack decisions.

For a live check, use a dedicated project and test channel. Have an editor submit a request, reject it, then approve a second one. Confirm the first link still opens the rejection, the second links to exactly one approval and publication, and the CDN serves the reviewed draft. Disable Slack decisions and check that dashboard review still works.

Run the offline tests with `pnpm exec vitest run slackActions slackSettings slackReleases SlackApprovals`. They use local PostgreSQL and mock Slack transport.
