# TOAUS07 · Schedule `connections.oauth.refresh` and the notification kind `connections.oauth.failed`

## Outcome

Tokens are kept fresh even when no workflow calls the connection, and administrators learn once
when a vendor refuses a refresh (`autobuild/SPEC.md` Q37.64).

1. **Notification kind** in `packages/server/src/notifications/kinds.ts`, after
   `INBOX_CHANNEL_ERROR` and in its shape: `CONNECTIONS_OAUTH_FAILED`, key
   `connections.oauth.failed`, feature `connectors.oauth`, defaults `{ inbox: true, email:
   'instant', push: false }`, `titleKey`/`bodyKey` `connections.oauth.failed.title`/`.body`,
   `link: () => '/settings/connections'`. Its four texts (`.title`, `.title.noRecord`, `.body`,
   `.label`) in `packages/server/src/notifications/locales/en.json`: the body says the outside
   service refused to renew the connection's access and an administrator must connect it again.
2. **Notify on the turn**: `markRefreshFailed` (`packages/server/src/connectors/oauth/store.ts`,
   TOAUS03) reads the administrators before its change (`tenantAdmins(tenantId)` of
   `packages/server/src/tenant-admins.ts`) and, in the same `commitChange` and only when
   `refresh_failed_at` turns from null, calls `notify(tx, { kind: 'connections.oauth.failed',
   userIds, subject: { connectionId, code }, dedupeKey: … })` — exactly as `finishRun` of
   `packages/server/src/inbox/email/poll.ts` raises `inbox.channel.error`. So a refusal found by a
   workflow's call (TOAUS06) and one found by the schedule notify alike. The subject holds ids and
   the code only.
3. **The schedule**: new `packages/server/src/jobs/connections-oauth-refresh.ts` with
   `registerConnectionsOAuthRefreshJob()` (asks `jobByName` first), listed in
   `registerServerJobs()` (`packages/server/src/jobs/index.ts`): `defineJob({ name:
   'connections.oauth.refresh', queue: 'automation', feature: 'connectors.oauth', handler })` and
   `defineSchedule({ name: 'connections.oauth.refresh', job, everySeconds: 1800 })`. The handler
   reads the run's tenant's `integration_oauth` rows whose `expires_at` is within the next hour,
   oldest expiry first, skipping code-flow rows with `refresh_failed_at` set (they wait for a new
   sign-in) and client-credentials rows failed less than 15 minutes ago (TOAUS06's rule), plus the
   connections of a client-credentials connector whose box lacks `oauthAccessToken` (with no row,
   or a lease-only row); 20 at most; calls `refreshConnection(ctx.db,
   ctx.actor, connectionId, { within: 3600, features })` (TOAUS06), with `features` read once
   per run from `platformApi().tenant_runtime(ctx.tenantId).features`, for each, stopping when `ctx.signal`
   aborts or 15 s have passed; returns `{ again: { afterSeconds: 60 } }` when rows are left.
   Writes go through the store's `commitChange(ctx.db, …)` as `inbox.send` writes its claims;
   end the run the way `packages/server/src/inbox/send/job.ts` ends one. A failure keeps no text
   (`withholdJobMessage`). Expected audit volume, to state in the file's header comment: per
   connection and day, one lease claim and one `connection.oauth.refresh` row per token lifetime
   (about 48 rows a day for one-hour tokens), none for a connection that is not due.
4. **Isolation**: an entry `'connections.oauth.refresh'` in a new
   `packages/server/test/isolation-jobs/connections.ts` (README of that folder): the event
   `job.connections.oauth.refresh` with an empty payload, the same naming B's and C's ids;
   `prepare` gives A an OAuth connection (the world's `oauthConnectionId`, TOAUS04) whose row
   expires within the hour; nothing of B or C read or changed; allow the outcomes the run can end
   with when the fake host does not resolve in that suite.

Tests in a new `packages/server/test/connectors/oauth-job.test.ts` (with `runJobsUntilIdle` of
`@erp/jobs/testing`, as `packages/server/test/background/invitation-email.test.ts`, and the fake
vendor; times moved as the migrator, no sleep, no real timeout): a row expiring in 40 minutes is
refreshed, one in two hours is not, a failed code-flow one is skipped (no `/token` request); with the connector's own feature off,
no `/token` request; a refused refresh notifies each administrator once and a member who is not an
administrator never, and a second run adds no notification; a client-credentials connection with
no token gets one; more than 20 due rows leave `again`; the kind has its texts
(`packages/server/test/notifications/kinds.test.ts`).

Add at the end of `docs/DECISIONS.md`:
`TOAUS07: reuse existing @erp/jobs defineJob and defineSchedule and the isolation-jobs harness instead of port of the source's token refresh scheduler`,
`TOAUS07: reuse existing notifications (defineNotificationKind, notify, tenantAdmins; the inbox.channel.error pattern of packages/server/src/inbox/email/poll.ts) instead of port of the source's alerts`.

## Read

- `autobuild/SPEC.md` Q37.64; `docs/HOWTO.md` "Add a job", "Add a schedule", "How to add a notification kind"
- `packages/server/src/inbox/jobs.ts`, `packages/server/src/inbox/email/poll.ts` lines 595–660, `packages/server/src/inbox/send/job.ts` lines 1–60
- `packages/server/src/notifications/kinds.ts` lines 130–160; `packages/server/src/notifications/locales/en.json` lines 15–22
- `packages/server/test/isolation-jobs/README.md`, `packages/server/test/isolation-jobs/inbox.ts`
- `packages/server/src/connectors/oauth/{store,refresh}.ts`

## Owns

- `packages/server/src/jobs/connections-oauth-refresh.ts` (new), `packages/server/src/jobs/index.ts` (one line)
- `packages/server/src/notifications/kinds.ts`, `packages/server/src/notifications/locales/en.json` (the kind)
- `packages/server/src/connectors/oauth/store.ts` (`markRefreshFailed` notifies)
- `packages/server/test/connectors/oauth-job.test.ts`, `packages/server/test/isolation-jobs/connections.ts` (new)
- `docs/DECISIONS.md` (lines at the end)

## Do not change

- The paths under `protect`, among them `packages/server/test/isolation/jobs.test.ts` (it loads the entry by itself) and `packages/server/src/connectors/call.ts`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/connectors/oauth-job.test.ts packages/server/test/notifications/kinds.test.ts` passes with every case above
- `pnpm test packages/server/test/isolation/jobs.test.ts` passes with the case `tenant job connections.oauth.refresh: …` (the narrow K1 file; the gate runs `pnpm kpi:k1 --gate` after you)
- `node tools/checks/notify-only.mjs` exits 0
- the two DECISIONS lines exist

## Out of scope

- Revoke (TOAUS08); any screen for the notification settings.

## For the reviewer (independent: you did not see the work)

Check that the run touches only its own tenant, stays within its slice and time, skips failed
connections, notifies only administrators and only on the turn (also when the refusal came from a
workflow's call), and that no token or vendor text reaches a notification, an audit row or a job
failure. Flag as MUST any duplicate of code main already has (builder rule 15). Do not read
`autobuild/reports/TOAUS07.md` before you have formed your own findings. Then append one row to
`autobuild/FABLE_OWED.md`: `| TOAU | TOAUS07 | independent review of the schedule connections.oauth.refresh and the notification connections.oauth.failed (tenant jobs) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |`.
