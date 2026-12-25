# TSCH2S01 · Tenant 3730 schedule_calendars, 3731 schedule_holds caller and calendar_error_code, 3732 schedule_offers, 3733 the caller index

## Outcome

The track has its schema fixed before any code uses it (`autobuild/SPEC.md` Q37.51, Q37.58; design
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
- `3731_schedule_holds_caller.sql`, three columns on `tenant.schedule_holds`:
  - `caller_kind text`, `caller_key text`: for whom the system booked, both null or both set (a check): `inbox_lead` with the
    lead's record id, or `website_visitor` with the lower-case hex SHA-256 of the visitor's token. A check allows only these two
    kinds and the key form of each (a UUID; `^[0-9a-f]{64}$`), so no name, address or raw token fits. Null for a member's own,
    a user's and a Calendly booking (`created_by` names the user). TSCH2S05a writes them; their index is `3733`;
  - `calendar_error_code text` with the check `^[a-z0-9_]{1,64}$` (decided in plan review round 1): the code of a calendar
    write that failed for good (TSCH2S04), so the hold leaves the job's selection instead of blocking the batch.
  The hold's existing `calendar_event_id` column (TSCHS03a) is reused for the calendar event id: no new column for it.
- `3732_schedule_offers.sql`: `tenant.schedule_offers`, the times offered to a caller, one row per caller and slot, so that a
  booking accepts only a time offered to that same caller, with or without an inbox conversation (TSCH2S05a2): `tenant_id uuid
  not null`, `caller_kind text not null` (`inbox_lead`, `website_visitor`, `user`), `caller_key text not null` (the inbox
  conversation's id; the hash of the visitor's token; the user's id), `slot_id text not null`, `expires_at timestamptz not
  null`, `created_at timestamptz not null default now()`, `primary key (tenant_id, caller_kind, caller_key, slot_id)`, index
  `(tenant_id, expires_at)`. Checks: the kind; the key form of the kind, as in `3731`; the slot id form of `@erp/scheduling`
  (`slotIdOf`: `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$`). No record data, no name, no address, no text. Table comment as `3730`.
- `3733_schedule_holds_caller_idx.sql`, first line `-- erp:no-transaction`, one statement: `create index concurrently if not
  exists schedule_holds_caller_idx on tenant.schedule_holds (tenant_id, caller_kind, caller_key, ends_at) where caller_key is
  not null and state <> 'cancelled'` (the caller's live bookings, read under the booking lock). A file of its own because `pnpm
  check:migrations` refuses an index on an existing table that is not made `concurrently`, and the runner allows one statement
  in such a file (model: `packages/db/migrations/platform/0502_signin_session_index.sql`).

Wire them in as `docs/HOWTO.md` "Add a tenant table" says:

- Drizzle: `scheduleCalendars` and `scheduleOffers` in `packages/db/src/schema/tenant.ts` beside `scheduleCalendly`,
  and the new columns on `scheduleHolds` (with their checks).
- Row factories `schedule_calendars` and `schedule_offers` in `packages/db/test/tenant-rows.ts` (as `schedule_calendly`).
- `"SELECT, INSERT, UPDATE, DELETE on tenant.schedule_calendars"` and the same for `tenant.schedule_offers` in
  `packages/db/test/client-role.extras.json`.
- `TENANT_TABLES` in `packages/db/src/tenant-tables.ts`: `schedule_calendars: { restore: 'keep' }`
  with a one-line comment (a link to a live connection and a cache of the outside calendar, which
  a rewind must not undo; as `schedule_calendly` and `integration_connections`), and `schedule_offers: { restore: 'keep' }`
  (short-lived; a booking checks that the slot is free anyway).
- Test `packages/db/test/schedule-calendars.test.ts` (new, shaped as `schedule-tables.test.ts`,
  one tenant pair per file, fast): each check refuses a bad value (provider, a 501-character
  calendar id, a non-array and an oversized `busy_cache`, a bad error code on either table; an unknown caller
  kind, a kind without a key, a key of another form (a raw 43-character token, an address), a malformed slot id) and accepts a good one; the primary key allows one
  row per tenant and the same row in another tenant; the caller pair is written and read back; the
  defaults of the new columns hold on rows written before the migration's columns are named; `calendar_error_code` is written and read back.

Reuse before port (builder rule 15, owner 15 December 2026): follow the TSCH and TINB3 table
shapes; the source's `integration_connections` columns for calendars are not ported (the
platform's `integration_connections` and TOAU's `integration_oauth` hold the connection and its
tokens). Add at the end of `docs/DECISIONS.md`: `TSCH2S01: reuse existing integration
connection, secret box and TOAU token tables instead of port of the source's calendar connection
columns; reuse existing schedule_holds.calendar_event_id instead of a new column.` and
`TSCH2S01: reuse existing token hash form of tenant.portal_sessions for a visitor's key instead of storing a token.`

Timings near a limit and flakes outside this track: a line in `autobuild/FINDINGS.md` (id
`TSCH2-01-<n>`) and your report; never drop, skip or loosen a test.

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `autobuild/SPEC.md` Q37.51; `docs/HOWTO.md` "Add a migration", "Add a tenant table"
- `packages/db/migrations/tenant/3721_schedule_holds.sql`, `3724_schedule_calendly.sql`
- `packages/db/src/schema/tenant.ts` lines 1445–1610 (`scheduleSettings`, `scheduleHolds`, `scheduleCalendly`)
- `packages/db/test/schedule-tables.test.ts` lines 1–80; `packages/db/test/tenant-rows.ts` lines 535–580; `packages/db/src/tenant-tables.ts` lines 80–152

## Owns

- `packages/db/migrations/tenant/3730_*.sql`, `3731_*.sql`, `3732_*.sql`, `3733_*.sql` (new)
- `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts` (additions)
- `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json` (additions), `packages/db/test/schedule-calendars.test.ts` (new)
- `docs/DECISIONS.md` (lines at the end); measurement output as the KPI tools write it (`autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/acceptance/suites.json`)

## Do not change

- Every frozen file; applied migrations (`3721` and every other existing file); every `inbox_*` table; TSCH's and TINB3's tests, with one exception: `packages/db/test/schedule-tables.test.ts` compares every `schedule_*` table and index with an exact list, so it gets the names this step adds and nothing else (the diff in the first attempt's report, `autobuild/reports/TSCH2S01.md`: `schedule_calendars`, `schedule_offers`, their keys and indexes, `schedule_holds_caller_idx`). No existing expectation is removed or loosened; write a `TSCH2S01:` line in `docs/DECISIONS.md` that says so; `e2e/**`.

## Interfaces

- Provides `tenant.schedule_calendars` to TSCH2S04 and TSCH2S06, the caller pair of
  `schedule_holds` to TSCH2S04 and TSCH2S05a, `schedule_holds.calendar_error_code` to TSCH2S04, `tenant.schedule_offers` to TSCH2S05a2.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `pnpm db:migrate` twice and `pnpm db:migrate --target test` twice succeed; `pnpm check:migrations` passes; no `373*` file creates an extension; exactly four tenant files `3730`–`3733` and no platform `373*` file
- `pnpm test packages/db/test/schedule-calendars.test.ts packages/db/test/schedule-tables.test.ts packages/db/test/schedule-routes.test.ts packages/db/test/tenant-tables.test.ts` passes, and `pnpm test:contract packages/db/test/contract/client-role.test.ts`
- `pnpm kpi:k1 --gate` (with `schedule_calendars` and `schedule_offers` covered) and `K4_STEP=TSCH2S01 pnpm kpi:k4 --gate` are run by the gate; you need not run them (K4 now holds the
  branch's own migrations back and applies them under load; up to 30 minutes)
- your report has a line `New test time: <n> s`: the summed durations of the test files you added, from vitest's JSON
  reporter (`pnpm test <files> --reporter=json --outputFile=.tmp/TSCH2S01.json`); budget about 15 s; over it, a dated
  `autobuild/FINDINGS.md` line and bounded cases, never a dropped case
- `docs/DECISIONS.md` has both `TSCH2S01: reuse existing …` lines

## Out of scope

- Code that reads or writes these columns (TSCH2S04 to TSCH2S06); the feature key (TSCH2S02).

## For the reviewer (independent: you did not see the work)

The step's base commit is older than a merge of main made before the build started. Review only the builder's own commit
(`git show <built commit>`), not `git diff <base> <built>`.

This changes tenant isolation. Check that both primary keys start with `tenant_id`, both tables are
protected and have no foreign key; that the checks really keep event text out of `busy_cache`, and raw tokens, names and
addresses out of `caller_key` in both tables; that the index (`3733`) serves the caller
query under the lock and is made concurrently; that the restore kind `keep` is right; that the migrations are additive and do not
rewrite an applied file. A duplicate of existing code (a second connection or token table, a
second event id column) is a MUST finding. Do not read `autobuild/reports/TSCH2S01.md` before you
have formed your own findings. Write only your review report.

## Second attempt (22 December 2026)

The first attempt built everything and stopped only at `packages/db/test/schedule-tables.test.ts`, which this brief wrongly
protected. Its work is in the tree: keep it. Apply the exact-list additions above, check the diff of that file against
`git show HEAD:packages/db/test/schedule-tables.test.ts` (only added names), run one full `pnpm verify` to its end, and bring
the report up to date with the line `Verify: exit 0 in <s> s`. The reviewer reads that diff line by line, and the two added
`busy_cache` checks.
