# TAS9S01 · Table 4630 and feature key

## Outcome

A user will hand the assistant a file; the server keeps for one day what it read from it. This step makes the table and the
key, nothing that uses them.

`packages/db/migrations/tenant/4630_assistant_files.sql`, additive, no foreign key, ending with
`select tenant_fn.protect('tenant.assistant_files');`. Table `tenant.assistant_files`, primary key `(tenant_id, file_id)`:

| Column | Type and rule |
| --- | --- |
| `tenant_id`, `file_id`, `user_id` | `uuid not null`; `file_id` is the id of a `tenant.file_objects` row, `user_id` its uploader |
| `kind` | `text not null`, check in `picture`, `text`, `table`, `document`, `other` |
| `state` | `text not null default 'waiting'`, check in `waiting`, `ready`, `unreadable` |
| `code` | `text`, at most 64 characters; check: set exactly when `state = 'unreadable'` |
| `sha256` | `text`, null or 64 lower-case hex |
| `pages` | `int`, null or at least 0 |
| `lines` | `jsonb`, null or an array, `octet_length(lines::text) <= 2000000`; one entry `[page, text]` per line, line number = index + 1 |
| `notices` | `jsonb not null default '[]'`, an array of codes, at most 2,000 bytes |
| `created_at`, `expires_at` | `timestamptz not null`; `created_at` defaults to `now()` |

Index `(tenant_id, expires_at)` and index `(tenant_id, user_id, expires_at)` (the count of a user's files).
`notices` is not in the design's table; `assistantFiles.get` must answer it, so it is a column (decided in the plan). The compact
`lines` form is also decided in the plan: 200,000 characters in many short lines would be megabytes as objects.

In the same change:
- the Drizzle definition `assistantFiles` in `packages/db/src/schema/tenant.ts`, like `scheduleHolds`;
- a row factory in `packages/db/test/tenant-rows.ts`;
- `"SELECT, INSERT, UPDATE, DELETE on tenant.assistant_files"` in `packages/db/test/client-role.extras.json`;
- one line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`): `assistant_files: { restore: 'keep' }`, with a comment:
  read results of one day, may hold personal data, so never rewound; a row whose file is gone is reached by nobody and swept;
- the feature key `assistant.files` in `packages/config/src/features.ts`: files given to the assistant, works only with
  `files.attachments`, off unless granted; in no plan;
- **Exact lists that name every table or key.** They are manifests; adding the new entry keeps them as strict as before:
  - `packages/db/test/tenant-tables.test.ts`: `keep` 38 becomes 39, and 36 becomes 37 without the feed tables, in the numbers and both titles, with a comment line;
  - `packages/api-contract/test/contract.test.ts`: `assistant.files` at the end of the `FEATURES` list and of that case's title;
  - `packages/server/src/testing.ts` (`TENANT_FEATURES`) and `packages/server/test/billing/support.ts`: `key !== 'assistant.files'` (there `k`), so no test plan has it.
  Recount in the code first. When `main` is merged and TAS8 or TAS10 changed the same lines, recount again, do not take one side.
- `packages/db/test/assistant-files-table.test.ts`, after `schedule-tables.test.ts`: as `erp_client` in a tenant context the
  factory row goes in; one case per check with a bad value; the same `file_id` in two tenants is two rows; no foreign key.

## Read

- `docs/HOWTO.md`: "Add a feature key", "Add a migration", "Add a tenant table"
- `packages/db/migrations/tenant/3721_schedule_holds.sql`
- `packages/db/src/schema/tenant.ts` lines 1 to 40 and 1545 to 1590; `packages/db/src/tenant-tables.ts`
- `packages/db/test/tenant-tables.test.ts` lines 70 to 125; `packages/api-contract/test/contract.test.ts` from `describe('feature keys'`; `TENANT_FEATURES` in `packages/server/src/testing.ts` and its twin in `packages/server/test/billing/support.ts`
- `packages/db/test/tenant-rows.ts` lines 1 to 30 and 555 to 590; `packages/db/test/schedule-tables.test.ts`

## Owns

- the new migration and test file; added lines only in `schema/tenant.ts`, `tenant-tables.ts`, `tenant-rows.ts`,
  `client-role.extras.json`, `packages/config/src/features.ts` (TAS8 and TAS10 add lines there too: keep yours in one block); the four files of
  "Exact lists", only the edits named there; `docs/KPI_LOG.md` and `autobuild/kpi.json` as the measurements write them

## Do not change

- Any applied migration; numbers outside 4630 to 4639 belong to others.
- Other sessions build TAS8 (`packages/server/src/assistant/*.ts`, `assistant/rules/**`, `test/assistant/**`, `middleware/**`, migrations 4600 to 4609) and TAS10 (`assistant/screens.ts`, `packages/runtime/src/render/**`, `packages/api-contract/src/schemas/screen.ts`): never create or change those.
- Frozen files (`packages/*/test/contract/**`, `docs/contracts/**`): none changes in this track. `docs/design/**`, `autobuild/**` except your report.

## Interfaces

- Provides `tenant.assistant_files` and the key `assistant.files` to TAS9S04 and TAS9S05.

## Commands

Start the database first: `pg_ctlcluster 16 main start`. While you work run only this step's own tests. Then
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate runs them again). Last, when
every file is final, one full verify to its end, in the background, nothing edited and nothing else running meanwhile
(20 to 25 minutes on this container):

```sh
mkdir -p .tmp/tas9; cat > .tmp/tas9/verify.sh <<'SH'
L=.tmp/tas9/verify-$1; rm -f $L.log; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tas9/verify.sh TAS9S01 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas9/verify-TAS9S01.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas9/verify-TAS9S01.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; over 1,000 s is no failure of this step. After any later edit of code, and in a
new attempt that changed code, run it again: the gate refuses a log older than a changed file. A red test: its cause in an earlier step of this track is
repaired here (unless the file is protected) and named under `Deviations:`; one that has nothing to do with the track and is red twice is `STATUS: BLOCKED` with its
name. Never raise a limit, skip or loosen a test.
Report lines the gate looks for stand alone, from the first character, no bullet, no bold: `Verify: exit 0 in <n> s`.

## Done when

- `pnpm db:migrate` and `pnpm db:migrate --target test` each run twice without error; `pnpm check:migrations` passes
- `pnpm test packages/db/test/assistant-files-table.test.ts packages/db/test/tenant-tables.test.ts packages/api-contract/test/contract.test.ts` passes
- `pnpm test:contract packages/db/test/contract/client-role.test.ts packages/db/test/contract/sql-isolation.test.ts packages/db/test/contract/rls-catalog.test.ts` passes, no frozen file changed
- `pnpm kpi:k1 --gate` passes (in the background); the gate itself runs K4, you need not
- the commands above pass and the report has its `Verify: exit 0` line

## For the reviewer

Independent review of a change to tenant isolation; you did not see the work. Check: `tenant_id` first in the key and both
indexes, `protect` is there, no grant or function beyond the default, checks as in the table, restore kind `keep` fits what
`docs/HOWTO.md` says about personal data, the key is in no plan.
If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass. Do not run
the full `pnpm verify`: this replaces "keep pnpm verify passing" of your prompt (TAS9S08 runs it on the final code).
Flag as MUST a second implementation of something the repository already has (builder rule 15).

## Out of scope

- Code that reads or writes the table (TAS9S04), the clean-up job (TAS9S04).
