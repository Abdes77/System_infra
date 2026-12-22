# TKNW2S02 · Tables: tenant `3710_knowledge_playbook_overrides`, platform `3711_knowledge_playbooks`

## Gate note

The gate does not run `pnpm verify`. It runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only
check`, this step's own checks, and looks for `Verify: exit 0 in <n> s` in your report: run one full `pnpm
verify` to its end when everything else is done, by `autobuild/steps/tknw2-gate.md`. A reviewer who changes code
runs the step's tests and the three `--only` commands again. No limit raised, no test loosened or skipped.

## Outcome

Playbooks have their storage, so TKNW2S05b to TKNW2S07 write against a fixed schema (Q37.21,
design part 37 sections 3 and M9). Additive migrations that apply on an empty and on a filled
database, in the track's block (tenant `3710`, platform `3711`):

- `packages/db/migrations/tenant/3710_knowledge_playbook_overrides.sql`:
  `tenant.knowledge_playbook_overrides (tenant_id uuid not null, section text not null, content
  jsonb not null, base_version int, version int not null default 1, created_at timestamptz not
  null default now(), updated_at timestamptz not null default now(), updated_by uuid, primary key
  (tenant_id, section))`. `section` is one of the nine sections a tenant may replace:
  `commonJobs`, `customerLanguage`, `urgencySignals`, `qualificationQuestions`, `objections`,
  `seasonalPatterns`, `priceNorms`, `permitsAndRegulations`, `vocabulary` (never `sources`; the
  tenant's segment is not stored here: it comes from the existing inbox setting `playbook.trade`,
  TKNW2S07). Checks: the section list; `version >= 1`; `base_version >= 1` or null (the published
  version an override was written against); `jsonb_typeof(content) = 'array'`; size backstop `octet_length(content::text) <= 65536`. No foreign key; `select
  tenant_fn.protect('tenant.knowledge_playbook_overrides');` (shape of
  `packages/db/migrations/tenant/3790_module_settings.sql`).
- `packages/db/migrations/platform/3711_knowledge_playbooks.sql`:
  - `platform.knowledge_playbooks (segment text not null, version int not null, status text not
    null, origin text not null, brief jsonb not null default '{}', document jsonb, sources jsonb
    not null default '[]', error_code text, tokens bigint not null default 0,
    attempts int not null default 0, lease_until timestamptz, created_by uuid, created_at
    timestamptz not null default now(), updated_at timestamptz not null default now(),
    published_at timestamptz, published_by uuid, primary key (segment, version))`. Checks:
    `segment ~ '^[a-z][a-z0-9-]{0,39}$'`; `version >= 1`; `status in ('generating', 'draft',
    'published', 'retired', 'failed')`; `origin in ('generated', 'edited')`; a document exactly
    for `draft`, `published`, `retired`; `error_code`
    (`^[a-z][a-z0-9_]{0,63}$`) exactly for `failed`; `published_at` set for `published` and
    `retired`; `tokens >= 0`, `attempts >= 0`; size backstops `document` 262,144 bytes, `brief` 4,096
    bytes (`octet_length(x::text)`). No column keeps the research conversation (one generation is
    one model call; a lost lease starts again from `brief`). Unique partial
    indexes: one `published` row per segment, one `generating` row per segment; an index on
    `(status, lease_until)` for the generation runner. `erp_client` gets no privilege on it; staff
    write it through `authDb('admin')` (the default privileges of 0001, as
    `platform.module_setting_presets` of `3791`).
  - `platform_api.knowledge_playbook_published(p_segment pg_catalog.text) returns table (version
    pg_catalog.int4, document pg_catalog.jsonb)`: the published row of that segment, its version
    and document only (no draft, no brief, no staff id, nothing of another segment). Both
    definer rules of `docs/HOWTO.md` "How to add a definer function", `revoke all ... from
    public`, granted by name to `erp_client, erp_admin`, as `3791_module_setting_presets.sql`.

Around them, as TSETS03 did for its tables:
- Drizzle: the tenant table in `packages/db/src/schema/tenant.ts`, the platform table in
  `packages/db/src/schema/platform.ts`.
- `packages/db/src/contract.ts` and `packages/db/src/platform-api.ts`:
  `knowledge_playbook_published(segment: string): Promise<{ version: number; document: Json } |
  null>`, beside `module_setting_presets_of`.
- `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`): `knowledge_playbook_overrides: {
  restore: 'restore' }` (tenant configuration). No `RESTORE_OUTSIDE` entry: the platform table
  names no tenant.
- Row factory in `packages/db/test/tenant-rows.ts`; the line `SELECT, INSERT, UPDATE, DELETE on
  tenant.knowledge_playbook_overrides` and the `EXECUTE on
  platform_api.knowledge_playbook_published` line in `packages/db/test/client-role.extras.json`
  (neither shared list is sorted: put each entry beside TKNW's or TSET's).
- Isolation: the function's arguments in `functions` of
  `packages/server/test/isolation-inputs/platform-api.ts`; its name in `SURFACE` of
  `packages/server/test/isolation/client-functions.test.ts` under `CF-8` with a comment line like
  TSET's. A row of its own, `CF-8 (TKNW2S02)`, after the last `CF-8 (…)` row of that table of
  `docs/THREAT_MODEL.md` (five cells: Row, Threat, Control, Residual risk, Proof), as T06B did: Threat
  names the function (migration `3711`; `pg_temp` last) and what it answers; Control: admitted,
  published playbooks are platform data of no tenant, read by segment, the same for every caller;
  Residual risk: a published playbook read by its segment name; Proof: test paths only
  (`client-functions.test.ts` as the other rows name it, `packages/server/test/isolation/platform-api.test.ts`,
  `packages/db/test/knowledge-playbook-tables.test.ts`). It takes a segment, so it is not one of
  `ACROSS_TENANTS` (functions without an id): give its argument as `module_setting_presets_of` does.

## Read

- `autobuild/SPEC.md` Q37.21; `docs/design/part-37.md` sections 3, M9
- `docs/HOWTO.md` "Add a migration", "Add a tenant table", "How to add a definer function"
- `packages/db/migrations/tenant/3790_module_settings.sql`, `packages/db/migrations/platform/3791_module_setting_presets.sql`
- `packages/db/src/platform-api.ts` and `packages/db/src/contract.ts` around `module_setting_presets_of`
- `packages/server/test/isolation-inputs/platform-api.ts` and `packages/server/test/isolation/client-functions.test.ts` around `module_setting_presets_of`; `docs/THREAT_MODEL.md` rows `CF-8 (T01AS23)`, `CF-8 (T06BS02a)` and their table's header
- `packages/db/test/module-settings-tables.test.ts` (the test shape to copy)

## Owns

- The two migration files (new); `packages/db/test/knowledge-playbook-tables.test.ts` (new)
- Additions to `packages/db/src/schema/{tenant,platform}.ts`, `packages/db/src/{contract,platform-api,tenant-tables}.ts`, `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json`, `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/client-functions.test.ts`, `docs/THREAT_MODEL.md` (one row); `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file (`client-role.allow.json` is frozen: the new grants go in
  `client-role.extras.json`; `packages/db/test/contract/platform-api.test.ts` needs no entry);
  applied migrations; no migration outside 3710–3719; `e2e/**`.

## Interfaces

- Provides the two tables, `platformApi().knowledge_playbook_published` and the column meanings
  above to TKNW2S05b (generation rows and runner), TKNW2S06 (staff) and TKNW2S07 (overrides).

## Done when

- one full `pnpm verify` run exits 0 and the report has its `Verify: exit 0 in <n> s` line (gate note)
- `pnpm db:migrate && pnpm db:migrate` and `pnpm db:migrate --target test && pnpm db:migrate --target test` succeed; `pnpm check:migrations` passes
- `pnpm test packages/db/test/knowledge-playbook-tables.test.ts` passes: each check refuses a bad
  value (one case per check); the factory row is accepted as `erp_client` inside a tenant
  context; the unique indexes allow one published and one generating row per segment;
  `erp_client` cannot select, insert, update or delete `platform.knowledge_playbooks`; the
  function returns the published version and document only, nothing for a segment without one;
  the file seeds what it needs once in `beforeAll` and runs in about 20 s or less (write the
  measured wall time in your report)
- `pnpm test packages/db/test/tenant-tables.test.ts packages/db/test/security packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/restore/outside.test.ts` passes
- `pnpm test:contract packages/db/test/contract/client-role.test.ts packages/db/test/contract/platform-api.test.ts packages/db/test/contract/sql-isolation.test.ts packages/db/test/contract/rls-catalog.test.ts` passes
- `node tools/checks/findings.mjs --schema` exits 0
- `pnpm kpi:k1 --gate` and `K4_STEP=TKNW2S02 pnpm kpi:k4 --gate` are run by the gate after you finish (long; do not run them yourself): the row factory and the client-role lines must be in place so K1 counts the new table

Keep going (`autobuild/CHAIN.md`): a flaky test outside this track, a timing near a limit or a minor
note is one row in `autobuild/FINDINGS.md` (its id carries the track: `TKNW2-<step>-<n>`) and a line in
your report, then go on; nothing is raised or repaired for it.

## For the reviewer (independent review: tenant isolation)

You did not see this work; this is the independent review of a change to tenant isolation
(`docs/REQUIREMENTS.md` section 12; it would have run on Fable and runs on Opus at high). Check:
`tenant_id` first in the primary key and `tenant_fn.protect`; no foreign key; the client role
reaches the platform table only through the function, which answers the published row's version
and document and nothing else; both definer rules; the checks match this brief; the restore kind.
Flag as MUST any duplicate of a table or function main already has (builder rule 15). Leave K1 and
K4 to the gate. Do not read `autobuild/reports/TKNW2S02.md` before you have formed your own
findings. As your last change, append to the table of `autobuild/FABLE_OWED.md`:
`| TKNW2 | TKNW2S02 | independent review of tenant.knowledge_playbook_overrides, platform.knowledge_playbooks and platform_api.knowledge_playbook_published (tenant isolation) done on Opus at high; Fable second look owed | autobuild/reports/TKNW2S02.review.md |`

## Out of scope

- Any code that reads or writes the tables (TKNW2S05b onwards).
