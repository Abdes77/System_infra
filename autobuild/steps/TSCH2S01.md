# TSCH2S01 · Tenant 3730 schedule_calendars, 3731 schedule_holds.lead_id and calendar_error_code, 3732 inbox_ai_turns.offered_slots, 3733 the lead index

## Outcome

The track has its schema fixed before any code uses it (`autobuild/SPEC.md` Q37.51; design
`docs/design/part-37.md` M3 and 3). Four additive migrations in the track's block `3730`–`3739`,
tenant only (no platform migration), each applying on an empty and on a filled database, no
extension, no foreign key, nothing dropped or renamed:

- `packages/db/migrations/tenant/3730_schedule_calendars.sql`: `tenant.schedule_calendars`, the
  tenant's one connected calendar (decision of the spec: one calendar per tenant, its busy time
  counts for every slot):
  `tenant_id uuid not null`, `connection_id uuid not null` (the integration connection of a
  `google_calendar` or `microsoft_calendar` connector), `provider text not null`, `calendar_id
  text` (null until chosen), `time_zone text`, `busy_cache jsonb not null default '[]'`,
  `busy_from timestamptz`, `busy_until timestamptz`, `synced_at timestamptz`, `error_code text`,
  `version int not null default 1`, `created_at`, `updated_at timestamptz not null default
  now()`, `primary key (tenant_id)`. Checks: `provider in ('google_calendar',
  'microsoft_calendar')`; `calendar_id` at most 500 characters; `time_zone` at most 64;
  `error_code` matches `^[a-z0-9_]{1,64}$`; `busy_cache` is a JSON array
  (`jsonb_typeof = 'array'`) of at most 262,144 bytes (`octet_length(busy_cache::text)`); `busy_until
  > busy_from` when both are set. `busy_cache` holds spans only, `[{ "start": "<ISO UTC>", "end":
  "<ISO UTC>" }]`: never an event's title, place or people (Q37.55). Comment the table as
  `3724_schedule_calendly.sql` is commented.
- `3731_schedule_holds_lead.sql`, two columns on `tenant.schedule_holds`:
  - `lead_id uuid` (null: manual and Calendly holds have none; TSCH2S05a writes it for the AI's bookings); its index is `3733`;
  - `calendar_error_code text` with the check `^[a-z0-9_]{1,64}$` (decided in plan review round 1): the code of a calendar
    write that failed for good (TSCH2S04), so the hold leaves the job's selection instead of blocking the batch.
  The hold's existing `calendar_event_id` column (TSCHS03a) is reused for the calendar event id: no new column for it.
- `3732_inbox_ai_turns_offers.sql`: `alter table tenant.inbox_ai_turns add column offered_slots
  text[] not null default '{}'`: the slot ids `offer_times` offered in that turn (TSCH2S05b), so
  `book_meeting` can accept only a slot offered in the conversation. Check: at most 5 elements,
  no null, each matching the slot id form of `@erp/scheduling` (`slotIdOf`:
  `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$`), written like the `guard_codes` check of
  `3621_inbox_ai_turns.sql` (`array_to_string` with a pattern, `array_position(…, null) is null`,
  `cardinality`). It holds no conversation text, as that table promises.
- `3733_schedule_holds_lead_idx.sql`, first line `-- erp:no-transaction`, one statement: `create index concurrently if not
  exists schedule_holds_lead_idx on tenant.schedule_holds (tenant_id, lead_id, ends_at) where lead_id is not null and state
  <> 'cancelled'` (the lead's live bookings, read under the booking lock). A file of its own because `pnpm check:migrations`
  refuses an index on an existing table that is not made `concurrently`, and the runner allows one statement in such a
  file (model: `packages/db/migrations/platform/0502_signin_session_index.sql`).

Wire them in as `docs/HOWTO.md` "Add a tenant table" says:

- Drizzle: `scheduleCalendars` in `packages/db/src/schema/tenant.ts` beside `scheduleCalendly`,
  and the new columns on `scheduleHolds` and `inboxAiTurns` (with their checks).
- Row factory `schedule_calendars` in `packages/db/test/tenant-rows.ts` (as `schedule_calendly`).
- `"SELECT, INSERT, UPDATE, DELETE on tenant.schedule_calendars"` in
  `packages/db/test/client-role.extras.json`.
- `TENANT_TABLES` in `packages/db/src/tenant-tables.ts`: `schedule_calendars: { restore: 'keep' }`
  with a one-line comment (a link to a live connection and a cache of the outside calendar, which
  a rewind must not undo; as `schedule_calendly` and `integration_connections`).
- Test `packages/db/test/schedule-calendars.test.ts` (new, shaped as `schedule-tables.test.ts`,
  one tenant pair per file, fast): each check refuses a bad value (provider, a 501-character
  calendar id, a non-array and an oversized `busy_cache`, a bad error code on either table, an `offered_slots`
  with 6 entries, a null or a malformed id) and accepts a good one; the primary key allows one
  row per tenant and the same row in another tenant; `lead_id` is written and read back; the
  defaults of the new columns hold on rows written before the migration's columns are named; `calendar_error_code` is written and read back.

Reuse before port (builder rule 15, owner 15 December 2026): follow the TSCH and TINB3 table
shapes; the source's `integration_connections` columns for calendars are not ported (the
platform's `integration_connections` and TOAU's `integration_oauth` hold the connection and its
tokens). Add at the end of `docs/DECISIONS.md`: `TSCH2S01: reuse existing integration
connection, secret box and TOAU token tables instead of port of the source's calendar connection
columns; reuse existing schedule_holds.calendar_event_id instead of a new column.`

Timings near a limit and flakes outside this track: a line in `autobuild/FINDINGS.md` (id
`TSCH2-01-<n>`) and your report; never drop, skip or loosen a test.

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `autobuild/SPEC.md` Q37.51; `docs/HOWTO.md` "Add a migration", "Add a tenant table"
- `packages/db/migrations/tenant/3721_schedule_holds.sql`, `3724_schedule_calendly.sql`, `3621_inbox_ai_turns.sql`
- `packages/db/src/schema/tenant.ts` lines 1445–1610 (`inboxAiTurns`, `scheduleSettings`, `scheduleHolds`, `scheduleCalendly`)
- `packages/db/test/schedule-tables.test.ts` lines 1–80; `packages/db/test/tenant-rows.ts` lines 535–580; `packages/db/src/tenant-tables.ts` lines 80–152

## Owns

- `packages/db/migrations/tenant/3730_*.sql`, `3731_*.sql`, `3732_*.sql`, `3733_*.sql` (new)
- `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts` (additions)
- `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json` (additions), `packages/db/test/schedule-calendars.test.ts` (new)
- `docs/DECISIONS.md` (lines at the end); measurement output as the KPI tools write it (`autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/acceptance/suites.json`)

## Do not change

- Every frozen file; applied migrations (`3721`, `3621` and every other existing file); TSCH's and TINB3's tests (`packages/db/test/schedule-tables.test.ts`, `inbox-ai-tables.test.ts` must pass unchanged); `e2e/**`.

## Interfaces

- Provides `tenant.schedule_calendars` to TSCH2S04 and TSCH2S06, `schedule_holds.lead_id` to
  TSCH2S05a, `schedule_holds.calendar_error_code` to TSCH2S04, `inbox_ai_turns.offered_slots` to TSCH2S05b.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `pnpm db:migrate` twice and `pnpm db:migrate --target test` twice succeed; `pnpm check:migrations` passes; no `373*` file creates an extension; exactly four tenant files `3730`–`3733` and no platform `373*` file
- `pnpm test packages/db/test/schedule-calendars.test.ts packages/db/test/schedule-tables.test.ts packages/db/test/schedule-routes.test.ts packages/db/test/inbox-ai-tables.test.ts packages/db/test/tenant-tables.test.ts` passes, and `pnpm test:contract packages/db/test/contract/client-role.test.ts`
- `pnpm kpi:k1 --gate` (with `schedule_calendars` covered) and `K4_STEP=TSCH2S01 pnpm kpi:k4 --gate` are run by the gate; you need not run them (K4 now holds the
  branch's own migrations back and applies them under load; up to 30 minutes)
- your report has a line `New test time: <n> s`: the summed durations of the test files you added, from vitest's JSON
  reporter (`pnpm test <files> --reporter=json --outputFile=.tmp/TSCH2S01.json`); budget about 15 s; over it, a dated
  `autobuild/FINDINGS.md` line and bounded cases, never a dropped case
- `docs/DECISIONS.md` has the `TSCH2S01: reuse existing …` line

## Out of scope

- Code that reads or writes these columns (TSCH2S04 to TSCH2S06); the feature key (TSCH2S02).

## For the reviewer (independent: you did not see the work)

The step's base commit is older than a merge of main made before the build started. Review only the builder's own commit
(`git show <built commit>`), not `git diff <base> <built>`.

This changes tenant isolation. Check that the primary key starts with `tenant_id`, the table is
protected and has no foreign key; that the checks really keep event text out of `busy_cache` and
conversation text out of `offered_slots` (size and shape); that the index (`3733`) serves the lead
query under the lock and is made concurrently; that the restore kind `keep` is right; that the migrations are additive and do not
rewrite an applied file. A duplicate of existing code (a second connection or token table, a
second event id column) is a MUST finding. Do not read `autobuild/reports/TSCH2S01.md` before you
have formed your own findings. Write only your review report: TSCH2S08b records this review's row in
`autobuild/FABLE_OWED.md`.
