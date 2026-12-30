# TIP8S01: The contract first

## Outcome

The contract of module layers is written down before the code: the clauses of design section 6 in `docs/contracts/configuration.md` and `permissions.md`, the types and issue codes in `packages/config/src/contract.ts`, and **three frozen case suites** that later steps run against their functions. Nothing behaves differently yet: `PINS_MAX` stays 1.

How the frozen suites work (nothing in the tree is ever red, skipped or pending): a suite is a file of cases that takes the implementation as an argument. This step runs each case against a deliberately wrong implementation and proves that the case fails; the step that builds the function adds one small file that hands its function to the suite, and may not touch the suite.

Needs of a later part of TIP1: none; what is held in this branch (TIP1S01 to S07, S15, S16) is enough.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and "Requirements" Q48.803, 805, 806 and "Frozen clauses changed"
- `docs/design/part-48.md` lines 17 to 80 (D1 to D7), 278 to 334 (4.1, 4.2), 432 to 449 (section 6), 611 to 633 (10.3)
- `docs/contracts/configuration.md` 3.1, 3.3, 3.4, 3.7 (new), 7.5, 7.15, 7.16, 9.1, 9.3, 9.4, 10.1 to 10.8, section 12; `docs/contracts/permissions.md` 1.1
- `packages/config/src/contract.ts` lines 55 to 80, 539 to 649, 793 to 846; `packages/config/src/diff.ts` 217 to 410 (`rebaseDraftPatches`, `planUpgrade`), `kept-tags.ts` (clause 10.8)
- `packages/config/test/contract/upgrade.test.ts`, `upgrade-cases.json`, `helpers.ts` (how cases are written here)
- `packages/industry-packs/src/index.ts`, `types.ts`, `objects.ts`, `lists.ts` lines 1 to 75, `testing.ts` (`samplePack`)
- `docs/HOWTO.md`, "How to change a frozen contract"

## Owns

`docs/contracts/{configuration,permissions}.md`, `packages/config/src/contract.ts` (types, codes, constants), new `packages/config/test/contract/layers/{compose-cases,pins-cases,plan-cases}.ts` and `self.test.ts` there, `packages/config/package.json` with `pnpm-lock.yaml` and one line of `.dependency-cruiser.cjs` (`@erp/industry-packs` as a dependency of config, `fast-check` as a development one, both `workspace:`/`catalog:` as elsewhere), `tools/contract-frozen.json` (through `pnpm contract:record`), texts for the new codes in `packages/i18n/locales/{en,ar-XB}.json` if a test asks for one per code.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- Types, all in `contract.ts`: `LayerKind = 'base' | 'module' | 'pack'`; `ModuleFile` (the members of `module.json`, design 10.3); `LayerManifest = ModuleFile & { words: boolean }` for a module, `BaseManifest = { when: Record<string, string[]>; words: boolean }` for a base; `RawLayer extends ConfigLayer` with `kind`, `key`, `manifest: LayerManifest | BaseManifest | null`, `pack: IndustryPack | null`; `ComposedLayer = RawLayer`, whose `doc` is composed; `LayerRef = Pin & { kind, key, rank: number | null }`; `LayerTarget = { do: 'add' | 'upgrade'; layer: LayerRef } | { do: 'activate'; templateId: string }`; `LayersPlan extends UpgradePlan` with `targets`, `added: LayerRef[]`, `requires: { module, needs, version }[]`, `widened: string[]` (role ids). `from` and `to` of a `LayersPlan` are those of its first target; for an `add`, `from` is null, so give `LayersPlan` its own type of that member and leave `UpgradePlan` alone.
- Signatures the suites take: `ComposeLayers = (raw: readonly RawLayer[]) => ConfigLayer[]`; `PinsAfter = (pins: readonly LayerRef[], targets: readonly LayerTarget[]) => LayerRef[]`; `PinIssues = (next: readonly LayerRef[], before?: readonly LayerRef[]) => ConfigIssue[]`; `PlanLayers = (current: { layers: ComposedLayer[]; doc; draft? }, next: ComposedLayer[], targets: readonly LayerTarget[], choices?: UpgradeChoices) => LayersPlan`.
- New issue codes, each used by a clause: `invalid_order`, `two_bases`, `pin_removed`, `older_version`, `layer_has_data`, `requires`, `already_pinned`, `not_a_pack`. The codes of the manifest and of publishing are *not* configuration issues; TIP8S03 owns their list.
- `when` keys are the id of an object, the id of a block node, or, for one rule of a role, `<role id>:<type id>`; the value lists module keys that must **all** be there. **A base may carry `when`** (A48-52-6); the design's 3.1 says "a manifest only on a module": the clause says "on a module, and on a base for `when`; never on a pack".
- Clause 3.7 says in full: what "the document of a pin" is; the three steps in order; what each reads (the pins alone); a layer without words, `when` and `options`, and any layer in which nothing is replaced, is handed on as **the same object**; texts put in are not looked at again; the tenant document is never composed; composing has no error. The options of a field under `options`: the packs' entries, the active pack first, then the earlier packs from newest to oldest, retired classes included (a condition of a pack's field names them, and `stackIssues` refuses an option that is missing); then the options written in the module's own document that no pack named, which are the neutral ones; without a pack only these.
- Clause 7.15: `layer_has_data` is checked after `unknown_version` and `too_long` and before the caller's check. **A rollback that lowers a module or a pack** asks too: what the higher version has and the lower one lacks (record types, tables, fields, classes) counts as leaving; the base keeps today's behaviour, and the clause says so. The full question is asked for one published version: when another is published before the lock, the rollback starts again, three times at most, then `stale_base`. The event `config.published` of a tenant restore also carries `pinsBefore`, the pins that were published before the swap; the event of the stores keeps its shape. 7.16: `out_of_range` for more than 40, then `unknown_template_version`, then `two_bases`, `invalid_order`, then for an upgrade `pin_removed`, `older_version`, all at `pins`. A tenant with no pin at all, as today's fixtures have, stays valid; a list with a module or a pack needs exactly one base.
- A case is `{ title, run(impl): void, wrong: impl }`; `describe<Suite>(impl)` makes one `it(title)` per case. Titles begin with `compose: `, `pins: `, `pin issues: ` or `plan: `. `self.test.ts` proves for every case that `run(wrong)` throws an `AssertionError` (not another error) and that `run` of a hand-written correct answer passes where the case carries one. Whole answers are compared (`toEqual`, `toBe` for "same object"), inputs are deep-frozen.
- Cases to write. Compose (at least 24): each row of D3 on a two-module, one-pack stack; a base with `when` for a workflow and for one rule of a role, module there and not; a role's rules and a pack's field for a type that is not there; node of a page removed with its children, node order kept; two packs, a retired class; no pack; words in names, options and page settings, each form; a word with the text of another placeholder inside; same object where nothing changes; twice composed is once composed; order of input changes nothing in the documents. Pins (at least 16): add two modules, upgrade a third and activate the pack that is active now, in one call: the same pack stays active; add a pack that lies below, with `activate` of the present one; add a module between two ranks, add with the same rank by key, add a pack becomes the active one, activate, activate the active one, upgrade in place, two targets at once, each refusal. Pin issues (at least 7): sound, 41 pins, a template twice (`already_pinned`), two bases, a wrong order (rank, key, pack below a module), a pin gone, an older version. Plan (at least 17): a field tag the company relies on, kept over an upgrade of the second layer (10.8); the rows of 10.2 that exist when a module is added, two upgraded at once, B needs what A brings, `requires` broken with both names, a pack changed only in words lists only what changed, an override that keeps an old word is `kept`, a tombstone, an adopted type, `widened`, a draft.
- `planUpgrade`'s own tests and clauses about one target stay word for word where possible; say in 10.1 that it is the case of one layer and that its target is the composed one.
- `lifecycle.test.ts` has the case of two pins refused `out_of_range`; it stays until TIP8S06, which changes the store. Say so in the record line.
- Since the design was written `main` changed 7.3 (the turn, `lastFields`), 7.14 and 7.15 (`invalid_formula`, `type_changed`, `feature_off`), 10.4 and 10.7, and added 10.8 (tags kept). Write the new sentences into the text as it stands and take none of that out. Clause 4.2 already has the rule for tables on which every field is a column (T15D): a module layer may bring such a type, the tenant document may not.
- `.dependency-cruiser.cjs`: add `T('industry-packs')` to the entry `packages/config` (line 145). Its dependencies are a map by folder: a second `T(...)` for one folder replaces the first.
- 10.1 says that targets of all three kinds may stand in one plan: the repair of TIP8S11 adds what left, raises what was lowered and names the pack that is active now. How an install is taken up again is not a clause of these contracts; TIP8S09 holds it.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `fails when wrong: <title>` for every case (64: compose 24, pins 16, pin issues 7, plan 17)
- `types:` 3 (a `RawLayer` is a `ConfigLayer`; an `UpgradePlan` keeps its shape; every new code is in `CONFIG_ISSUE_CODES` once)

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S01').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s01-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S01 verify exit $?"' > .tmp/tip8s01-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s01-verify.log | grep -q "^TIP8S01 verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s01-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S01.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F01-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S01:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- `self.test.ts` passes with the counts above, nothing skipped; `tools/contract-pending.json` stays `[]`
- all other tests of `packages/config` pass unchanged; `PINS_MAX` is still 1
- each clause of "Frozen clauses changed" in the spec is written, and `node tools/checks/frozen.mjs` passes with one record line per changed file (clause and reason; the review is named by the reviewer)
- `node tools/checks/contract.mjs` passes
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Any function (`composeLayers`, `pinsAfter`, `pinIssues`, `planLayers`): TIP8S04, S06, S08. The schema of `module.json`: TIP8S03. The database: TIP8S02.

## Second attempt (30 December 2026)

- The work of the first attempt is in the working tree and complete by its report (a copy: `/tmp/claude-0/s/920865234557/scratchpad/s01-backup/report.md`). Do not write it again; look it over, then prove it.
- Main 79c123d8e2 was merged since. It repairs `revenue/deletion.test.ts` and `sites/door/review-order41.test.ts`. `docs/DECISIONS.md` holds both sides; dependencies are installed, databases migrated.
- What is missing is a whole `pnpm verify` with exit 0 on this tree, and the report. The findings and deviations of the first report go into the new one as far as they still hold.
