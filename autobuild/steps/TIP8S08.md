# TIP8S08: One plan for all changes of pins

## Outcome

`pinsAfter` and `planLayers` answer for any set of targets (add, upgrade, activate) what a company gets, keeps and lacks; `planUpgrade` is the case of one layer, and its frozen tests pass unchanged.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.806
- `docs/contracts/configuration.md` section 10; `packages/config/test/contract/layers/{pins-cases,plan-cases}.ts`, `upgrade.test.ts`, `upgrade-cases.json` (all frozen)
- `docs/design/part-48.md` lines 77 to 79 (D6, D7), 327 (`planLayers`)
- `packages/config/src/diff.ts` whole; `ops.ts` 40 to 90 (`liveBelow`), 356 to 420; `merge.ts` (`rewritePatch`); `role-compare.ts`; `delegation-check.ts` 45 to 110
- `packages/config/src/{pins,compose}.ts`; `packages/server-admin/src/config/upgrade.ts` 95 to 260
- `packages/records/src/model` for `invalid_storage` and `invalid_column` (where `stackIssues` gets them)

## Owns

`packages/config/src/diff.ts`, `pins.ts` (`pinsAfter`), `index.ts`; `packages/config/test/contract/layers/{pins,plan}.test.ts`; `packages/config/test/layers/plan.test.ts`.

## Do not change

Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- `pinsAfter(pins, targets)`: pure; a refused target throws `ConfigFormatError` with an issue at `targets[<i>]`: `not_pinned` (upgrade), `not_newer`, `already_pinned` (add), `not_a_pack` (activate of a base or a module). The answer is in the order of D1, whatever the order of the targets. An added pack becomes the active one; an `add` and an `activate` together end with the activated one last. A base is never added to a company that has one (`two_bases`).
- `planLayers(current, next, targets, choices?)`: both stacks composed by `layersOf` for this company's own pins (the caller's work; it never sees a raw layer). Compare what is live **below** the company's document in both stacks by the rows of 10.2, with the same code that `planUpgrade` uses: take its inside out into one function over two whole stacks; do not write the rows twice. `planUpgrade(current, target, choices)` = that function with one layer replaced; every member of its answer stays, deep-equal.
- `base.layer` of a rebased patch and of an adopted entry is the layer the object comes from, not the first target.
- `requires`: for every module of the new stack each entry of its manifest that is missing or older, as `{ module, needs, version }`, and one issue per entry at `pins.<module key>`, code `requires`, `message` with both names. All targets count at once, so A may need what B brings in the same plan.
- `widened`: the ids of roles that are live before and after and allow more after (rules, tags, `via`, conditions). Use `roleDefChanged` and what `covers` offers; a role whose rules only name a type that is new now counts as widened too, with the plan saying so. When it cannot be decided, it is widened.
- Kept old words: an item `kept`/`overridden` where the layer's text changed by a word is in the list like any other; nothing new in its shape.
- An object that the company adopted earlier (`needed`) and that lives on a `mapAll` table is an **issue in words** (`invalid_storage` at the object, `message` names the type), never a throw. T15D's registry of such tables is not in this tree: the case uses `rt_sample` and what `stackIssues` says today; name in the report what cannot be shown here.
- At most 100 formulas per record type: `stackIssues` of the new stack says `too_many_formulas`; a case with a pack whose fields bring the 101st `showWhen` proves that the plan carries it.
- Callers that exist (`applyUpgrade`, `upgrades.plan`, rollout plan) hand a composed target since TIP8S05; they do not change here.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- every title of the frozen pins suite (14) and plan suite (16)
- `one layer:` 1 (property, 200 runs: `planLayers` with one upgrade and `planUpgrade` give the same members, on stacks from the case files and the samples)
- `whole plan:` in `test/layers/plan.test.ts` 9 (a change of industry lists exactly texts, options and the pack's fields; going back to the former pack restores every text; an own page survives both; an own field on a module's type survives an upgrade; an adopted type on a typed table is an issue in words; 101 formulas; `requires` with two modules at once; a widened role; a role that only lost rights is not widened)
- `patch on a module:` 3 (a patch over a module's page is merged at its upgrade; its `base.layer` is the module; a tombstone stays)

## Working on this machine

- `pg_ctlcluster 16 main start` first. Your checks: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S08').checks)console.log(c.cmd||c)"`. Run them all before the full verify.
- Last of all one full verify, in the background, since it takes 50 to 60 minutes: `mkdir -p .tmp && rm -f .tmp/tip8s08-verify.log && nohup sh -c 'pnpm verify; echo "TIP8S08 verify exit $?"' > .tmp/tip8s08-verify.log 2>&1 &`. Wait with `timeout 540 sh -c 'until tail -n 1 .tmp/tip8s08-verify.log | grep -q "^TIP8S08 verify exit "; do sleep 10; done'`, again and again (one command may take ten minutes at most).
- **The machine is shared by the tests: while the full verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change after it needs a new one.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, one second full run at most, else the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S08.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F08-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S08:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; run this step's checks after a change and list each changed frozen file by its full path in the review report.

## Done when

- both frozen suites pass, unchanged, and `upgrade.test.ts` and `apply-upgrade.test.ts` pass with no line changed
- the rows of 10.2 stand in the code once (the report names the function and the lines that went)
- `packages/config` passes as a whole
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Writing anything (TIP8S09, S12); the list of targets in procedures (TIP8S12); a page for a plan (TIP8S15).
