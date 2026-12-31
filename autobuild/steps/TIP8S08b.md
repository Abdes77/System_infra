# TIP8S08b: One plan for all changes of pins

## Outcome

`pinsAfter` and `planLayers` answer for any set of targets (add, upgrade, activate) what a company gets, keeps and lacks; `planUpgrade` is the case of one layer, and its frozen tests pass unchanged.

Needs of a later part of TIP1: none; what is held in this branch (TIP1S01 to S07, S15, S16) is enough.

## What is there already

This step takes the place of TIP8S08. That one was built and all its own tests passed, but its brief protected the two text catalogs, and `apps/admin/test/wave.test.tsx` ("has words for every kind of issue of a configuration", in `main` since TUI19) is red until each of the eight issue codes of TIP8S01 has a text for the staff. The whole work stands in `autobuild/steps/TIP8S08b.work.patch`; the report of the former step is `autobuild/reports/TIP8S08.md`. **Begin with `git apply autobuild/steps/TIP8S08b.work.patch`, read every hunk against this brief as your own work, and correct what is wrong.** Then add the eight texts (below), run the step's tests, and make the whole verify. Main ac70546eec was merged since.

The eight texts stand in `packages/i18n/locales/en.json` in the group `wave.issue` of the staff catalog, beside its `too_many_formulas`:

| Code | Text |
| --- | --- |
| `invalid_order` | The layers are not in the right order. |
| `two_bases` | There is more than one base. |
| `already_pinned` | The customer already has this layer. |
| `not_a_pack` | Only a pack can be made the active one. |
| `pin_removed` | A layer the customer has would be taken away. |
| `older_version` | A layer would go back to an older version. |
| `layer_has_data` | A layer that would go still holds data. |
| `requires` | A module needs another module that is missing or too old. |

`ar-XB.json` is written by `pnpm i18n:test-language`, never by hand. Where another word is used for the same thing in that group, use the group's word and say so in the report. No other text changes.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.806
- `docs/contracts/configuration.md` section 10; `packages/config/test/contract/layers/{pins-cases,plan-cases}.ts`, `upgrade.test.ts`, `upgrade-cases.json` (all frozen)
- `docs/design/part-48.md` lines 77 to 79 (D6, D7), 327 (`planLayers`)
- `packages/config/src/diff.ts` whole (410 lines; `rewrittenDoc`, `rebaseDraftPatches`, `planUpgrade`); `kept-tags.ts`; `ops.ts` 40 to 90 (`liveBelow`), 356 to 388; `merge.ts` (`rewritePatch`); `role-compare.ts`; `delegation-check.ts` 50 to 115
- `packages/config/src/{pins,compose}.ts`; `packages/server-admin/src/config/upgrade.ts` 98 to 285
- `packages/records/src/model` for `invalid_storage` and `invalid_column` (where `stackIssues` gets them)

## Owns

`packages/config/src/diff.ts`, `pins.ts` (`pinsAfter`), `index.ts`; `packages/config/test/contract/layers/{pins,plan}.test.ts`; `packages/config/test/layers/plan.test.ts`; `packages/config/src/widened-roles.ts`; the one word `export` before `changedConditions` in `packages/config/src/delegation-check.ts`; `tools/contract-frozen.json` (by `pnpm contract:record`); `packages/i18n/locales/{en,ar-XB}.json` for the eight texts alone.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- `pinsAfter(pins, targets)`: pure; a refused target throws `ConfigFormatError` with an issue at `targets[<i>]`: `not_pinned` (upgrade), `not_newer`, `already_pinned` (add), `not_a_pack` (activate of a base or a module). The answer is in the order of D1, whatever the order of the targets. An added pack becomes the active one; an `add` and an `activate` together end with the activated one last. A base is never added to a company that has one (`two_bases`).
- `planLayers(current, next, targets, choices?)`: both stacks composed by `layersOf` for this company's own pins (the caller's work; it never sees a raw layer). Compare what is live **below** the company's document in both stacks by the rows of 10.2, with the same code that `planUpgrade` uses: take its inside out into one function over two whole stacks; do not write the rows twice. `planUpgrade(current, target, choices)` = that function with one layer replaced; every member of its answer stays, deep-equal. It replaces one layer among the others as they are handed to it, so with several pins it does not see what a new version changes in the text of the others (`when`, TIP8-F05-1): say so in the comment at its head, and that whoever has several pins uses `planLayers` with both whole stacks. A case holds the difference: a module's new version brings a type, and a page of a pack with `when` for it is in the plan of `planLayers`.
- `base.layer` of a rebased patch and of an adopted entry is the layer the object comes from, not the first target.
- `requires`: for every module of the new stack each entry of its manifest that is missing or older, as `{ module, needs, version }`, and one issue per module at `pins.<module key>`, code `requires`, whose `message` names the module and all it lacks (section 4 of the contract: each pair of path and code once; the member lists each entry). All targets count at once, so A may need what B brings in the same plan.
- `widened`: the ids of roles that are live before and after and allow more after (rules, tags, `via`, conditions). Use `roleDefChanged` and what `covers` offers; a role whose rules only name a type that is new now counts as widened too, with the plan saying so. When it cannot be decided, it is widened.
- Kept old words: an item `kept`/`overridden` where the layer's text changed by a word is in the list like any other; nothing new in its shape.
- An object that the company adopted earlier (`needed`) and that lives on a `mapAll` table is an **issue in words** (`invalid_storage` at the object, `message` names the type), never a throw. The registry is `packages/records/src/model/typed-tables.ts`, the rule `onTemplateTable` in `packages/config/src/format/stack.ts`; the case uses `rt_invoice` with `invoiceDoc` as `packages/config/test/typed-tables.test.ts` does.
- At most 100 formulas per record type: `stackIssues` of the new stack says `too_many_formulas`; a case with a pack whose fields bring the 101st `showWhen` proves that the plan carries it.
- Callers that exist (`applyUpgrade`, `upgrades.plan`, rollout plan) hand a composed target since TIP8S05; they do not change here.
- Clause 10.8 (`keepTags`, `lostTags`, `tagsTenantRulesName` in `kept-tags.ts`) belongs to the rows of 10.2 and already compares whole stacks through `liveBelow`: call it once over the two stacks, never once per target.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- every title of the frozen pins suite (16) and plan suite (17)
- `one layer:` 1 (property, 200 runs: `planLayers` with one upgrade and `planUpgrade` give the same members, on stacks from the case files and the samples)
- `whole plan:` in `test/layers/plan.test.ts` 9 (a change of industry lists exactly texts, options and the pack's fields; going back to the former pack restores every text; an own page survives both; an own field on a module's type survives an upgrade; an adopted type on a typed table is an issue in words; 101 formulas; `requires` with two modules at once; a widened role; a role that only lost rights is not widened)
- `has words for every kind of issue of a configuration` in `apps/admin/test/wave.test.tsx`, unchanged
- `patch on a module:` 3 (a patch over a module's page is merged at its upgrade; its `base.layer` is the module; a tombstone stays)

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S08b').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s08b-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S08b verify exit $?"' > .tmp/tip8s08b-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s08b-verify.log | grep -q "^TIP8S08b verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s08b-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S08b.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F08-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S08b:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- both frozen suites pass, unchanged, and `upgrade.test.ts` and `apply-upgrade.test.ts` pass with no line changed
- the rows of 10.2 stand in the code once (the report names the function and the lines that went)
- `packages/config`, `packages/i18n` and `apps/admin/test/wave.test.tsx` pass as a whole
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Writing anything (TIP8S09, S12); the list of targets in procedures (TIP8S12); a page for a plan (TIP8S15).
