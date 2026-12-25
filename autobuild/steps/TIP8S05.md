# TIP8S05: One door for the text of a layer

## Outcome

`layersOf(pins)` loads all layers of a company in one call, composes them and keeps the result in memory; every other reader of raw template text goes through it, and the check `one-layer-door` refuses a new one. For a company with one base nothing changes: the same objects, no query more.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.804
- `docs/design/part-48.md` lines 55 to 64 (D3), 326 (`layersOf`); `docs/contracts/configuration.md` 3.7 and the deviation on §7.10
- `packages/config/src/compose.ts`; `packages/config/src/server/tenant-store.ts` lines 100 to 200 (`layerCache`, `layerOf`, `layersOf`, `issuesOf`), 775 to 785, 861; `object-store.ts` 60 to 75, 680 to 700; `loader.ts` 100 to 150, 230 to 330 (the memory of resolved configurations: 500 entries, how it drops the oldest)
- the readers to move: `packages/server-admin/src/config/upgrade.ts` 60 to 130 and 253; `packages/server-admin/src/procedures/upgrades.ts` 85 to 125; `packages/server-admin/src/fleet/rollouts/plan.ts` around 613; `packages/server-admin/src/restore/roles.ts` around 37; `packages/server/src/packs/schema.ts`; `tools/records/index-fill.ts` 59; `tools/records/backfill-links.ts` 77; `tools/search/backfill.ts` 58; `tools/perf/fleet-seed.ts` 149. `tools/rehearse/overrides.ts` and `packages/server/src/connectors/uses.ts` use `layersOf` already
- `tools/checks/rollup-importers.mjs` with its folder in `tools/checks/fixtures/` and its line in `tools/checks/index.json` (the pattern of a check); `docs/HOWTO.md`, adding a check

## Owns

New `packages/config/src/server/layers.ts` (loading, memory), the lines of `tenant-store.ts`, `object-store.ts`, `index.ts` there; the readers named above; new `tools/checks/one-layer-door.mjs` with fixtures and its line in `tools/checks/index.json`; `packages/config/test/server/layers.test.ts`, `packages/config/test/layers/publish.ts` (test helper: publishes a `RawLayer` in the test database).

## Do not change

Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- `layersOf(pins, options?: { role?: 'client' | 'admin' }): Promise<ComposedLayer[]>` in the order of the pins; it throws as today when a version is missing. `rawLayersOf(pins)` and `layerRefsOf(pins)` for the stores. All raw layers of one call that memory lacks come in **one** `layer_versions` call; a published version never changes, so a raw layer is kept for the life of the process, but in a memory with a limit too.
- Memory of composed layers: 500, the one used longest ago goes first. The key is made of the layer's template and version, and, only when the layer has them: words → the active pack **and its version**; `options` → all packs with versions, in order; `when`, a role's rule for a foreign type, or a pack's field → the sorted set of module keys **and the set of record types that are there** (a later version of a module may bring a type: a key with the modules alone would be wrong; name this in the decisions). The key has no tenant, because the content has none.
- Two calls at the same moment for one missing layer make one query. A failed load is not kept. What is handed out is deep-frozen or proven never changed by its readers: look at how `effectiveConfig` and `rebaseDraft` treat it, and choose the one that costs nothing per request.
- The admin role stays the admin role: callers that used `platformApi('admin')` pass `role: 'admin'`. `planTenantUpgrade`'s option `layerOfPin` goes when no caller needs it; its frozen tests stay as they are.
- A plan for one target replaces that pin in the company's list and composes the **whole new list**; the rollout planner did it once for all companies and now does it per company, cheap through the memory.
- `publishedSchemaIn` must not open a second connection of the tenant's database while a lock is held; `layersOf` reads the platform database only. Keep the comment at its head true.
- The check reads `packages`, `apps`, `tools`, `e2e` without test folders and refuses `template_version(`, `layer_versions(` and `latest_layer(` everywhere but in an allow list inside the check: `packages/db/**`, `layers.ts`, and the callers of `latest_template` by key at provisioning if they read no document. Fixtures: one good root, one with a new reader, one with the call hidden behind a line break.
- `rule 14`: a small memory with a limit exists in `loader.ts`; use or share it before writing or installing another.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `memory:` 9 (same pins twice: no query and the same objects; two companies share; another pack version: another text; another active pack; a module added changes only layers with `when`; a module's new version brings a type; 501 layers keep 500 and drop the oldest; two calls at once: one query; a failed load is asked again)
- `one call:` 2 (12 layers: one statement; a missing version throws with its name)
- `untouched:` 3 (a company with `crm` alone: the raw object itself; no statement more than before; its `config.resolved` deep-equal before and after)
- `random pins:` 1 (200 random pin lists over the samples and two packs: with a warm memory the same as with an empty one)
- `reader:` 5 (upgrade plan, `upgrades.plan`, rollout plan, country packs' schema with the options of a class, restore's roles: composed text)

## Working on this machine

- `pg_ctlcluster 16 main start` first. Your checks: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S05').checks)console.log(c.cmd||c)"`. Run them all before the full verify.
- Last of all one full verify, in the background, since it takes 50 to 60 minutes: `mkdir -p .tmp && rm -f .tmp/tip8s05-verify.log && nohup sh -c 'pnpm verify; echo "TIP8S05 verify exit $?"' > .tmp/tip8s05-verify.log 2>&1 &`. Wait with `timeout 540 sh -c 'until tail -n 1 .tmp/tip8s05-verify.log | grep -q "^TIP8S05 verify exit "; do sleep 10; done'`, again and again (one command may take ten minutes at most).
- **The machine is shared by the tests: while the full verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change after it needs a new one.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, one second full run at most, else the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S05.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F05-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S05:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; run this step's checks after a change and list each changed frozen file by its full path in the review report.

## Done when

- `packages/config/test/server/layers.test.ts` and the changed readers' tests pass with the counts above
- `node tools/checks/one-layer-door.mjs` passes on the tree, and `pnpm check:selftest` covers its fixtures
- `grep -rn "template_version(" packages apps tools` finds no caller outside the allow list
- the tests of upgrades, rollouts, restore and the tools' own tests pass unchanged
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- More than one pin in a store (TIP8S06): tests here call `layersOf` with lists. Several targets (TIP8S12, S13).
