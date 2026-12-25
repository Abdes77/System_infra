# TAB6S02 · Tables of the texts and the function `texts_in_use`

## Outcome

The platform can store wordings that never change and say which one is in use for each group, and the client process, where mails are made, can read the words in use through one function and nothing else (Q43.603). With nothing stored the answer is empty, which means the built-in words.

## Read

- autobuild/steps/TAB6-common.md (this step needs nothing of TAB6S01a or S03a)
- packages/db/migrations/platform/4303_experiments_functions.sql (the pattern of a function: head comment, columns with `pg_catalog.` types, `security definer`, `set search_path = pg_catalog, platform, pg_temp`, `revoke all … from public`, `grant execute … to erp_client, erp_admin`) and the head of 4300_experiments.sql (which rights the roles get by default)
- packages/db/src/contract.ts (`experiments_open` ~734), packages/db/src/platform-api.ts (~300 and ~1117), packages/db/src/schema/platform.ts (~773, `experiments`)
- packages/db/test/{experiments-tables.test.ts,experiments-functions.test.ts} (what is tested of tables and functions; copy the way, not the text); packages/db/test/client-role.extras.json (~38)
- packages/db/test/contract/platform-api.test.ts lines 1 to 40; docs/contracts/tenancy.md §3, the row of `experiments_open()` (~116); in docs/DECISIONS.md the newest line that begins `- CONTRACT 2026-12-24` (its form)
- packages/server/test/isolation-inputs/platform-api.ts (~1431), packages/server/test/isolation/client-functions.test.ts (~245 to 254), packages/server/test/isolation/experiments.test.ts from "attack 10" (~1169 to 1290)

## Owns

- packages/db/migrations/platform/4350_text_versions.sql (new); the four source files of `packages/db/src` above, added lines; packages/db/test/{text-tables.test.ts (new),client-role.extras.json}
- packages/db/test/contract/platform-api.test.ts: **the one word `texts_in_use` in `FUNCTIONS`**; docs/contracts/tenancy.md: one row in §3; tools/contract-frozen.json by `pnpm contract:record` alone; docs/DECISIONS.md: the record lines (`## Final build, track TAB6`; make the heading if it is missing)
- packages/server/test/isolation-inputs/platform-api.ts, packages/server/test/isolation/client-functions.test.ts (one line each, with its comment), packages/server/test/isolation/text-versions.test.ts (new)

## The migration

```sql
create table platform.text_versions (
  id uuid primary key,
  group_key text not null,          -- ^[a-z][a-z0-9_.]*$, at most 80
  texts jsonb not null,             -- an object, not empty, at most 20,000 bytes as the database prints it
  sha256 text not null,             -- ^[0-9a-f]{64}$; the check sum of the group and its texts
  origin text not null,             -- 'staff' | 'ai'
  at timestamptz not null,
  unique (group_key, sha256), unique (group_key, id)
);
create table platform.texts_in_use (
  group_key text primary key,       -- the same check
  version_id uuid,                  -- null: the built-in words
  rev int not null default 1,       -- at least 1
  updated_at timestamptz not null,
  foreign key (group_key, version_id) references platform.text_versions (group_key, id)
);
platform_api.texts_in_use() returns table (group_key text, version_id uuid, texts jsonb)
```

- Every constraint has a name. The foreign key over both columns makes it impossible to use a wording of another group.
- **"`text_versions` (never edited)"**: `erp_admin` may read and insert, not update or delete; of `texts_in_use` it may not delete. `erp_client` has no right on either table. The function is `stable`, takes no argument, answers one row for each group that has a version in use (a row with `version_id` null is left out), ordered by `group_key`.
- The head comment says what the tables are for, that they name no tenant and hold no tenant's data, and who may write.
- `PlatformApi.texts_in_use(): Promise<TextsInUse[]>` with `interface TextsInUse { groupKey: string; versionId: string; texts: Record<string, Record<string, string>> }`.

## The frozen contract

The clause is "§3, the list of platform functions"; the reason, from the spec: "`texts_in_use` is added. Reason: mails are made in the client process." Row in tenancy.md §3 like its neighbours. Then `pnpm contract:record`, the `CONTRACT` line for each changed file (test and document) with `review: autobuild/reports/TAB6S02.review.md`, and `pnpm check:frozen`. Nothing else of a frozen file changes.

## Not needed, and why

Neither table names a tenant, so nothing goes into `TENANT_TABLES`, `RESTORE_OUTSIDE`, the deletion of a tenant, `tenant-rows.ts` or the fingerprint of packages/server/test/isolation/whole.ts. If a check asks for one of them all the same, do what the check says and write it down.

## Done when

- `pnpm db:migrate` for the three targets exits 0, twice; `pnpm check:migrations`, `pnpm check:frozen` exit 0
- `packages/db/test/text-tables.test.ts` passes, also with `pnpm test:split packages/db/test/text-tables.test.ts`: each constraint by its name; the foreign key across groups; an update and a delete as `erp_admin` refused; the rights of both roles read from the catalog; the function's answer for no row, a null pointer, both groups; its catalog entry (definer, search path, owner, grantees). It commits no row: every row lies in a transaction that is rolled back (TAB6-common.md, "Tests that share the texts")
- `packages/server/test/isolation/text-versions.test.ts` passes: as in "attack 10" of experiments.test.ts, temporary tables, types and functions of the caller's own named `texts_in_use`, `text_versions` and `jsonb` are not used by the function; nobody but `erp_client`, `erp_admin` and the owner may call it; `erp_client` reads neither table directly
- `pnpm test packages/db packages/server/test/isolation/client-role.test.ts packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/tables.test.ts` passes
- `node autobuild/steps/tab6-checks.mjs phases` exits 0; one full `pnpm verify` ends with exit 0 (TAB6-common.md)
- the report has `Verify:`, `Frozen:` (clause, reason, hashes) and `Deploy:` (the migration and what it adds)

## For the reviewer

The function and the rights are what counts. While the account's Fable usage allows it, a second, read-only reading on Fable is made beside the next step (TAB6-session.md); yours is the review that must stand by itself. Can a process of the client role see anything through it that is not meant to be sent to every company? Can `erp_admin` change a wording that a mail was sent with? Is the change of the frozen test the one word and nothing else? This is the independent review that CLAUDE.md asks for a frozen contract test.

## Out of scope

- Writing versions and moving the pointer (TAB6S05a).
