# TAS8S02r · Tables, switch for all, feature keys

## The work exists already

This step was built before as TAS8S02 and every check of the builder passed; it was closed only because the orchestrator edited a brief while the step was open. The work is in `autobuild/failed/TAS8S02.patch`: run `git apply --3way autobuild/failed/TAS8S02.patch`, unstage nothing else, read all of it against this brief as if it were someone else's, repair what is wrong, and run every item of "Done when" again (the local databases were made new since, without 4600 and 4601). `autobuild/reports/TAS8S02.md` tells how it was built. In `docs/HUMAN_TODO.md` delete the line "Autobuild could not build step TAS8S02 …": it no longer holds.

## Outcome

The storage TAS8S09r builds on, and the two feature keys, all off:

1. **`packages/db/migrations/tenant/4600_assistant_settings.sql`**: `tenant.assistant_settings`, primary key
   `(tenant_id, user_id)`, both `uuid not null`; `ask_before_saving boolean not null default true`, `speak_answers boolean
   not null default false`, `updated_at timestamptz not null default now()`; no foreign key;
   `select tenant_fn.protect('tenant.assistant_settings');`. No row means the defaults. Existing tenants: nothing is
   converted, no online step.
2. **`packages/db/migrations/platform/4601_assistant_switch.sql`**: `platform.assistant_switch`, at most one row: `id
   smallint primary key default 1 check (id = 1)`, `mode text not null default 'on' check (mode in
   ('on','ask_always','read_only','off'))`, `reason text`, `set_by uuid`, `set_at timestamptz`; the file inserts the one row
   with mode `on`. Privileges written out as in `0060_design_settings*.sql`: nothing for `public` and `erp_client`, the table
   verbs for `erp_admin`. Function `platform_api.assistant_mode() returns pg_catalog.text`: the stored mode; `off` when the row is
   missing (it is the emergency stop, so a gap stops). Security definer, `search_path = pg_catalog, platform, pg_temp`,
   every type name qualified, `revoke all ... from public`, execute by name to `erp_client, erp_admin`
   (`docs/HOWTO.md`, "How to add a definer function").
3. **Features** in `packages/config/src/features.ts`, in no plan: `assistant.core` "The assistant: it runs the actions of
   the app as the signed-in user, and asks before it saves; works with ai.chat, ai.history and ai.actions; off unless granted",
   `assistant.autosave` "Lets a user switch off the assistant's question before saving; works only with assistant.core; off unless
   granted" (wording may follow the neighbours').

Around them, as every table and function has:

- Drizzle: `packages/db/src/schema/tenant.ts`, `packages/db/src/schema/platform.ts`.
- `packages/db/src/contract.ts` and `packages/db/src/platform-api.ts`: `assistant_mode(): Promise<string>`, beside `design_default`.
- Restore manifest `TENANT_TABLES` in `packages/db/src/tenant-tables.ts`: `assistant_settings: { restore: 'keep' }` with the
  reason in a comment (a restore must never switch a user's "ask before saving" off again). The counts in
  `packages/db/test/tenant-tables.test.ts` rise by one (`keep` 38 to 39 and 36 to 37, their titles too) and the case names the table.
- Row factory in `packages/db/test/tenant-rows.ts`; in `packages/db/test/client-role.extras.json` the line `SELECT, INSERT,
  UPDATE, DELETE on tenant.assistant_settings` and `EXECUTE on platform_api.assistant_mode`.
- Isolation: an entry in `functions` of `packages/server/test/isolation-inputs/platform-api.ts` and in `SURFACE` of
  `packages/server/test/isolation/client-functions.test.ts` under `CF-8` with a comment line (no argument, one word, the same for
  every caller); one sentence at the end of the `CF-8 (T01AS23)` row of `docs/THREAT_MODEL.md` admits it.
- `packages/server/test/billing/support.ts` (`ensureStandardPlan`): the helper plan does not get the new keys
  (`!k.startsWith('assistant.')`, and its comment).
- `packages/api-contract/test/contract.test.ts`: its list of every key of `FEATURES`, in order, gets the two new keys.

## Read

- `packages/db/migrations/platform/0060*.sql`, `packages/db/migrations/tenant/3790_module_settings.sql` (shapes to copy)
- `docs/HOWTO.md`: "Add a feature key", "Add a migration", "Add a tenant table", "How to add a definer function"
- `packages/db/test/module-settings-tables.test.ts` (test shape); `packages/db/src/platform-api.ts` around `design_default`
- `packages/db/test/tenant-tables.test.ts` lines 70 to 125; `packages/server/test/isolation-inputs/platform-api.ts` around `design_default`

## Rules

- Numbers 4600 to 4609 are this track's; use only these two. Migrations are additive.
- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- The two migrations; the files named above; `packages/db/test/assistant-tables.test.ts` (new)

## Do not change

- Frozen files: `packages/db/test/contract/**` (`client-role.allow.json` too: grants go into `client-role.extras.json`),
  `docs/contracts/**`. Applied migrations. No code that reads or writes the tables (TAS8S09r).

## Tests to write (`assistant-tables.test.ts`)

- The defaults of a row with only its key; a second row with the same key is refused; another tenant's context reads and changes nothing.
- `platform.assistant_switch`: a second row, an unknown mode and a null mode are refused; `erp_client` cannot select, insert,
  update or delete it; `erp_admin` can update it.
- `assistant_mode()` as `erp_client` gives each of the four modes, and `off` when the row is missing (inside a transaction that
  is rolled back: the row is shared by all tests, so never leave it changed).

## Done when

- `pnpm db:migrate && pnpm db:migrate` and the same with `--target test` succeed (the migration check is part of `--only check`)
- `pnpm test packages/db/test/assistant-tables.test.ts packages/db/test/tenant-tables.test.ts packages/db/test/security packages/api-contract/test/contract.test.ts` passes
- `pnpm test:contract packages/db/test/contract/client-role.test.ts packages/db/test/contract/platform-api.test.ts` passes, both files unchanged
- `pnpm kpi:k1 --gate` passes; its seconds stand in the report as a line `K1: <seconds> s`, and beside it the seconds of the cases this step added
  (from the JSON report of the suite): at most 10 s together. There is no ceiling on the whole run in this step: the unchanged code takes 250 to 364 s
  on this machine (reports/TAS8S02.md), so the whole time says nothing about the step. The 240 s of the `kpi:k1` suite in `tools/accept` is not touched. It includes `client-functions.test.ts`
- the gate runs K1 again and `K4_STEP=TAS8S02r pnpm kpi:k4 --gate`; leave K4 to it
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (`check` includes the self-test of the checks)
- then, once, when everything above passes: one full `pnpm verify` to its end, exit 0. It takes about 20 to 27 minutes: start it
  in the background with its output in `.tmp/verify-TAS8S02r.log`, wait with single commands of at most 9 minutes, print only its
  last lines. The report holds, at the start of a line, `Verify: exit 0 in <seconds> s`; the gate reads that line and runs
  the three phases, not the full command

## For the reviewer

The reviewer is an agent that did not see the work: form your own findings before you read
`autobuild/reports/TAS8S02r.md`. Repair what you find here, each with a test that fails without the repair. Run this step's
commands and the three `--only` phases; **no full `pnpm verify`, unless you changed product code (then once)**. This replaces the
sentence of your prompt about keeping `pnpm verify` passing, and reviewer rule 4 where it asks for the verify command.
This changes tenant isolation (a tenant table, a platform table, a definer function). Check: key starts with `tenant_id`,
`protect` is called; the function reveals one word and nothing of any tenant; no privilege of `erp_client` on the switch table; a
missing row means `off`; the restore kind; no plan of `tools/seed` or of a migration got the keys. Leave K1 and K4 to the gate.

## Out of scope

- Procedures, `assistantMode()` and its cache, staff procedures (TAS8S09r).
