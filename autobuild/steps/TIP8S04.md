# TIP8S04: Composing, and composeStack for other tracks

## Outcome

`composeLayers` turns raw layers into the documents a company sees, exactly as clause 3.7 says, and `composeStack(modules, pack?)` of `@erp/config/testing` gives other tracks a sound stack from files. This step comes before the database, because parts 49 to 57 test with it.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.803 and Q48.804
- `docs/contracts/configuration.md` 3.1 to 3.7; `packages/config/test/contract/layers/compose-cases.ts` (frozen)
- `docs/design/part-48.md` lines 55 to 64 (D3), 325 to 326 (4.2)
- `packages/industry-packs/src/words/resolve.ts` (`wordsFor`, `resolveWords`: one pass, texts put in are not read again), `types.ts`, `objects.ts` (`packObjects`: always `rev` 1), `testing.ts` (`samplePack`)
- `packages/config/src/module-file.ts` and `test/layers/support.ts` (TIP8S03); `packages/config/src/format/{stack,refs}.ts`; `packages/config/src/contract.ts` (`BlockNode`, page `settings`, `RoleBody`)
- `tools/seed/templates.mjs` lines 1 to 45 (`readTemplate`: the same reading of files, which lives in `tools` and cannot be imported from a package)

## Owns

New `packages/config/src/compose.ts`, `packages/config/src/testing.ts` (entry `./testing` in `packages/config/package.json`), lines in `src/index.ts`; `packages/config/test/contract/layers/compose.test.ts` (hands `composeLayers` to the frozen suite, nothing else; record line); `packages/config/test/layers/{compose,modules,testing}.test.ts`.

## Do not change

Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- `composeLayers(raw: readonly RawLayer[]): ComposedLayer[]`: pure, total, changes no input, answers in the order of its input. Modules present = the keys of layers of kind `module`; types present = the record types of all raw layers.
- Step 1, leave out: every object and node whose `when` is not met; rules of a role for a type that no raw layer has, but only in a layer with a manifest; a rule named `<role id>:<type id>`; fields of a pack on a type that is not there. A node goes with its children; an empty slot stays. A reference to an object that was left out is not repaired here: publishing proves every combination (TIP8S14).
- Step 2, options, as clause 3.7 orders them; option ids are the class keys and the state keys, labels from the pack (`unit.classes[].name`, `unit.states.words` over the labels in the document).
- Step 3, words, only when `manifest.words`: language maps and the strings in page `settings`, for each language of the map; `wordsFor(activePack, lang)`, the neutral ones without a pack. When a text cannot be made (a fault of ours), the neutral word is used and `onFault` (an optional second argument, called at most once per layer) is told; never a throw.
- A layer in which nothing was replaced is returned as the same object, a changed one shares its unchanged objects. `crm` of today is therefore `===`.
- `testing.ts`: `composeStack(modules: readonly string[], pack?: string | IndustryPack | null, opts?: { folders?: string[]; base?: string }): ConfigStack` reads `templates/<base>` (default the one template folder there is), `templates/modules/<key>` and `opts.folders`, sorts by rank, checks each with `parseModule`, composes, and **throws with every issue** of `stackIssues`; a module that another requires is named when missing. A pack by key is read from `packages/industry-packs/packs/<key>.json`; that folder is not in this tree yet (TIP1's last steps bring it), so tests use `samplePack()`. It reads files with `node:fs` and is never imported by `src/index.ts`.
- `modules.test.ts` is **the shared suite of every later module**: all module folders found, plus the samples, alone with what they require and in all pairs, each without a pack and with each pack found and `samplePack()`: composed, sound by `stackIssues`, composed twice the same, no `$t(words:` left. With no real module yet it runs on the samples.
- `@erp/config` is loaded by the client app: `compose.ts` must not pull the words into its start. Show with `esbuild` that importing `resolveConfig` from `src/index.ts` with tree shaking does not contain `composeLayers`, and write both sizes into the report (`Bundle:`).

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- every title of the frozen compose suite (24)
- `property:` 4 (200 runs each at most: the order of the input changes no document; no input changed; composing twice is composing once; every composed document opens with `parseConfigDoc`)
- `same object:` 3 (crm alone, a module without words, `when` and options, a pack without a missing type)
- `base when:` 4 (a workflow with and without its module; one rule of a role with and without)
- `composeStack:` 7 (alpha; alpha and beta; beta alone names alpha; with a pack; an unknown module; an unsound stack throws all issues; order of the list does not matter)
- `pair:` 3 or more in `modules.test.ts`

## Working on this machine

- `pg_ctlcluster 16 main start` first. Your checks: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S04').checks)console.log(c.cmd||c)"`. Run them all before the full verify.
- Last of all one full verify, in the background, since it takes 50 to 60 minutes: `mkdir -p .tmp && rm -f .tmp/tip8s04-verify.log && nohup sh -c 'pnpm verify; echo "TIP8S04 verify exit $?"' > .tmp/tip8s04-verify.log 2>&1 &`. Wait with `timeout 540 sh -c 'until tail -n 1 .tmp/tip8s04-verify.log | grep -q "^TIP8S04 verify exit "; do sleep 10; done'`, again and again (one command may take ten minutes at most).
- **The machine is shared by the tests: while the full verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change after it needs a new one.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, one second full run at most, else the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S04.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F04-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S04:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; run this step's checks after a change and list each changed frozen file by its full path in the review report.

## Done when

- the frozen compose suite passes, unchanged, through `compose.test.ts`
- `composeStack(['alpha', 'beta'], samplePack())` gives a sound stack from the fixtures, and `import('@erp/config/testing')` works from another package
- the report has the line `Bundle:` with both sizes and `For other tracks:` with how to call `composeStack`
- one record line for the new file under `test/contract`
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Reading layers from the database and memory (TIP8S05); the plan (TIP8S08); checks over files in `pnpm check` (TIP8S14).
