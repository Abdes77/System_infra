# TFX2S06 · The K3 readiness check: a command of its own without su quoting, tested on the old command

## Outcome

`node tools/kpi/k3-ready.mjs` says whether the K3 data set's record index is ready, correctly,
from any shell, so the K3 acceptance of this track (TFX2S07) and later tracks measure K3 instead of
writing "not measured" (QFX2.4, added 10 December 2026 by the owner's conversation). The rule it
serves (`autobuild/CHAIN.md`, "A track is finished when"): a K3 reading taken without a ready
record index (the indexed fields not all `ready`, or `RECORD_INDEX=off`) is "not measured".

**The fault.** Track T08C checked readiness with this inline plan check (from
`git show origin/claude/final-build:autobuild/archive/T08C/plan.json`, line 837, step
T08CS10b; as the shell receives it):

```sh
ready="$(su postgres -c \"psql -d erp_perf -Atc 'select count(*) filter (where ready) = count(*) and count(*) > 0 from tenant.record_index_fields'\" 2>/dev/null)"; if [ "$ready" = t ] && [ "${RECORD_INDEX:-}" != off ]; then exit 0; fi; ...
```

Inside `$( )` the `\"` are literal quote characters, so `su` gets `-c '"psql'` and then `-d`,
stops with `su: invalid option -- 'd'` (hidden by `2>/dev/null`), `ready` is empty and a ready
index reads as not ready. The planner reproduced it on 10 December 2026 (same command, database
`postgres`, query `select true`: `ready=[]`; quoted correctly: `ready=[t]`). Nothing in this
repository holds that command; the repair is a tested command later checks call instead.

**The contract** (decided here; do not change it):

- `tools/kpi/k3-ready.mjs [--db <name>]`, default database `erp_perf`; `<name>` must match
  `^[a-z_][a-z0-9_]*$` (else exit 2). Plain Node, no shell anywhere: every query goes through
  `psql(sql, { db })` of `tools/db/lib.mjs` (argument arrays; `runuser -u postgres` as root), as
  `tools/perf/seed.ts` already does. No wait, poll, retry or timeout: it reads the state once.
- Exit **0**, stdout one line starting `k3-ready: ready (` with the counts, only when all hold:
  `RECORD_INDEX` is not `off`; `tenant.record_index_fields` has at least one row and every row
  has `ready` true (the T08C query, never looser); the row `id = 'k3-volume-v2'` of
  `perf_seed.marker` exists; and for its `state` (`bigTenantId`, `typeId`, `fields`) each field
  of `status`, `amount` and `day` has a ready row with that tenant and type.
- Exit **1**, one line starting `k3-ready: not ready: ` with the reason, when any of those fails.
  `RECORD_INDEX=off` is checked first, before any query.
- Exit **2**, one line on stderr starting `k3-ready: cannot check: ` with psql's message, when a
  query cannot run (no database, no table). Never prints `ready (` then.
- Export the pure part for the tests, for example `verdict(facts, env)` returning
  `{ code, line }`, and the constants `MARKER_ID` and `INDEXED_KEYS` (`tools/perf/model.ts` is
  TypeScript; the test asserts they are equal to its `MARKER_ID` and `INDEXED_KEYS`).

## Read

- `tools/db/lib.mjs` lines 30–50 (`psql`); `tools/perf/model.ts` lines 1–50 (marker, keys,
  `PerfState`); `tools/perf/seed.ts` lines 150–215 (how the seed writes and checks ready rows)
- `tools/kpi/k3.mjs` lines 1–30 and `tools/kpi/test/k3.test.ts` lines 1–20 (style)
- `packages/server-admin/test/staff-roles/scratch.ts` lines 1–60 (a scratch database per test file)
- `autobuild/RULES.md` rules 13 and 14 (14: small glue, no search needed; say so in the report)

## Owns

- `tools/kpi/k3-ready.mjs`, `tools/kpi/test/k3-ready.test.ts`; your report. Nothing else (the
  `owned` guard refuses any other file).

## Do not change

- `tools/kpi/k3.mjs`, `tools/kpi/lib.mjs` and every other file of `tools/`, `packages/`, `apps/`,
  `e2e/`; `package.json` (no new script: call it with `node`); `autobuild/steps/**`.

## Interfaces

- Provides: the command above. TFX2S07 (`node autobuild/steps/tfx2-proof.mjs k3-accept`, run by its
  builder and again by its gate) runs it before and after `pnpm kpi:k3`, and names it in
  `docs/HOWTO.md` and `docs/ARCHITECTURE.md`.

## The test

`tools/kpi/test/k3-ready.test.ts` (vitest `node` project). `beforeAll` drops databases named
`erp_k3ready_%` a killed run left, then creates `erp_k3ready_<random hex>` as the local
superuser with only `tenant.record_index_fields (tenant_id uuid, type_id uuid, field_id uuid,
ready boolean not null, primary key (tenant_id, type_id, field_id))` and
`perf_seed.marker (id text primary key, state jsonb not null)`; `afterAll` drops it
`with (force)`. Each case writes the rows it needs. The CLI cases run `node tools/kpi/k3-ready.mjs`
from the repository root. No `timeout` option, `setTimeout`, sleep, retry or skip (the `loosen`
guard refuses them; creating the database takes well under a second). Exactly these case titles:

1. `reads a ready K3 index as ready`: all rows ready, marker and the three fields present: exit 0.
2. `reads one field that is not ready as not ready`: exit 1.
3. `reads no index rows as not ready`: exit 1.
4. `reads a missing K3 marker or type field as not ready`: no marker; then a marker whose `day`
   field has no row: exit 1 both.
5. `reads RECORD_INDEX=off as not ready`: ready rows, env `RECORD_INDEX=off`: exit 1.
6. `cannot check a database that does not exist, and never says ready`: exit 2, no `ready (`.
7. `runs through sh -c inside $( ) as a plan check runs it`: on the ready rows of case 1,
   `spawnSync('sh', ['-c', 'out="$(node tools/kpi/k3-ready.mjs --db <db>)" && echo "ok:$out"'])`
   exits 0 and prints `ok:k3-ready: ready (`.
8. `keeps the marker id and the indexed keys of tools/perf/model.ts`.

**The test must fail on the old code.** Before you write `k3-ready.mjs`'s final form, put the old
command into case 7 in place of the new one:
`ready="$(su postgres -c \"psql -d <db> -Atc 'select count(*) filter (where ready) = count(*) and count(*) > 0 from tenant.record_index_fields'\" 2>/dev/null)"; [ "$ready" = t ] && echo "ok:$ready"`
(the T08C quoting, with the scratch database), run the test and see case 7 fail; also run the
T08C line by hand against the scratch database with ready rows and note what it prints. Then
put the new command back.

## Done when

Before the commands: `pg_ctlcluster 16 main start`.

- `pnpm verify` exits 0.
- `pnpm test tools/kpi/test/k3-ready.test.ts` passes all eight cases, 0 skipped.
- `node tools/kpi/k3-ready.mjs --db erp_k3ready_absent` exits 2.
- `pnpm perf:seed && pnpm db:migrate --target perf && pnpm db:online --target perf` (about 4 to
  5 minutes when `erp_perf` does not exist yet; run it in the background and wait), then
  `node tools/kpi/k3-ready.mjs` exits 0 and `RECORD_INDEX=off node tools/kpi/k3-ready.mjs` exits 1.
- `node autobuild/steps/tfx2-proof.mjs owned TFX2S06 && node autobuild/steps/tfx2-proof.mjs loosen TFX2S06 && node autobuild/steps/tfx2-proof.mjs kept TFX2S06`
  exits 0.
- Your report has these lines (each may start with `- `), and
  `node autobuild/steps/tfx2-proof.mjs report TFX2S06` exits 0:
  `Reproduced k3-ready: natural`;
  `Old command k3-ready: <the T08C line as you ran it, with su postgres -c> printed <output>, on <the ready scratch rows>`;
  `Old code under the new test k3-ready: <case 7 with the old command>: failed <its message>`;
  `Cause k3-ready: <one sentence>`;
  `Test k3-ready: <the vitest command and its Tests line>, passed`;
  `Live k3-ready: <the line node tools/kpi/k3-ready.mjs printed on erp_perf>, ready; RECORD_INDEX=off: exit 1 (<its line>)`.
  Leave `erp_perf` in place (TFX2S07 measures K3 on it); stop nothing you did not start.

## Out of scope

- Measuring K3 (`pnpm kpi:k3`) and changing `tools/kpi/k3.mjs` or the K3 harness (TFX2S07 measures;
  a change to how K3 records is not this track's).
- The documents (TFX2S07), `autobuild/CHAIN.md` and other tracks' archived plans (the chain
  session's).
