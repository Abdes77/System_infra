# TAS5S01 · Two tables and the feature key for sharing a screen

## Outcome

A member will share a screen (a title and a tree of existing blocks, stored as data) with other people: as a link that shows
each viewer what that viewer may see, or as a PDF copy by e-mail. This step gives the place where a share is kept, a small
table that lets the audit log say "opened" once a day and person, and the feature key `assistant.share`, off for everybody.
No procedure and no job yet.

## Read

- `packages/db/migrations/tenant/1000_print_outputs.sql` (whole) and `packages/db/migrations/tenant/0911_email.sql` lines 45 to 82: the style of a tenant table with checks
- `docs/HOWTO.md`: "Add a migration" (line 174), "Add a tenant table" (search the heading), "Add a feature key" (line 75)
- `packages/db/src/schema/tenant.ts` lines 1940 to 1983 (`printOutputs`), `packages/db/src/tenant-tables.ts` lines 100 to 165 (the kind `keep`)
- `packages/db/test/tenant-rows.ts` lines 630 to 675, `packages/db/test/client-role.extras.json` (last lines), `packages/db/test/print-outputs-table.test.ts` (the test to copy)
- the lists a new key is written into: `packages/config/src/features.ts` lines 300 to 312; `packages/api-contract/test/contract.test.ts` lines 212 to 284 (the ordered list and the title of that test); `packages/server/src/testing.ts` lines 85 to 137; `packages/server/test/billing/support.ts` lines 33 to 92

## Owns

- `packages/db/migrations/tenant/4640_shared_screens.sql` (new; 4640 to 4649 are this track's numbers), `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json`, `packages/db/test/shared-screens-table.test.ts` (new)
- `packages/config/src/features.ts` and the three other lists above
- `docs/DECISIONS.md`: the heading `## Final build, track TAS5` as the last heading of the file, and your lines

## Do not change

- Any earlier migration, `packages/db/test/contract/**`, `docs/contracts/**` (so: no `revoke` on these tables; the default grants of `0001` stay, as tenancy.md 1.4 says for data tables), plans and templates (nobody gets the feature).

## Interfaces

One file, additive, two tables, each protected with `tenant_fn.protect`:

```sql
create table tenant.shared_screens (
  tenant_id uuid not null, id uuid not null, owner_id uuid not null,
  kind text not null,                       -- 'link' | 'copy'
  title text,                               -- typed in the share form; null: the catalog text
  note text,                                -- needed by the send job; emptied when sending ended
  screen jsonb not null,                    -- references and filters; the sender's own texts
  permissions_version int,                  -- a copy only: what the sender had when asking
  lang text not null, time_zone text not null default 'UTC',
  state text not null, code text,           -- 'ready' | 'queued' | 'done' | 'rights_changed' | 'failed'
  recipients jsonb not null default '[]',   -- see TAS5S04; emptied 30 days after sending
  command_id uuid not null,
  created_at timestamptz not null default now(), sent_at timestamptz,
  expires_at timestamptz not null, revoked_at timestamptz,
  primary key (tenant_id, id) );
create table tenant.shared_screen_opens (
  tenant_id uuid not null, share_id uuid not null, user_id uuid not null, opened_on date not null,
  opened_at timestamptz not null default now(),
  primary key (tenant_id, share_id, user_id, opened_on) );
```

- Checks, each named `shared_screens_<column>_<what>`: `kind`; `state`; title at most 120 and note at most 500 characters; `octet_length(screen::text) <= 65536`; `octet_length(recipients::text) <= 8192`, and it is a JSON array; `lang` at most 35, `time_zone` at most 64, `code` at most 60; `permissions_version is not null` when `kind = 'copy'`.
- Indexes: unique `(tenant_id, command_id)`; `(tenant_id, owner_id, created_at desc, id)`; `(tenant_id, expires_at)`; `(tenant_id, created_at) where state = 'queued'` (the job that finds stuck ones); `(tenant_id, created_at) where recipients <> '[]'::jsonb` (the job that empties addresses).
- The design names one table without `note`, `state`, `code`, `sent_at`. They are needed: the job's payload carries only an id, so the note must be in the row; the state `rights_changed` needs a column; the app may not read the audit log (it holds `INSERT` only), so "once a day" needs a row of its own. Write this departure as a DECISIONS line.
- Restore kind of both: `keep`, with a comment line: a share that was taken back, or a mail that was sent, must not come back with a restore. Row factories: a `link`, state `ready`, a screen `{ format: 1, title: '', root: { id, type: 'text', v: 1, settings: { text: {} } } }`.
- Drizzle names `sharedScreens`, `sharedScreenOpens`.
- Feature: `{ key: 'assistant.share', description: 'Sharing a screen of blocks as a link that shows what the viewer may see, or as a PDF copy by e-mail; works only with assistant.screens; off unless granted' }`, after `ai.builder`. **Other tracks add keys of the group `assistant.` to the same lists at the same time** (`assistant.core`, `.autosave`, `.voice`, `.files`, `.screens`, `.share`: that is their order everywhere). None is on this branch. Exclude the exact key in `testing.ts` and `billing/support.ts` (`key !== 'assistant.share'`), never the prefix, and name it in the comment above; else every test plan has it and "off" cannot be tested.

## Done when

- `pg_ctlcluster 16 main start; pnpm db:migrate` run twice exits 0 both times, the second applying nothing.
- `pnpm test packages/db/test/shared-screens-table.test.ts` passes: `describe('tenant.shared_screens')`, at least 12 tests (the factory's row with its defaults; a full row at every limit; one refusal for each check, sizes counted in bytes with a multi-byte character; a second row with the same `command_id`; the indexes exist; another tenant's row is neither seen nor written), `describe('tenant.shared_screen_opens')`, at least 4.
- `pnpm test packages/db/test/tenant-tables.test.ts packages/db/test/contract packages/api-contract/test packages/server/test/billing` passes.
- `pnpm kpi:k1 --gate` passes with two more tenant tables covered; `pnpm kpi:k4 --gate` passes (0 failed requests).
- `pnpm verify` exits 0 (last section).

## Out of scope

- Reading or writing a share (TAS5S04), procedures (S05), jobs (S07, S08).

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold (tests, existing code first, licences, no screen and no browser test). The table, the protection and the checks are specific to this product, so no package search is needed. The report has the lines `Rule 14:`, `Reuse:` and, when a person would see something, `UI deferred:`.
- No change of a frozen file (`packages/*/test/contract/**`, `docs/contracts/**`), no new dependency.
- **Track TAS10 (the shape of a screen, checking and cutting it) is not on this branch**: `packages/server/src/assistant/`, `packages/api-contract/src/schemas/screen.ts` and the feature `assistant.screens` do not exist here; do not import, imitate or create them. A screen is a JSON value `{ format: 1, title, root }` whose `root` is a `BlockNode` of `@erp/config`.
- TAS8 (`packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `middleware/gate.ts`) and TAS9 (all named `assistant-files`) are built at the same time: touch none of it. New files lie in `packages/server/{src,test}/share/` or carry `share` in their name.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Each choice this brief leaves to you: one line `- TAS5S01: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); then the K commands; last one full `pnpm verify`. It takes about 30 minutes: in the background, output in a file, and do not stop it before 60. The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
