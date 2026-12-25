# TIP8S11: Every way with 12 layers, and the later look after a rollback

## Outcome

Everything that can be done with a company's configuration works with 12 layers in both storages, and a record saved in the same moment as a rollback is found 60 seconds later: the job `industry.look` puts the layer back and tells the admins. This step is also outline step S07.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.805
- `docs/design/part-48.md` lines 41 to 54 (D2), the paragraph "Jobs" of 4.4 (before line 395)
- `packages/config/src/server/{layer-data,convert,store,loader}.ts`; `packages/config/test/server/{convert.test.ts,convert-support.ts}`; `packages/config/fixtures/convert/`
- `packages/server-admin/src/restore/swap.ts` 255 to 345 (`republishConfig`: writes a version with source `rollback` by itself) and 555 to 580 (its event); `packages/server-admin/test/restore/{swap.test.ts,support.ts}`
- `packages/server-admin/src/config/upgrade.ts` 285 to 340 (`rollbackUpgrade`); `packages/server-admin/src/fleet/rollouts/control.ts` (`rollbackRollout`); `packages/server-admin/src/procedures/tenant-config.ts` 160 to 175; `packages/server/src/procedures/builder.ts` 415 to 440
- `packages/server/src/jobs/totals-plan.ts` (a job on `config.published`); `jobEvent` with `runAt` in `packages/jobs/src`; `packages/server/src/notifications/kinds.ts`, `packages/server/src/experiments/staff-read.ts` (telling the admins); `docs/HOWTO.md`, feature key and job
- `packages/server/src/industry/` (TIP8S09)

## Owns

New `packages/server/src/industry/look.ts`, its line in `jobs/index.ts`, the notice (kind and texts in `packages/server/src/notifications/`), repairs in the config stores that the matrix finds; tests `packages/config/test/layers/twelve.test.ts`, `packages/server/test/industry/{look,ways}.test.ts`, `packages/server-admin/test/layers/ways.test.ts`; the job's isolation input. The rows that K1 and K2 write into `docs/KPI_LOG.md` and `autobuild/kpi.json`.

## Do not change

Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- **The matrix**, 12 layers (a base, ten small modules made in the test, one pack) and an own document with patches over a module's page, in both storages: draft (open, edit, conflict, discard), preview, publish, upgrade of one layer with an open draft, rollback without data, conversion from storage 1 to 2 and back, a tenant restore. After each: `config.resolved` equals what composing the pins of that version gives, no word placeholder shown, own entries unchanged.
- A change of the pack raises `draft_rev`: an editor who saves with the old number gets `CONFLICT` and never saves old words as their own.
- **Ways of rolling back**: the builder, a staff member in the tenant's configuration, `upgrades.rollback`, a rollout's rollback, a repeated `commandId`. Each meets `layer_has_data`. A tenant restore goes round `rollback` on purpose (it brings the records of that moment too): it is not refused, but its event is looked at like the others.
- `industry.look`: handler of `config.published` with source `rollback` (and only that). It reads the pins of that version and of the one before, both unchangeable; no pin left: nothing is started. Else the job runs 60 s later (`runAt`), for the company, with the version in its payload and once per version. It asks the full questions again, deleted rows too, in reads of its own. Data and the layer still not pinned: `installLayers({ by: { system: 'repair' }, add: [the pin that left], commandId: 'repair:<version>' })`, so twice is once; then the notice to the admins with the layer's name. No data, or the layer is back: nothing.
- An own document that lost entries by the rollback is not repaired: the layer comes back, the version's own document stays the one rolled back to.
- A look that runs into the limit of its read counts as "has data": the layer comes back. Better one module too many than a hidden record.
- The company without any module pays nothing: the handler ends before a query to the records.
- T15D's rule (`invalid_storage` for a record type of the tenant document on a `mapAll` table) is not in this tree; the case uses `rt_sample`: the module's layer brings the typed table and passes, the same type in the tenant document is judged as today. Say in the report what T15D's branch still has to show after the merge.
- Tests never wait 60 s and never assert clock time: they move the job's due time or call the handler, as the tests of `totals.plan` and other delayed jobs do.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `twelve: storage 1 <case>` and `twelve: storage 2 <case>`, 11 each, as listed under "The matrix" and one per storage for the preview of a draft that adds a field to a module's type
- `way: <way>` 5, each refused with the sentence; `restore:` 1 (not refused, looked at)
- `look:` 11 (no pin left; no data; a record saved between count and lock; one saved just after the lock; a deleted one; a value of a pack's field; a limit reached; the layer already back; twice is once; a publish in between; the notice reaches admins only and names no record)
- `old words:` 2 (a draft opened before the change of the pack; saved after it)

## Working on this machine

- `pg_ctlcluster 16 main start` first. Your checks: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S11').checks)console.log(c.cmd||c)"`. Run them all before the full verify.
- Last of all one full verify, in the background, since it takes 50 to 60 minutes: `mkdir -p .tmp && rm -f .tmp/tip8s11-verify.log && nohup sh -c 'pnpm verify; echo "TIP8S11 verify exit $?"' > .tmp/tip8s11-verify.log 2>&1 &`. Wait with `timeout 540 sh -c 'until tail -n 1 .tmp/tip8s11-verify.log | grep -q "^TIP8S11 verify exit "; do sleep 10; done'`, again and again (one command may take ten minutes at most).
- **The machine is shared by the tests: while the full verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change after it needs a new one.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, one second full run at most, else the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S11.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F11-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S11:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; run this step's checks after a change and list each changed frozen file by its full path in the review report.

## Done when

- all named tests pass; nothing in existing tests of draft, preview, conversion and restore changed
- the job has its isolation case and `pnpm kpi:k1 --gate` passes
- the notice is in the catalogs in every language the neighbours have, and its feature key follows `docs/HOWTO.md` (new keys start off; the look itself runs without a key, since it protects data: write that down)
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Going back to a former industry as a page (TIP4); measuring over 1,000 histories (TIP8S18).
