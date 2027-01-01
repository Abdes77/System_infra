# TAS1S01b · Repair of the tables: what is kept out of the archive, locks, limits

Covers Q46.20. Build: opus, high. Needs: TAS1S01.

## Outcome

What a second review of TAS1S01 found is repaired **before anything writes to the tables**. The migrations 4610 to 4612 are in no `main` and on no hosted database, so the files themselves are changed; nothing is corrected on top of them.

**1. A turn is `transient`.** `tenant-tables.ts`: `assistant_turns: { restore: 'transient' }`, with the comment: kept for one day, holds what a user typed; never in an archive, never rewound. Checked in the code: a restore stages and swaps only `restore`, `guard` and `counter` tables, so a `transient` row stays as it is live, exactly as with `keep`; the only differences are that `exportTableNames` leaves it out and that `keepStep` does not count it as `erp_admin`. Nothing is lost: the conversation keeps the question and the answer. So in `4610` **`erp_admin` gets nothing at all** (`revoke all`, S26), and the comment there says why.

**2. `validate` has a file of its own**, `4613_ai_proposals_validate.sql`: the six `validate constraint` leave `4611`, whose checks stay `not valid`. In one transaction with the changes above them they read every row under `ACCESS EXCLUSIVE`; alone they need `SHARE UPDATE EXCLUSIVE`, which lets reads and writes go on. Correct the comments of `4611`.

**3. Limits, as named constraints.** Each was compared with what the later steps write; where a number surprises you, keep it and say so in the report.

| Column | Constraint | What is written there |
| --- | --- | --- |
| `typed` | an array of at most 200, `octet_length(typed::text) <= 16384` | 200 ranges of the largest whole numbers are 10,400 bytes |
| `place` | `<= 1024` | three uuids |
| `parts` | `<= 262144`, and no element of kind `text`: `not jsonb_path_exists(parts, '$[*] ? (@.kind == "text")')` | components of at most 12 steps of 2,000 tokens; the text of an answer goes straight into the message (TAS1S03c) |
| `permit` | `<= 32768` | an answer of 600 tokens, with the names it was read from (TAS1S07) |
| `access_digest` | `~ '^[0-9a-f]{64}$'` | `digestOf`, a sha-256 |
| `grounds` | every value is an array: `not jsonb_path_exists(grounds, 'strict $.* ? (@.type() != "array")')` (`strict`: the lax form looks into the arrays); the count of 200 keeps its lax path | `{ type: [ids] }` |
| `yes_statement_hash`, `yes_proposal_id` | both or neither | TAS1S06c writes both in one statement |
| `expires_at` | `expires_at - created_at <= interval '2 days'` (the difference is immutable, the sum is not; the second day is room for two clocks) | one day |
| `ai_proposals.procedure` | `char_length <= 200` | a path of the API |
| `ai_proposals.input` | `octet_length(input::text) <= 262144`, the limit of `calls`: what fits there fits here | an action's input |
| `ai_proposals.turn_key` | `~ '^[0-9a-f]{64}$'`, and only with a `turn_id` | `turnKeyOf`, a sha-256 |
| `ai_proposals.depends_on` | `cardinality <= 20` | at most 19 others of 20 |
| `ai_proposals`, kind `action` | `type_id`, `record_id`, `expected_version`, `values`, `workflow_id`, `workflow_record_id` are null | procedure and input, nothing else (TAS1S05) |

The new checks of `ai_proposals` are `not valid` in `4611` and validated in `4613`.

**4. No new index.** Every query of the later briefs has one: the user's live leases, turns left alone and "another turn of this conversation is working" name `user_id` (`assistant_turns_user_idx`); the clean-up uses `(tenant_id, expires_at)`; a turn's proposals use `ai_proposals_turn_key`, which begins with `(tenant_id, turn_id)`. Say so in the comment of `4610`: a query without `user_id` or `id` reads all turns of the tenant.

**5. The local databases that ran the old files.** The migrator stops with `MigrationChangedError` for a file whose checksum changed. For each **local** database whose `meta.schema_migrations` holds `4610`, `4611` or `4612` (TAS1S01 names `erp_dev`, `erp_test`, `erp_multi_a`, `erp_multi_b`, `erp_moved_tenant`; look for others with `psql -l`), first see that `tenant.assistant_turns` is empty and no row of `tenant.ai_proposals` uses a new column or lacks a conversation (else `STATUS: BLOCKED` with the count), then in one transaction: drop that table, take the added columns, checks and index off `ai_proposals`, put its two old checks and two `not null` back as in `1330`, delete those three rows of the ledger. Then `pnpm db:migrate`. Only on `localhost`, never a hosted address; never drop a database. Scratch templates are made anew by their own key. Put the statements into the report and one line into DECISIONS, for another machine that ran them.

## Read

- The three migrations, `1330_ai_proposals.sql`; `autobuild/archive/TAS1/reports/TAS1S01.md`; `packages/db/src/{tenant-tables,migrate}.ts`; `docs/HOWTO.md`, "Add a tenant table"; `packages/server-admin/src/lifecycle/export.ts` lines 85 to 125; `packages/server-admin/src/restore/{stage,count}.ts` (`STAGED`, `keepStep`); `packages/db/test/dated/scratch.ts`

## Owns

- `4610`, `4611`, new `4613` in `packages/db/migrations/tenant/`; `packages/db/src/{tenant-tables.ts,schema/tenant.ts}`; `packages/db/test/{assistant-turns-table,tenant-tables}.test.ts`, `packages/db/test/tenant/base-tables.test.ts`, `packages/db/test/tenant-rows.ts` (its row expires in 2030: give it a `created_at` beside it); new `packages/db/test/assistant-proposals-upgrade.slow.test.ts`
- Lists that name the tables staff cannot read or an archive leaves out, one entry each: `packages/server/test/isolation/tenant-restore.test.ts` (beside `restore_stage`), `packages/server-admin/test/export-delete/export-delete.test.ts`, one line in the `transient` paragraph of `docs/HOWTO.md`

## Do not change

- `4612`; any other migration; `packages/server/src/**`, `packages/server/test/ai/**`; the export and restore code. No constraint that refuses a row `main` writes to `ai_proposals` today.

## Done when

- `pnpm db:migrate` runs twice on the local and the test databases; `check:migrations` passes; every check is validated
- `erp_admin` gets `42501` on a select of `assistant_turns`; **an archive of a tenant that has a turn holds neither its table nor its text** (a marker); a restore leaves the live turn as it is; `keep` counts 64 again and `transient` 6
- Each constraint of the table above has a row that breaks it by name and one at its limit that goes in; `grounds` of `{"t":{"a":[ids]}}` and `{"t":"x"}` are refused; the same `turn_key` twice without a `turn_id` is refused
- **The upgrade over rows that exist** (slow test, on `scratch.ts`, which stops `before` a file): a database at `4610` with rows of all three old kinds and five states takes `4611` to `4613`, keeps every row, and all checks are validated; while `4613` is open in one transaction another connection reads, inserts and updates a proposal without waiting (`lock_timeout` 1 s), and `pg_locks` shows no `AccessExclusiveLock` of it
- The assertion of TAS1S01's test that compares the restore kind with itself is replaced by the archive case, and the one that let `erp_admin` read 0 rows by the refusal
- `packages/server/test/ai` passes with no file of it changed; `pnpm kpi:k1 --gate` counts the table; `pnpm kpi:k4 --gate` has 0 failed requests
- DECISIONS: TAS1S01's line that `erp_admin` keeps `select` is marked as replaced; a new line gives the class, the reason and the local repair; its third line keeps only what is still left to the writing code
- The commands below pass and the report has its `Verify: exit 0` line

## Commands

Start the database first: `pg_ctlcluster 16 main start`. While you work run only this step's own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate
runs them again). Last, when every file is final, one full `pnpm verify` to its end, in the background, nothing edited and nothing else running meanwhile (17 to 27 minutes):

```sh
mkdir -p .tmp/tas1; cat > .tmp/tas1/verify.sh <<'SH'
L=.tmp/tas1/verify-$1; rm -f $L.log; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tas1/verify.sh TAS1S01b > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S01b.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S01b.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Take each limit and look in the briefs `autobuild/archive/TAS1/steps/TAS1S02c.md` to `TAS1S08.md` for a write it would refuse. Read the locks of `4611` and `4613` statement by statement. Look for any way typed text still reaches an archive, a log or `erp_admin`. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

Known and left to later steps: proposals of a turn that never got a conversation (TAS1S03d deletes them with their turn); an insert that is never an upsert (TAS1S02c); a turn that runs through a restore (TAS1S06a).

## Rules for this step

- **Rule 14 and 15:** nothing to search for: repairs of our own migrations and their definitions, on the patterns of this repository. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S01b: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
