# TIP8S11: Every way with 12 layers, and the later look after a rollback

## Outcome

Everything that can be done with a company's configuration works with 12 layers in both storages, and a record saved in the same moment as a rollback is found 60 seconds later: the job `industry.look` puts the layer back and tells the admins. This step is also outline step S07.

Needs of a later part of TIP1: none; what is held in this branch (TIP1S01 to S07, S15, S16) is enough.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.805
- `docs/design/part-48.md` lines 41 to 54 (D2), the paragraph "Jobs" of 4.4 (before line 395)
- `packages/config/src/server/{layer-data,convert,store,loader}.ts`; `packages/config/test/server/{convert.test.ts,convert-support.ts}`; `packages/config/fixtures/convert/`
- `packages/server-admin/src/restore/swap.ts` 330 to 397 (`republishConfig`: writes a version with source `rollback` by itself) and 728 to 759 (its event); `packages/server-admin/test/restore/{swap.test.ts,support.ts}`
- `packages/server-admin/src/config/upgrade.ts` 304 to 357 (`rollbackUpgrade`); `packages/server-admin/src/fleet/rollouts/control.ts` (`rollbackRollout`); `packages/server-admin/src/procedures/tenant-config.ts` 167 to 175; `packages/server/src/procedures/publishing.ts` 358 to 374
- `packages/server/src/jobs/totals-plan.ts` (a job on `config.published`); `jobEvent` with `runAt` in `packages/jobs/src`; `packages/server/src/notifications/kinds.ts`, `packages/server/src/experiments/staff-read.ts` (telling the admins); `docs/HOWTO.md`, feature key and job
- `packages/server/src/industry/` (TIP8S09, S09b, S09c)

## Owns

New `packages/server/src/industry/look.ts`, its line in `jobs/index.ts`, the notice (kind and texts in `packages/server/src/notifications/`), repairs in the config stores that the matrix finds; tests `packages/config/test/layers/twelve.test.ts`, `packages/server-admin/test/layers/twelve.test.ts`, `packages/server/test/industry/{look,ways}.test.ts`, `packages/server-admin/test/layers/ways.test.ts`; the job's isolation input. `pinsBefore` in `packages/server-admin/src/restore/swap.ts` (`liveConfig` and the event). `docs/contracts/configuration.md` for the clarifications named below, with its record line in `docs/DECISIONS.md` and `pnpm contract:record`. `pnpm kpi:k1` writes `autobuild/kpi.json`; the row in `docs/KPI_LOG.md` is written by hand, once, in TIP8S17.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- **The matrix**, 12 layers (a base, ten small modules made in the test, one pack) and an own document with patches over a module's page, in both storages: draft (open, edit, conflict, discard), preview, publish, upgrade of one layer with an open draft, rollback without data, conversion from storage 1 to 2 and back, a tenant restore. `@erp/config` cannot reach `applyUpgrade` or `restore/swap.ts`: the upgrade and the restore stand in `packages/server-admin/test/layers/twelve.test.ts`, the rest in `packages/config/test/layers/twelve.test.ts`, under the same kind of titles. After each: `config.resolved` equals what composing the pins of that version gives, no word placeholder shown, own entries unchanged.
- A change of the pack raises `draft_rev`: an editor who saves with the old number gets `CONFLICT` and never saves old words as their own.
- **Ways of rolling back**: the builder, a staff member in the tenant's configuration, `upgrades.rollback`, a rollout's rollback, a repeated `commandId`. Each meets `layer_has_data`. A tenant restore goes round `rollback` on purpose (it brings the records of that moment too): it is not refused. **The look has to be told what was there before**: `config_versions` is itself restored, and `republishConfig` copies the restored version's own pins, so the version before says nothing. `liveConfig` reads the published pins too, before the swap, and the event carries them as `pinsBefore`; only the restore does. The look compares with those, and finds what a restore keeps (`keptDeleted`) or a record saved just after it.
- `industry.look`: handler of `config.published` with source `rollback` (and only that). It reads the pins of that version and `pinsBefore`, else those of the nearest lower version that exists (a restore leaves gaps in the numbers). No pin left and no module or pack lowered: nothing is started. Else the job runs 60 s later (`runAt`), for the company, with the version in its payload and once per version. It asks the full questions again, deleted rows too, in reads of its own. Data, and the layer still away or lowered: **one** call, `installLayers({ tenantId, by: { system: 'repair' }, add, upgrade, activate, roles: [], expectedVersion: <the version published now, read at each try>, commandId: 'repair:<version>' })`, so twice is once, and a try that wrote nothing is planned anew with the content of the next one (TIP8S09c). `restored: true` stands in `by` when the event carries `pinsBefore`: then old assignments are taken off, not revived. `add` holds every layer with data that left and everything these require that is away, `upgrade` every one that was lowered, all at the versions before the rollback; `activate` names the pack that is active **now**, so that a repair never changes a company's industry. Then the notice to the admins with the layers' names. No data, or the layers are back: nothing.
- **What TIP8S07 leaves to the look** (TIP8-F07-2): under the lock a class is seen only when its field has a ready record index, and a value of a pack's field is not asked there at all. So the look asks every question in full, never the indexed ones; two cases hold it: a unit of a class without a ready index, and a value of a pack's field, each saved between the full reads and the version.
- **The contract says what is built** (TIP8-F07-1, F07-3, F09-1); words only, no behaviour changes: 7.15 names the parts of a staying module that are there only with a leaving one (`when`), the fields a layer puts on another layer's type, and that a calculated field with a stored result counts as a value; 7.16 names the fourth parameter of `commitVersion`, `{ alongside }`. No other clause.
- A module that needs consent (`MODULES_BY_CONSENT`) is refused `by_consent` for the repair too, and that stays (TIP8-F09c-4): the system gives no consent in a company's name. It goes the way of the next point at once, without tries that cannot help; the records stay where they are and come back when the module is installed with consent. One case holds it.
- A repair that is refused (`requires`, `stale_base` after its tries, an issue of the plan) does not end in silence: the job fails, which reports it to us, its last try writes the row `undone` with the reason, and the admins get a second notice, that entries of this module are not shown and that we were told.
- An own document that lost entries by the rollback is not repaired: the layer comes back, the version's own document stays the one rolled back to.
- A look that runs into the limit of its read counts as "has data": the layer comes back. Better one module too many than a hidden record.
- The company without any module pays nothing: the handler ends before a query to the records.
- T15D's rule (`invalid_storage` for a record type of the tenant document on a `mapAll` table) is in `main`: one case with `rt_invoice` (`invoiceDoc`, as in `packages/config/test/typed-tables.test.ts`): the module's layer brings the type and passes both stores; the same type in the tenant document is refused.
- Tests never wait 60 s and never assert clock time: they move the job's due time or call the handler, as the tests of `totals.plan` and other delayed jobs do.
- `account: 'records'`, feature `core`: it repairs in **every** stage. A company that has not paid can still read, and jobs of that kind still store its customers' messages, so a hidden record must come back there too; it only brings back what was live. Write this into the decisions. A closed workspace: the runner passes it by and leaves the event undone; after a reopening `pnpm jobs:rebuild --tenant <id>` brings it (`docs/RUNBOOK.md`).
- Reuse `tenantAdmins(tenantId)` (`packages/server/src/tenant-admins.ts`) for who is told and `defineNotificationKind` for the kind. The event handler is an `onEvent('config.published', job)` like the six that exist; every job has its case (`packages/server/test/isolation-jobs/`).
- A new feature key goes into `packages/config/src/feature-keys.ts` and `features.ts`, at the end of both, in one order.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `twelve: storage 1 <case>` and `twelve: storage 2 <case>`, 11 each, as listed under "The matrix" and one per storage for the preview of a draft that adds a field to a module's type (the gate counts both files together)
- `way: <way>` 5, each refused with the sentence; `restore:` 4 (an old assignment that came back with the rows is not revived; not refused, the event carries `pinsBefore`; a record of the module kept over it: the layer comes back; no such record: nothing)
- `repair:` 8 (restricted, stopped after `planned`, `industry.finish` runs, the look runs again: repaired; a publish between two tries, which changes the active pack: repaired, and the pack chosen now stays; a pack that was not active leaves: the active one stays active; a module and the one it requires both left; a module whose requirement was only lowered; two layers in one version and one command; refused: the row, the notice and the report; a lowered module gets its version back)
- `stage:` 2 (restricted: repaired; closed: passed by, repaired after the rebuild)
- `look:` 11 (no pin left; no data; a record saved between count and lock; one saved just after the lock; a deleted one; a value of a pack's field; a limit reached; the layer already back; twice is once; a publish between the plan and the write of the first try: the second succeeds; the notice reaches admins only and names no record)
- `old words:` 2 (a draft opened before the change of the pack; saved after it)

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S11').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s11-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S11 verify exit $?"' > .tmp/tip8s11-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s11-verify.log | grep -q "^TIP8S11 verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s11-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S11.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F11-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S11:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- all named tests pass; nothing in existing tests of draft, preview, conversion and restore changed
- the job has its isolation case and `pnpm kpi:k1 --gate` passes
- the notice is in the catalogs in every language the neighbours have, and its feature key follows `docs/HOWTO.md` (new keys start off; the look itself runs without a key, since it protects data: write that down)
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Going back to a former industry as a page (TIP4); measuring over 1,000 histories (TIP8S18).
