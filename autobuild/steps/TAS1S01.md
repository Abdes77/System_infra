# TAS1S01 · Tables 4610 and 4611

Covers Q46.20. Build: opus, high. Needs: nothing.

## Outcome

The database can hold a turn of the assistant, and T13B's proposals can hold any action. Nothing uses it yet.

**`packages/db/migrations/tenant/4610_assistant_turns.sql`**: `tenant.assistant_turns`, primary key `(tenant_id, id)`, `tenant_fn.protect`, `with (fillfactor = 80)` (one row is rewritten 6 to 10 times):

| Column | Type | Rule |
| --- | --- | --- |
| `id` | `uuid` | made by the browser; also the message id of the question |
| `user_id`; `conversation_id` | `uuid not null`; `uuid` | the second null for a new conversation until the turn ends; no foreign key |
| `state` | `text not null` | `working`, `done`, `stopped`, `cancelled`, `failed` |
| `code` | `text` | why it stopped or failed (at most 64 characters); while `working` only `declined`: the first model declined, and the rest of the turn runs on the fallback model |
| `text` | `text not null` | at most 8,000 characters; emptied at the end |
| `files` | `uuid[] not null default '{}'` | at most 5 |
| `typed`; `place` | `jsonb` | `{ from, to }[]`; `{ pageId?, typeId?, recordId? }` |
| `calls` | `jsonb not null default '[]'` | `{ n, name, input, outcome }[]`, at most 256 kB; never a result |
| `parts` | `jsonb not null default '[]'` | parts so far (references) |
| `permit` | `jsonb` | null: not asked for yet |
| `yes_proposal_id` | `uuid` | the one proposal a "yes" may confirm |
| `steps`, `tool_calls`, `saves`, `tokens` | `int not null default 0` | |
| `cost_micro_usd` | `bigint not null default 0` | |
| `access_digest` | `text not null` | |
| `lease_id`, `lease_until` | `uuid`, `timestamptz` | both or neither |
| `created_at`, `updated_at`, `expires_at` | `timestamptz not null` | `expires_at` one day after |
| **`attempts`** | `int not null default 0` | raised when a call takes the lease: a call killed in its first step leaves no other trace, so without it a turn can be paid for without end |
| **`cut_steps`** | `int not null default 0` | steps cut off by time since the last finished one: "asked again once" (Q46.22) must survive a call, and `code` already holds another fact |
| **`grounds`** | `jsonb not null default '{}'` | record ids by type, at most 200 (as `ai_messages.grounds`), size at most 64 kB: a record out of reach after a kill must still count, because a proposal may carry its value |
| **`grounds_overflow`** | `boolean not null default false` | goes with `grounds` |
| **`yes_statement_hash`** | `text` | sha-256 of the sentence the user was given: a "yes" to another sentence confirms nothing |

Indexes `(tenant_id, user_id, created_at desc)` and `(tenant_id, expires_at)`. Each rule is a named constraint.

**The five bold columns are not in the design's table** ("exactly as design section 3", Q46.20). They are additive, on our own new table, and needed before the first use. Write **one line in `docs/DECISIONS.md`** that names each with its reason above, and says that `permit_asked_at` was asked for too and left out, because a marker in the design's own column `permit` does the same.

**`4611_ai_proposals_actions.sql`** widens `tenant.ai_proposals` (migration 1330): `kind` also `action`; `state` also `running`, `unknown`. New: `procedure text`, `input jsonb`, `turn_id uuid` (no foreign key: the turn's row goes after a day, the proposal lives with its conversation), `depends_on uuid[] not null default '{}'`, `decided_by text check (decided_by in ('user','words','switch'))`, `turn_key text` (a hash of what is proposed; **null for a `failed` row**, which gives its key up), unique `(tenant_id, turn_id, turn_key)` where `turn_id` is set.
`conversation_id` and `message_seq` become nullable, with a check: both or neither, and one of `conversation_id` and `turn_id` is there. A row of kind `action` has `procedure` and `input`; no other row has them.

## Read

- `packages/db/migrations/tenant/1330_ai_proposals.sql` (constraints `ai_proposals_kind_check`, `ai_proposals_state_check`, named so that a later migration can replace them), `4630_assistant_files.sql` (the pattern of the new table), `3614_inbox_channels_verification.sql` (replacing a check)
- `docs/HOWTO.md`: "Add a migration", "Add a tenant table"; `packages/db/src/schema/tenant.ts` near `aiProposals` and `assistantFiles`; `packages/db/src/tenant-tables.ts`; `packages/db/test/{tenant-rows.ts,client-role.extras.json,assistant-files-table.test.ts}`

## Owns

- The two migrations; `packages/db/src/schema/tenant.ts`; `tenant-tables.ts` (`assistant_turns: { restore: 'keep' }`, as `ai_proposals`); `packages/db/test/tenant-rows.ts`, `client-role.extras.json`; `packages/db/test/tenant-tables.test.ts` (it counts the tables of kind `keep`, today 64 in all and 62 without the feed: raise both counts by one and add TAS1 to the list in the title; that is no loosened test); new `packages/db/test/assistant-turns-table.test.ts`; the seed in `packages/server/test/isolation/world.ts` only if K1 asks for it

## Do not change

- `packages/server/src/**`, `packages/server/test/ai/**`: they compile and pass as they are. No row is converted, no online step.
- Numbers 4610 to 4619 are this track's; 4600 and 4601 are TAS8's and may be missing here; 4620 and up belong to others. Neither migration names a table or function of them.

## Interfaces

- `assistantTurns` and the wider `aiProposals` of `@erp/db`'s schema serve every later step.
- **Staff**: 1320 and 1330 take the writes from `erp_admin` and leave it reading. The new table holds messages and inputs of saves: revoke `select` too (S26). If a staff path (restore, export, closing a tenant) then fails, keep `select` and say in DECISIONS which path needs it.
- `ai_proposals` has rows and is written while the migration runs: follow what `check:migrations` and the newest migrations that replace a check do about locks, and say in the report which lock each statement holds.

## Done when

- Both migrations run twice on the local and the test database; `check:migrations` passes
- The table test proves each constraint by a row that breaks it, the defaults, both indexes, the role's rights, and that another tenant's context sees and changes nothing
- For `ai_proposals`: an old-style row still goes in; `action` without `procedure`, and neither conversation nor turn, do not; the same `turn_key` twice in a turn does not, two null keys do
- `packages/server/test/ai` passes with no file of it changed; `pnpm kpi:k1 --gate` counts the table; `pnpm kpi:k4 --gate` has 0 failed requests
- The DECISIONS line about the five columns is there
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
nohup setsid bash .tmp/tas1/verify.sh TAS1S01 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S01.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S01.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Check the locks on `ai_proposals`, that no constraint refuses a row main writes today, the restore kind, and that nothing leans on migrations 4600, 4601 or a higher part. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

Any code that reads or writes the tables (TAS1S02c and on). A unique index for one working turn per conversation: TAS1S03c settles two turns of one conversation without it.

## Rules for this step

- **Rule 14 and 15:** nothing to search for: two migrations and their definitions, on the patterns of this repository. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S01: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
