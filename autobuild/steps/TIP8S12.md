# TIP8S12: Plan and apply with several targets

## Outcome

`upgrades.plan`, `upgrades.apply` and `applyUpgrade` take 1 to 10 targets that go into one version of the company, each composed for that company. One target works exactly as before.

Needs of a later part of TIP1: none; what is held in this branch (TIP1S01 to S07, S15, S16) is enough.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.808
- `docs/contracts/configuration.md` 10.7; `packages/server-admin/test/contract/apply-upgrade.test.ts` (frozen)
- `packages/server-admin/src/config/upgrade.ts` whole; `packages/server-admin/src/procedures/upgrades.ts` whole
- `packages/api-contract-admin/src/contract.ts` 74 to 81, 405 to 539 (`pin`, `upgradeInput`, results, `upgrades`)
- `packages/config/src/{pins,diff}.ts`; `packages/config/src/server/layers.ts`
- `packages/server-admin/test/upgrades/{upgrades,upgrade-check}.test.ts`; `apps/admin/src/routes/upgrades/queries.ts` (who reads the answer today)

## Owns

`packages/server-admin/src/config/upgrade.ts`, `src/procedures/upgrades.ts`, the upgrade part and the pins of `tenants.get` in `packages/api-contract-admin/src/contract.ts` and the procedure that fills them; `packages/server-admin/test/upgrades/several.test.ts`.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- Input: `{ tenantIds, target }` as today, or `{ tenantIds, targets }` with 1 to 10 pins of different templates; both or neither is refused (`targets`, `invalid_shape`). `applyUpgrade(tenantIds, target: Pin | readonly Pin[], actor, choices?, open?)`.
- **These targets only upgrade.** Adding a module or choosing a pack goes through `installLayers`, because roles hang on it; a target that this company does not pin is left out for that company when at least one other target applies, and is `not_pinned` when none does. The answer names what was left out (`skipped`). A target that is not newer is treated the same way with `not_newer`.
- Per company: `pinsAfter`, `layersOf` for the whole new list, `planLayers`, workflow checks, one `commitVersion`. `planTenantUpgrade` (`packages/server-admin/src/config/upgrade.ts`) goes over to `planLayers` with both whole stacks here: with `planUpgrade` its list of changes and its issues still see the other layers as they were before the upgrade (TIP8-F05-1). **Before it, assignments of roles that this version brings live and that are not live now are taken off with `retireDeadAssignments`, asked again under the lock with `noDeadAssignments` (`packages/server/src/industry`, TIP8S09c), and named in the answer as `revoked`**, as at an install by staff; other places that hold such a role are named too. A module's first version, its undo and a later version would else hand an old assignment a role nobody judged. No role comes: no statement more. The layers of a target are never fetched once for all companies.
- Unknown template versions refuse the whole call before any company is touched, all of them named at once. An `archived_at` template can still be upgraded where it is pinned.
- The answer keeps `from`, `to` (of the first target that applied) and gains `layers: { templateId, key, kind, from, to }[]`, `requires`, `widened`, `added` (empty here). `choices` stay per company and object id: an id is in one layer only.
- `rollbackUpgrade` undoes the whole version, several layers together; it meets `layer_has_data` through the store, and that is not empty: an upgrade takes no pin away, but its undo **lowers** pins, and data in what the newer version brought refuses it (TIP8S07).
- Rights stay `upgrades.run`; no wider one. The audit row names all targets.
- Costs: 100 companies with 10 targets must not load a layer twice; count the statements in a test.
- `planTenantUpgrade` also answers `workflowIssues` and `fieldIssues` (`workflowUpgradeIssues`, `reusedFieldIssues`). With several targets both judge the whole new stack once. Since main 07ecfa14fa it answers `notices` too (`roleConditionNotices`, contract 10.7, "Beside the outcome"): made once from the same two whole stacks, for a list as for one target, and never for a write that is refused; one case of `several:` has one. The functions stand in `packages/server/src/workflows/upgrade-check.ts`, and `@erp/server-admin/config` exports them again.
- The rule rows of the assistant (`tools/checks/assistant-actions.mjs`) cover `packages/api-contract` only; staff procedures need none.
- For the page of TIP8S15: each entry of `config.pins` of `tenants.get` (`tenantDetailSchema`, line 73) also has `kind`, `name`, `active` (the active pack) and `latestVersion`, in the order they lie.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `several:` 12 (two modules in one version; A needs what B brings; the order of the targets does not matter; one target as list equals one as `target`; one not pinned here is skipped and named; none pinned: `not_pinned`; one not newer; `requires` broken: refused with both names, nothing written; 11 targets; the same template twice; an unknown version refuses the call; a choice on a merged page of the second layer)
- `per company:` 3 (two companies with different packs get different texts in the plan; a company without packs the neutral ones; statements counted)
- `revived:` 2 (version 2 brings a role, it is given, undone, then version 3: the old assignment is off and named; a company without such a row: no statement more)
- `undo:` 3 (both layers back; an own change published after it: `not_upgraded`; a record in a type the upgrade brought: refused with the sentence)
- `tenant pins:` 3 (kind, name, active pack and newest version; an archived layer; a company with the base alone)
- `new admins role:` 1 (two modules, one with a new `for: "admins"` role: the admins have it after the job of TIP8S10)
- `input:` 4 (both members; neither; an empty list; no right)

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S12').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s12-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S12 verify exit $?"' > .tmp/tip8s12-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s12-verify.log | grep -q "^TIP8S12 verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s12-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S12.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F12-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S12:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- `several.test.ts` passes with the counts above
- `apply-upgrade.test.ts`, `upgrades.test.ts` and `upgrade-check.test.ts` pass with no line changed
- `node tools/checks/contract.mjs` passes
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Rollouts (TIP8S13); pages (TIP8S15).
