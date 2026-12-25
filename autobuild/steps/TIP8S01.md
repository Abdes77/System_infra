# TIP8S01: The contract first

## Outcome

The contract of module layers is written down before the code: the clauses of design section 6 in `docs/contracts/configuration.md` and `permissions.md`, the types and issue codes in `packages/config/src/contract.ts`, and **three frozen case suites** that later steps run against their functions. Nothing behaves differently yet: `PINS_MAX` stays 1.

How the frozen suites work (nothing in the tree is ever red, skipped or pending): a suite is a file of cases that takes the implementation as an argument. This step runs each case against a deliberately wrong implementation and proves that the case fails; the step that builds the function adds one small file that hands its function to the suite, and may not touch the suite.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and "Requirements" Q48.803, 805, 806 and "Frozen clauses changed"
- `docs/design/part-48.md` lines 17 to 80 (D1 to D7), 278 to 334 (4.1, 4.2), 432 to 449 (section 6), 611 to 633 (10.3)
- `docs/contracts/configuration.md` 3.1, 3.3, 3.4, 3.7 (new), 7.5, 7.15, 7.16, 9.1, 9.3, 9.4, 10.1 to 10.7, section 12; `docs/contracts/permissions.md` 1.1
- `packages/config/src/contract.ts` lines 55 to 80, 535 to 645, 789 to 842; `packages/config/src/diff.ts` 195 to 335 (`planUpgrade`)
- `packages/config/test/contract/upgrade.test.ts`, `upgrade-cases.json`, `helpers.ts` (how cases are written here)
- `packages/industry-packs/src/index.ts`, `types.ts`, `objects.ts`, `lists.ts` lines 1 to 75, `testing.ts` (`samplePack`)
- `docs/HOWTO.md`, "How to change a frozen contract"

## Owns

`docs/contracts/{configuration,permissions}.md`, `packages/config/src/contract.ts` (types, codes, constants), new `packages/config/test/contract/layers/{compose-cases,pins-cases,plan-cases}.ts` and `self.test.ts` there, `packages/config/package.json` with `pnpm-lock.yaml` and one line of `.dependency-cruiser.cjs` (`@erp/industry-packs` as a dependency of config, `fast-check` as a development one, both `workspace:`/`catalog:` as elsewhere), `tools/contract-frozen.json` (through `pnpm contract:record`), texts for the new codes in `packages/i18n/locales/{en,ar-XB}.json` if a test asks for one per code.

## Do not change

Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- Types, all in `contract.ts`: `LayerKind = 'base' | 'module' | 'pack'`; `ModuleFile` (the members of `module.json`, design 10.3); `LayerManifest = ModuleFile & { words: boolean }` for a module, `BaseManifest = { when: Record<string, string[]>; words: boolean }` for a base; `RawLayer extends ConfigLayer` with `kind`, `key`, `manifest: LayerManifest | BaseManifest | null`, `pack: IndustryPack | null`; `ComposedLayer = RawLayer`, whose `doc` is composed; `LayerRef = Pin & { kind, key, rank: number | null }`; `LayerTarget = { do: 'add' | 'upgrade'; layer: LayerRef } | { do: 'activate'; templateId: string }`; `LayersPlan extends UpgradePlan` with `targets`, `added: LayerRef[]`, `requires: { module, needs, version }[]`, `widened: string[]` (role ids). `from` and `to` of a `LayersPlan` are those of its first target; for an `add`, `from` is null, so give `LayersPlan` its own type of that member and leave `UpgradePlan` alone.
- Signatures the suites take: `ComposeLayers = (raw: readonly RawLayer[]) => ConfigLayer[]`; `PinsAfter = (pins: readonly LayerRef[], targets: readonly LayerTarget[]) => LayerRef[]`; `PinIssues = (next: readonly LayerRef[], before?: readonly LayerRef[]) => ConfigIssue[]`; `PlanLayers = (current: { layers: ComposedLayer[]; doc; draft? }, next: ComposedLayer[], targets: readonly LayerTarget[], choices?: UpgradeChoices) => LayersPlan`.
- New issue codes, each used by a clause: `invalid_order`, `two_bases`, `pin_removed`, `older_version`, `layer_has_data`, `requires`, `already_pinned`, `not_a_pack`. The codes of the manifest and of publishing are *not* configuration issues; TIP8S03 owns their list.
- `when` keys are the id of an object, the id of a block node, or, for one rule of a role, `<role id>:<type id>`; the value lists module keys that must **all** be there. **A base may carry `when`** (A48-52-6); the design's 3.1 says "a manifest only on a module": the clause says "on a module, and on a base for `when`; never on a pack".
- Clause 3.7 says in full: what "the document of a pin" is; the three steps in order; what each reads (the pins alone); a layer without words, `when` and `options`, and any layer in which nothing is replaced, is handed on as **the same object**; texts put in are not looked at again; the tenant document is never composed; composing has no error. The options of a field under `options`: the packs' entries, the active pack first, then the earlier packs from newest to oldest, retired classes included (a condition of a pack's field names them, and `stackIssues` refuses an option that is missing); then the options written in the module's own document that no pack named, which are the neutral ones; without a pack only these.
- Clause 7.15: `layer_has_data` is checked after `unknown_version` and `too_long` and before the caller's check. 7.16: `out_of_range` for more than 40, then `unknown_template_version`, then `two_bases`, `invalid_order`, then for an upgrade `pin_removed`, `older_version`, all at `pins`. A tenant with no pin at all, as today's fixtures have, stays valid; a list with a module or a pack needs exactly one base.
- A case is `{ title, run(impl): void, wrong: impl }`; `describe<Suite>(impl)` makes one `it(title)` per case. Titles begin with `compose: `, `pins: `, `pin issues: ` or `plan: `. `self.test.ts` proves for every case that `run(wrong)` throws an `AssertionError` (not another error) and that `run` of a hand-written correct answer passes where the case carries one. Whole answers are compared (`toEqual`, `toBe` for "same object"), inputs are deep-frozen.
- Cases to write. Compose (at least 24): each row of D3 on a two-module, one-pack stack; a base with `when` for a workflow and for one rule of a role, module there and not; a role's rules and a pack's field for a type that is not there; node of a page removed with its children, node order kept; two packs, a retired class; no pack; words in names, options and page settings, each form; a word with the text of another placeholder inside; same object where nothing changes; twice composed is once composed; order of input changes nothing in the documents. Pins (at least 14): add a module between two ranks, add with the same rank by key, add a pack becomes the active one, activate, activate the active one, upgrade in place, two targets at once, each refusal. Pin issues (at least 7): sound, 41 pins, a template twice (`already_pinned`), two bases, a wrong order (rank, key, pack below a module), a pin gone, an older version. Plan (at least 16): the rows of 10.2 that exist when a module is added, two upgraded at once, B needs what A brings, `requires` broken with both names, a pack changed only in words lists only what changed, an override that keeps an old word is `kept`, a tombstone, an adopted type, `widened`, a draft.
- `planUpgrade`'s own tests and clauses about one target stay word for word where possible; say in 10.1 that it is the case of one layer and that its target is the composed one.
- `lifecycle.test.ts` has the case of two pins refused `out_of_range`; it stays until TIP8S06, which changes the store. Say so in the record line.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `fails when wrong: <title>` for every case (61: compose 24, pins 14, pin issues 7, plan 16)
- `types:` 3 (a `RawLayer` is a `ConfigLayer`; an `UpgradePlan` keeps its shape; every new code is in `CONFIG_ISSUE_CODES` once)

## Working on this machine

- `pg_ctlcluster 16 main start` first. Your checks: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S01').checks)console.log(c.cmd||c)"`. Run them all before the full verify.
- Last of all one full verify, in the background, since it takes 50 to 60 minutes: `mkdir -p .tmp && rm -f .tmp/tip8s01-verify.log && nohup sh -c 'pnpm verify; echo "TIP8S01 verify exit $?"' > .tmp/tip8s01-verify.log 2>&1 &`. Wait with `timeout 540 sh -c 'until tail -n 1 .tmp/tip8s01-verify.log | grep -q "^TIP8S01 verify exit "; do sleep 10; done'`, again and again (one command may take ten minutes at most).
- **The machine is shared by the tests: while the full verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change after it needs a new one.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, one second full run at most, else the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S01.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F01-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S01:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; run this step's checks after a change and list each changed frozen file by its full path in the review report.

## Done when

- `self.test.ts` passes with the counts above, nothing skipped; `tools/contract-pending.json` stays `[]`
- all other tests of `packages/config` pass unchanged; `PINS_MAX` is still 1
- each clause of "Frozen clauses changed" in the spec is written, and `node tools/checks/frozen.mjs` passes with one record line per changed file (clause and reason; the review is named by the reviewer)
- `node tools/checks/contract.mjs` passes
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Any function (`composeLayers`, `pinsAfter`, `pinIssues`, `planLayers`): TIP8S04, S06, S08. The schema of `module.json`: TIP8S03. The database: TIP8S02.
