# TIP8S04: Composing, and composeStack for other tracks

## Outcome

`composeLayers` turns raw layers into the documents a company sees, exactly as clause 3.7 says, and `composeStack(modules, pack?)` of `@erp/config/testing` gives other tracks a sound stack from files. This step comes before the database, because parts 49 to 57 test with it.

Needs of a later part of TIP1: none; what is held in this branch (TIP1S01 to S07, S15, S16) is enough.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.803 and Q48.804
- `docs/contracts/configuration.md` 3.1 to 3.7; `packages/config/test/contract/layers/compose-cases.ts` (frozen)
- `docs/design/part-48.md` lines 55 to 64 (D3), 325 to 326 (4.2)
- `packages/industry-packs/src/words/resolve.ts` (`wordsFor`, `resolveWords`: one pass, texts put in are not read again), `types.ts`, `objects.ts` (`packObjects`: always `rev` 1), `testing.ts` (`samplePack`)
- `packages/config/src/module-file.ts` and `test/layers/support.ts` (TIP8S03); `packages/config/src/format/{stack,refs}.ts`; `packages/config/src/contract.ts` (`BlockNode`, page `settings`, `RoleBody`)
- `tools/seed/templates.mjs` lines 25 to 51 (`readTemplate`: the same reading of files, which lives in `tools` and cannot be imported from a package)

## Owns

New `packages/config/src/compose.ts`, `packages/config/src/server/testing.ts` (entry `"./testing": "./src/server/testing.ts"` in `packages/config/package.json`), lines in `src/index.ts`; two refusals in `packages/config/src/module-file.ts` with their tests (below); `packages/config/test/contract/layers/compose.test.ts` (hands `composeLayers` to the frozen suite, nothing else; record line); `packages/config/test/layers/{compose,modules,testing}.test.ts`.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- `composeLayers(raw: readonly RawLayer[]): ComposedLayer[]`: pure, total, changes no input, answers in the order of its input. Modules present = the keys of layers of kind `module`; types present = the record types of all raw layers without those their own `when` leaves out (clause 3.7, step 1; a frozen case holds it).
- Step 1, leave out: every object and node whose `when` is not met; rules of a role for a type that no raw layer has, but only in a layer with a manifest; a rule named `<role id>:<type id>`; fields of a pack on a type that is not there. A node goes with its children; an empty slot stays. A reference to an object that was left out is not repaired here: publishing proves every combination (TIP8S14).
- A key `<role id>:<type id>` in `when` stands on a base only: `parseModule` refuses it in a module (TIP8-F03-1). `composeLayers` reads any manifest it is given and needs no rule of its own for that.
- **Two refusals `parseModule` lacks** (found by the review of TIP8S03): a record type of the layer that `types` does not name is `missing_ref` at `objects.<id>`, as for a role without its entry (TIP8-F03-2; a rollback counts data only for the types the file names); a `when` key that is the root node of a page is `missing_ref` at `file.when.<id>`, in a module and in a base, since clause 3.7 keeps every root and `when` names the page instead (TIP8-F03-3). Both samples stay sound; change a sample only if it breaks one of the two.
- Step 2, options, as clause 3.7 orders them; option ids are the class keys and the state keys, labels from the pack (`unit.classes[].name`, `unit.states.words` over the labels in the document).
- Step 3, words, only when `manifest.words`: language maps and the strings in page `settings`, for each language of the map; `wordsFor(activePack, lang)`, the neutral ones without a pack. When a text cannot be made (a fault of ours), the neutral word is used and `onFault` (an optional second argument, called at most once per layer) is told; never a throw.
- A layer in which nothing was replaced is returned as the same object, a changed one shares its unchanged objects. `crm` of today is therefore `===`.
- `testing.ts` stands under `src/server`, since only that folder of the package may import `@erp/db` (`TENANT_TABLES`; `.dependency-cruiser.cjs` 146); `src/server/index.ts` does not export it. `composeStack(modules: readonly string[], pack?: string | IndustryPack | null, opts?: { folders?: string[]; base?: string; refs?: Partial<ModuleRefs> }): ConfigStack` reads `templates/<base>` (default the one folder under `templates/` that holds a `template.json`; `templates/modules`, which TIP8S14 makes, is never a base), `templates/modules/<key>` and `opts.folders`, sorts by rank, checks each with `parseModule` and the real lists (`MODULE_RANKS`, `FEATURE_KEYS`, the keys of `TENANT_TABLES`), over which `opts.refs` is laid member by member (tests of the samples pass `sampleRefs` and the folder `packages/config/fixtures/modules`; no sample key goes into a real list), composes, and **throws with every issue** of `stackIssues`; a module that another requires is named when missing. A pack by key is read from `packages/industry-packs/packs/<key>.json`; that folder comes with a later part of TIP1 (three `.json` files beside an `index.ts`), so tests use `samplePack()`, and an unknown key is a named error. Do not import `PACKS` or `shippedPacks`, which are not in this tree. It reads files with `node:fs` and is never imported by `src/index.ts`.
- `modules.test.ts` is **the shared suite of every later module**: all module folders found, plus the samples, alone with what they require and in all pairs, each without a pack and with each pack found and `samplePack()`: composed, sound by `stackIssues`, composed twice the same, no `$t(words:` left. With no real module yet it runs on the samples.
- `@erp/config` is loaded by the client app: `compose.ts` must not pull the words into its start. Show with `esbuild` that importing `resolveConfig` from `src/index.ts` with tree shaking does not contain `composeLayers`, and write both sizes into the report (`Bundle:`).
- The pack's layer in `composeStack` is `packObjects(pack, refs)`, the refs made from the parsed modules. Reuse `parseConfigDoc`, `keepParsed` (`format/document.ts`), `stackIssues`; write no second reader of words. If the typecheck needs `@types/node` for `testing.ts`, it is a development dependency as in `packages/industry-packs/package.json`.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- every title of the frozen compose suite (24)
- `property:` 4 (200 runs each at most: the order of the input changes no document; no input changed; composing twice is composing once; every composed document opens with `parseConfigDoc`)
- `same object:` 3 (crm alone, a module without words, `when` and options, a pack without a missing type)
- `base when:` 4 (a workflow with and without its module; one rule of a role with and without)
- `composeStack:` 9 (a root that holds both a base and `modules`: the base is found; a sample without `refs`: `rank_changed`; alpha; alpha and beta; beta alone names alpha; with a pack; an unknown module; an unsound stack throws all issues; order of the list does not matter)
- `pair:` 3 or more in `modules.test.ts`
- `faults:` 3 in `test/layers/compose.test.ts` or beside the tests of TIP8S03 (a type `types` does not name; the root of a page under `when` in a module; the same in a base)

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S04').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s04-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S04 verify exit $?"' > .tmp/tip8s04-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s04-verify.log | grep -q "^TIP8S04 verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s04-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S04.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F04-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S04:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- the frozen compose suite passes, unchanged, through `compose.test.ts`
- `composeStack(['alpha', 'beta'], samplePack(), { folders: [<packages/config/fixtures/modules>], refs: sampleRefs })` gives a sound stack from the fixtures, and `import('@erp/config/testing')` works from another package
- the report has the line `Bundle:` with both sizes and `For other tracks:` with how to call `composeStack`
- one record line for the new file under `test/contract`
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Reading layers from the database and memory (TIP8S05); the plan (TIP8S08); checks over files in `pnpm check` (TIP8S14).
