# TOAUS07 review

Independent review: I formed these findings before I read the builder's report.

## Problems found

1. **The `again` loop had no bound when a whole slice failed with a temporary error (medium, fixed).**
   `refreshOAuthConnections` returned `again` after 60 s whenever more than 20 rows were due. A
   temporary failure (vendor down, 429 or 5xx, timeout, connection refused) gives back the lease
   and leaves the row due and at the head of the "oldest expiry first" order. So with 21 or more
   due connections and the vendor down, the run asked the vendor again for the same 20
   connections every minute, with no end. The builder's own decision about the 5-minute settle
   time was meant to prevent exactly that kind of hammering.
   Fix in `packages/server/src/jobs/connections-oauth-refresh.ts`: the run returns `again` only
   when rows are left and it moved at least one connection out of the due list. That means a
   token was stored (`ok`) or a refusal was marked (`oauth_refresh_failed`), computed by
   `leftDue`. Otherwise it ends `done` and the next 30-minute schedule tick tries again. I updated
   the header comment.
   New test: `gives no \`again\` when every refresh of a full slice failed for a passing reason`
   in `packages/server/test/connectors/oauth-job.test.ts` (21 due rows, vendor answers 503,
   outcome `done`, 20 `/token` requests, no notification). It fails without the fix: the old code
   answered `again`. I added a DECISIONS line at the end of `docs/DECISIONS.md`.

2. **Possible starvation (minor, not fixed, noted).** Code-flow rows that keep failing with a
   temporary error stay at the head of the order. When 20 or more of them exist, rows after them
   are not reached by the schedule. `callConnector` still refreshes those rows when they are used.
   A fix needs stored per-row attempt state, which is outside this step.

## Checked, no change needed

- **Tenant boundary.** The job reads and writes only through `ctx.db`. Its one query joins two
  tenant tables (`integration_connections`, `integration_oauth`) on `tenant_id` and the connection
  id. Features come from `platformApi().tenant_runtime(ctx.tenantId)` and are read once per run.
  The isolation entry `packages/server/test/isolation-jobs/connections.ts` passes:
  `tenant job connections.oauth.refresh` (1 passed).
- **Slice and time.** The run handles at most 20 connections; it reads 21 so it can tell whether
  rows are left. It checks `ctx.signal.aborted` and the 15 s budget before each refresh.
- **Skips.** These rows are skipped:
  - code-flow rows with `refresh_failed_at` set;
  - client-credentials rows refused less than 15 minutes ago;
  - rows whose lease is held now;
  - tokens stored less than 5 minutes ago (the builder's documented deviation).

  Client-credentials connections with no token, or with only a lease row, are included. Only
  active connections of usable, configured connectors are read.
- **Notifications go only to administrators, and only when the failure first appears.** The
  administrators are read before `markRefreshFailed` starts its change, using the state read
  first. The decision is made from the row as read under its lock. A failure whose admin list was
  read as empty but which turns inside the change cannot happen: `refresh_failed_at` is cleared
  only by `storeTokens`, which also clears the lease, and that makes `lockLeased` fail. Because the
  notification comes from the store, a refusal found by a workflow's call notifies too (tested).
  The sales member is never notified, and a second run adds nothing (tested).
- **No secrets or vendor text.** The subject holds `connectionId` and `code` only. The code
  passes through `vendorErrorCode` and the `CODE` pattern. The vendor's description text and the
  tokens are not in notifications or audit rows (`expectNoLeak`). A job failure keeps only the
  error class name, and the queue copy is cleared by the global `withholdJobMessage` scrub.
- **Kind.** Its shape, defaults, feature and link are as the brief says, and its four texts exist
  (`kinds.test.ts`).
- **Duplicates (rule 15).** No duplicate: the job reuses `refreshConnection`, `@erp/jobs` and the
  notifications of main.
- **Licences.** No file was copied from elsewhere, so `THIRD_PARTY.md` needs nothing. No frozen
  contract file was changed.
- **DECISIONS.** The two required DECISIONS lines are there. I appended the FABLE_OWED row the
  brief asks for to `autobuild/FABLE_OWED.md`.

## Commands run after the fix

- `pnpm test packages/server/test/connectors/oauth-job.test.ts packages/server/test/notifications/kinds.test.ts`: 2 files, 18 tests passed.
- `pnpm test packages/server/test/isolation/jobs.test.ts -t connections.oauth.refresh`: 1 passed.
- `node tools/checks/notify-only.mjs`: "notify-only ok", exit 0.
- `pnpm verify`: "verify: ok in 766.4 s", exit 0 (895 test files passed).
