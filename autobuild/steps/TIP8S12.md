# TIP8S12: Plan and apply with several targets

## Outcome

`upgrades.plan`, `upgrades.apply` and `applyUpgrade` take 1 to 10 targets that go into one version of the company, each composed for that company. One target works exactly as before.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.808
- `docs/contracts/configuration.md` 10.7; `packages/server-admin/test/contract/apply-upgrade.test.ts` (frozen)
- `packages/server-admin/src/config/upgrade.ts` whole; `packages/server-admin/src/procedures/upgrades.ts` whole
- `packages/api-contract-admin/src/contract.ts` 73 to 80, 390 to 520 (`pin`, `upgradeInput`, results, `upgrades`)
- `packages/config/src/{pins,diff}.ts`; `packages/config/src/server/layers.ts`
- `packages/server-admin/test/upgrades/{upgrades,upgrade-check}.test.ts`; `apps/admin/src/routes/upgrades/queries.ts` (who reads the answer today)

## Owns

`packages/server-admin/src/config/upgrade.ts`, `src/procedures/upgrades.ts`, the upgrade part of `packages/api-contract-admin/src/contract.ts`; `packages/server-admin/test/upgrades/several.test.ts`.

## Do not change

Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- Input: `{ tenantIds, target }` as today, or `{ tenantIds, targets }` with 1 to 10 pins of different templates; both or neither is refused (`targets`, `invalid_shape`). `applyUpgrade(tenantIds, target: Pin | readonly Pin[], actor, choices?, open?)`.
- **These targets only upgrade.** Adding a module or choosing a pack goes through `installLayers`, because roles hang on it; a target that this company does not pin is left out for that company when at least one other target applies, and is `not_pinned` when none does. The answer names what was left out (`skipped`). A target that is not newer is treated the same way with `not_newer`.
- Per company: `pinsAfter`, `layersOf` for the whole new list, `planLayers`, workflow checks, one `commitVersion`. The layers of a target are never fetched once for all companies.
- Unknown template versions refuse the whole call before any company is touched, all of them named at once. An `archived_at` template can still be upgraded where it is pinned.
- The answer keeps `from`, `to` (of the first target that applied) and gains `layers: { templateId, key, kind, from, to }[]`, `requires`, `widened`, `added` (empty here). `choices` stay per company and object id: an id is in one layer only.
- `rollbackUpgrade` undoes the whole version, several layers together; it meets `layer_has_data` through the store, though an upgrade alone never takes a pin away.
- Rights stay `upgrades.run`; no wider one. The audit row names all targets.
- Costs: 100 companies with 10 targets must not load a layer twice; count the statements in a test.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `several:` 12 (two modules in one version; A needs what B brings; the order of the targets does not matter; one target as list equals one as `target`; one not pinned here is skipped and named; none pinned: `not_pinned`; one not newer; `requires` broken: refused with both names, nothing written; 11 targets; the same template twice; an unknown version refuses the call; a choice on a merged page of the second layer)
- `per company:` 3 (two companies with different packs get different texts in the plan; a company without packs the neutral ones; statements counted)
- `undo:` 2 (both layers back; an own change published after it: `not_upgraded`)
- `input:` 4 (both members; neither; an empty list; no right)

## Working on this machine

- `pg_ctlcluster 16 main start` first. Your checks: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S12').checks)console.log(c.cmd||c)"`. Run them all before the full verify.
- Last of all one full verify, in the background, since it takes 50 to 60 minutes: `mkdir -p .tmp && rm -f .tmp/tip8s12-verify.log && nohup sh -c 'pnpm verify; echo "TIP8S12 verify exit $?"' > .tmp/tip8s12-verify.log 2>&1 &`. Wait with `timeout 540 sh -c 'until tail -n 1 .tmp/tip8s12-verify.log | grep -q "^TIP8S12 verify exit "; do sleep 10; done'`, again and again (one command may take ten minutes at most).
- **The machine is shared by the tests: while the full verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change after it needs a new one.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, one second full run at most, else the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S12.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F12-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S12:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; run this step's checks after a change and list each changed frozen file by its full path in the review report.

## Done when

- `several.test.ts` passes with the counts above
- `apply-upgrade.test.ts`, `upgrades.test.ts` and `upgrade-check.test.ts` pass with no line changed
- `node tools/checks/contract.mjs` passes
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Rollouts (TIP8S13); pages (TIP8S15).
