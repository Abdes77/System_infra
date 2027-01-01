# TSCH2S06 · Procedures schedule.calendars.list, connect, choose, disconnect

> **Reviewer, before your first command:** the step's commit holds the builder's report. Read the diff with `-- . ':!autobuild'` and open
> nothing in `autobuild/reports/` until your own findings are written down.

## Outcome

An administrator of a tenant with `schedule.calendars` on can link the tenant's Google or Microsoft calendar connection,
sign it in, pick the calendar whose busy time counts and unlink it, through four API procedures that never return a token,
and the busy time is read at once after a link or a choice (`autobuild/SPEC.md` Q37.54, Q37.55). The screens wait
(`autobuild/UI_DEFERRED.md`, TSCH2S10).

**Reuse first** (builder rule 15), with these paths: the Calendly procedures as the pattern (`schedule.calendly.connect`
takes `{ connectionId }`: `packages/api-contract/src/contract/schedule.ts`, `packages/server/src/procedures/schedule.ts`,
`schedule/calendly.ts`); TOAU's `startOAuthFlow` (`connectors/oauth/start.ts`) and `readOAuthStatus`
(`connectors/oauth/store.ts`); the grant check of `connections.oauth.start` (`packages/server/src/procedures/connections.ts`);
`readConnection` (`connectors/store.ts`); `listCalendars` of the provider layer (TSCH2S02/S03); `commitChange`. The connection
is made with the existing `connections.create` and removed with `connections.remove` (TOAU revokes there). Do not port the
source's `server/connections.ts` service. Add at the end of `docs/DECISIONS.md`: `TSCH2S06: reuse existing
connections.create, connections.remove, startOAuthFlow and readOAuthStatus instead of port of the source's scheduling
connection service (server/connections.ts)`.

The procedures (feature `schedule.calendars`, scope tenant, grant `customize`; `docs/HOWTO.md` "Set `effect` on a new
procedure"); server code in `packages/server/src/schedule/calendars/link.ts`:

- `schedule.calendars.list` (effect `read`) → `{ connected, provider, connectionId, calendarId, timeZone, syncedAt,
  errorCode, signedIn, calendars }`: from `tenant.schedule_calendars` (`connected: false` and nulls without a row);
  `signedIn` from `readOAuthStatus`; `calendars` (`[{ id, name, primary, canWrite }]`) from `listCalendars` when signed in,
  else null, and null with `errorCode` `schedule_calendar_call_failed` when that call fails (codes only). In the read-only
  billing stage it answers `calendars: null` without failing (whether the vendor call is refused or not made).
- `schedule.calendars.connect({ connectionId })` (effect `change`) → `{ url }`. **Decided (plan review round 1): the
  procedure keeps the grant `customize`, and its handler also requires the grant `config.edit.workflows` and the feature
  `connectors.oauth` before `startOAuthFlow`, exactly as `connections.oauth.start` does; a member with `customize` alone gets
  `FORBIDDEN` and nothing is written.** The connection must be the tenant's (`NOT_FOUND` otherwise, also for a malformed id)
  and of `google_calendar` or `microsoft_calendar` (`VALIDATION` `schedule_calendar_connector` at `connectionId`); then
  `startOAuthFlow` for the calling user with the request's host and the tenant's features (its refusals keep their codes);
  then one `commitChange` upserts the row (that connection, its provider, `calendar_id` and cache cleared, `version` bumped;
  one calendar per tenant: another connection replaces the link) and emits `schedule.calendars.changed`. The URL is the
  vendor's sign-in page only.
- `schedule.calendars.choose({ calendarId })` (effect `change`) → the `list` shape without `calendars`: a row must exist
  (`VALIDATION` `schedule_calendar_not_connected`); the id must be one `listCalendars` answers now with `canWrite`
  (`VALIDATION` `schedule_calendar_unknown` at `calendarId`); the row gets the id and its zone, the cache, `busy_from`,
  `busy_until`, `synced_at` and `error_code` cleared, and the change emits `schedule.calendars.changed`, on which the job of
  TSCH2S04 fills the cache at once.
- `schedule.calendars.disconnect()` (effect `change`) → the `list` shape with `connected: false`: deletes the row; the
  connection stays; events already in the calendar stay there (a line for `docs/RUNBOOK.md` in your report).

Each write has an audit action (`schedule.calendars.connect`, `.choose`, `.disconnect`) with ids and codes only. No answer,
audit row, event or error holds a token, a verifier, a state or a secret box. Wire them in as TSCHS09 did: the contract (a
`calendars` group in `contract/schedule.ts`), the handlers in `procedures/schedule.ts`, the isolation inputs in
`packages/server/test/isolation-inputs/schedule.ts` (each swap really names another tenant's connection or row),
`schedule.calendars.list` added to the list of read procedures in `packages/server/test/billing-stage/matrix.test.ts` (the
`reads` list, lines ~127–147), and one row in the procedure table of `docs/ARCHITECTURE.md` section 10
(`packages/api-contract/test/contract.test.ts` reads it) in the style of the `schedule.calendly` row: `schedule.calendars`
(feature `schedule.calendars`, grant `customize`) | `list`, `connect`, `choose`, `disconnect` (track TSCH2, …).

Tests `packages/server/test/procedures/schedule-calendars.test.ts` (as `procedures/schedule.test.ts`, the fake of
TSCH2S02/S03, tokens put in with TOAU's `storeTokens`): connect → the vendor URL (the fake's authorize URL with PKCE) →
tokens stored → `list` shows the calendars → `choose` → `runJobsUntilIdle` → the cache is filled and a slot on a busy span
of the fake is not offered by `schedule.slots` → `disconnect`; feature off → `NOT_FOUND`; a member without `customize` →
`FORBIDDEN`; **a member with `customize` but not `config.edit.workflows`, and a tenant without `connectors.oauth`, get
`FORBIDDEN` (or the `oauth_off` code) on `connect` and nothing is written**; another tenant's connection id → `NOT_FOUND`;
a Calendly connection → `schedule_calendar_connector`; a read-only calendar → `schedule_calendar_unknown`; `choose` before
`connect` → `schedule_calendar_not_connected`; the vendor failing → `calendars: null` with the code; without the `OAUTH_*` variables `connect` answers
`oauth_not_configured` and writes nothing; the read-only stage;
no answer holds a token (`connectors/needles.ts`).

No screen, no browser test. Flakes and timings near a limit: a line in `autobuild/FINDINGS.md` (id `TSCH2-06-<n>`) and your report.

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `autobuild/SPEC.md` Q37.54; `docs/HOWTO.md` "Set `effect` on a new procedure"
- `packages/api-contract/src/contract/schedule.ts`; `packages/server/src/procedures/schedule.ts`; `procedures/connections.ts` lines 183–216 (`oauth.start`, `oauth.status`)
- `packages/server/src/connectors/oauth/start.ts`; `connectors/oauth/store.ts` lines 60–160; `connectors/store.ts` lines 25–130
- `packages/server/test/isolation-inputs/schedule.ts`, `types.ts`; `packages/server/test/procedures/schedule.test.ts` lines 1–80; `packages/server/test/billing-stage/matrix.test.ts` lines 120–150
- `packages/api-contract/test/contract.test.ts` lines 1–120; `docs/ARCHITECTURE.md` lines 2286–2296 (`grep -n '^| .schedule.calendly' docs/ARCHITECTURE.md`)

## Owns

- `packages/api-contract/src/contract/schedule.ts`, `packages/server/src/procedures/schedule.ts` (additions); `packages/server/src/schedule/calendars/link.ts` (new)
- `packages/server/test/isolation-inputs/schedule.ts`, `isolation-inputs/types.ts`, `packages/server/test/isolation/world.ts`, `packages/server/test/billing-stage/matrix.test.ts` (additions)
- `packages/server/test/procedures/schedule-calendars.test.ts` (new); `docs/ARCHITECTURE.md` section 10 (one row); `docs/DECISIONS.md` (lines at the end); measurement output of `pnpm kpi:k1`

## Do not change

- Every frozen file; TOAU's code and tests; the tests of TSCH and of TSCH2S01–TSCH2S05c; `packages/server/test/procedures/schedule.test.ts`, `isolation/{jobs,procedures}.test.ts`, `billing-stage/{read-only-display,unclassified}.test.ts`; migrations; `e2e/**`.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `pnpm test packages/server/test/procedures/schedule-calendars.test.ts packages/server/test/procedures/schedule.test.ts packages/api-contract/test/contract.test.ts packages/server/test/billing-stage/matrix.test.ts` passes; `node tools/checks/feature-keys.mjs` passes
- `pnpm kpi:k1 --gate` passes with the four `schedule.calendars.*` procedures covered (run it in the background)
- `docs/DECISIONS.md` has the `TSCH2S06: reuse existing …` line
- your report has `New test time: <n> s` (vitest JSON reporter, files you added; budget about 15 s; over it a FINDINGS line and bounded cases, never a dropped one)

## Out of scope

- The attack cases (TSCH2S07a); screens; removing the connection.

## For the reviewer (independent: you did not see the work)

This decides who may sign a calendar in and read its calendars. Check each procedure's feature, grant and `effect`; that
`connect` requires `config.edit.workflows` and `connectors.oauth` as decided (check it; it is not yours to decide) and starts
TOAU's flow unchanged; that another tenant's ids give `NOT_FOUND` with nothing written; that no answer, audit row or error
holds a token, verifier or state; that each isolation input really swaps the tenant; that `choose` makes the cache fill at
once. A duplicate of existing code (a second OAuth start, connection store or token reader) is a MUST finding: replace it
with the existing code. Do not read `autobuild/reports/TSCH2S06.md` before you have formed your own findings. Write only your review report.

## Changing the calendar (decided by the orchestrator after TSCH2S04)

A hold stores its event's id but not the calendar it went to. So `choose`, in the same `commitChange` as the row and after taking the
booking lock (the settings row, as `writeHold` in `schedule/holds.ts`), sets `calendar_event_id` and `calendar_error_code` to null on
this tenant's holds of source `manual` or `ai` that are `confirmed` and end after now. The job then writes them into the chosen
calendar. Choosing the same calendar again is harmless: `create_event` with the same booking id answers the event it made the first
time. Events already in the old calendar stay there, as after `disconnect`; a cancel whose delete was still waiting may leave its
event there. Both go into the RUNBOOK lines of your report and a `TSCH2S06:` line in `docs/DECISIONS.md`.
Tests, both vendors: choose calendar 2 after a booking in calendar 1 → exactly one event in calendar 2, its id on the hold; choose
the same calendar again → still one event; a hold with an error code gets its event after `choose`; a past, a cancelled and a Calendly
hold are untouched; another tenant's holds are untouched. The reviewer checks the lock order.

## Signing in again (decided by the orchestrator after the build; the reviewer applies it, with its tests)

`connect` with the connection that is **already linked** is a renewed sign-in. It must not clear anything: the row keeps `calendar_id`,
its zone, the busy cache and `version`; the holds are untouched; no `schedule.calendars.changed` is emitted at that moment. Otherwise an
administrator who opens the vendor's page and leaves it has silently switched the calendar off, and times that are busy there get
booked. This replaces "`calendar_id` and cache cleared" above for that case only; another connection still replaces the link.
- If another vendor account signs in under the same connection, the kept calendar id is refused by the vendor: `error_code` is stored and
  the old cache stays (it blocks more, never less) until someone chooses a calendar. `list` shows the code.
- Tests, both vendors: connect again, tokens not stored → the busy slot is still not offered; tokens stored → the next run syncs the same
  calendar; another account → the code and the old cache; another connection → replaced as before.
- A `TSCH2S06:` line in `docs/DECISIONS.md`. Correct the RUNBOOK line in the builder's report by one in your review report.
