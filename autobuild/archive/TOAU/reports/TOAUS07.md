STATUS: DONE

Done when:
- `pnpm verify` exits 0: ran in full, "verify: ok in 775.6 s", exit 0 (895 test files passed, 32592 tests).
- `pnpm test packages/server/test/connectors/oauth-job.test.ts packages/server/test/notifications/kinds.test.ts`: passes (the whole `packages/server/test/connectors` folder with them: 12 files, 212 tests). Cases of oauth-job.test.ts: 40 minutes refreshed with the refresh token and 2 hours not; a failed code-flow row skipped (no /token request); own feature off gives no /token request (and one once it is on); a client-credentials connection with no token gets one; 21 due rows leave `again` with 20 refreshed (the latest expiry is the one left); a refusal notifies both administrators once, never the sales member, a second run adds none; a refusal found by `callConnector` notifies alike and once; a refused client-credentials connection is asked again after 15 minutes and does not notify again; no token or vendor text in notifications or audit rows. kinds.test.ts has the new case for the kind and its four texts.
- `pnpm test packages/server/test/isolation/jobs.test.ts`: 36 passed, including `tenant job connections.oauth.refresh: runs for A while B and C hold marked rows; ...`.
- `node tools/checks/notify-only.mjs`: "notify-only ok: 965 files".
- The two DECISIONS lines are at the end of `docs/DECISIONS.md` (plus two more, below).

What was built:
- `packages/server/src/notifications/kinds.ts`: `CONNECTIONS_OAUTH_FAILED` after `INBOX_CHANNEL_ERROR`; its four texts in `locales/en.json`.
- `packages/server/src/connectors/oauth/store.ts`: `markRefreshFailed` reads the administrators (`tenantAdmins(db.tenantId)`) before the change, only when the row's state read first shows no `refresh_failed_at`, and calls `notify` in the same `commitChange` only when the state read under the row lock turns from null. The subject is `{ connectionId, code }`.
- `packages/server/src/jobs/connections-oauth-refresh.ts` (new) and one line in `jobs/index.ts`: the job and its 1800 s schedule on queue `automation`, feature `connectors.oauth`. The header states the audit volume.
- `packages/server/test/isolation-jobs/connections.ts` (new) and `packages/server/test/connectors/oauth-job.test.ts` (new).

Deviations:
- The brief's due rule is "expires within the hour". A one-hour token is always within the hour, so the run that follows an `again` (60 s later) would refresh the tokens it had just refreshed, up to 20 per minute at the vendor. The query therefore also skips a token connected or refreshed less than 5 minutes ago (`OAUTH_REFRESH_SETTLE_SECONDS`) and a row whose refresh lease runs now. The tests age `connected_at` by 10 minutes as the migrator. Recorded in DECISIONS.
- Only active connections of connectors that are usable with the tenant's features (`oauthUsable`) and whose platform client is configured are read, so unusable rows cannot fill the 20-row slice and starve the rest. The brief does not say this; it follows from the slice limit.
- `dedupeKey` is `connections.oauth.failed:<connection id>:<lease id>`. The lease id is the refresher's, so each turn has its own key and a later turn (after a success or a new sign-in) notifies again. Recorded in DECISIONS.
- One connection's error does not stop the others in the run; the run then throws a fixed message holding only the error's class name (the brief says a failure keeps no text).
- The isolation entry allows the outcomes `done` and `failed`. In this suite the run ended `done`.

Skipped: none (no live check; the vendor is the fake vendor). No HUMAN_TODO entry.

UI_DEFERRED: none (no screen built; the notification settings screen is out of scope).

Search for existing code (rule 14): not applicable (platform-specific job and notification code); no source ported (rule 15): jobs, schedule and notifications of main reused, see the two DECISIONS lines.
