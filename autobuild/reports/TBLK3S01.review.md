No changes needed.

# Review of TBLK3S01

I read the brief, design part 60 sections 4.4 and 6, the whole diff and the code around it (every place that reads an action, its references or its schema). No file was changed.

## The frozen contract: what changed, and why it takes nothing from anybody

- `docs/contracts/configuration.md`: clause 2.7, the first sentence ("eight actions", `runOperation` since part 60) and one row; clause 4.3, one row on the `then` of a `runOperation`. Word for word as design section 6. Only additions: no member, pattern or meaning of another action differs, clause 2.6 and the format number stay.
- `packages/config/test/contract/format.test.ts`: 13 cases added; the test of `referencedIds` got one more expectation and a longer name. No earlier case or expectation was changed or removed.
- `packages/config/test/contract/resolve.test.ts`: one case added, an unknown operation resolves exactly as stored. Nothing else changed.

The three CONTRACT lines in `docs/DECISIONS.md` hold the hashes of the files as they are (compared with `sha256sum`). No other frozen file changed.

## The questions of the brief

- **Does a document of today, or of an older client, read differently, get refused or lose its action?** No. I ran the code before the step (from `git archive`) beside the code of now, with a script of my own: 136 documents found in the JSON files of `packages/config/fixtures`, `packages/config/test` and `templates`, holding 90 actions. Same parsed text, same `referencedIds`, same issues for the 2 that are refused. Then 5,488 altered forms of the seven older actions: the same verdict and the same output for every one. A stored `runOperation` cannot exist yet, because the format refused it until now.
- **Can an action of another kind hide inside `then`?** No. `then` takes the four allowed actions, each strict. Refused: the other four kinds, a list, a `then` inside `then`, `do` as a list, an extra member, and one named `__proto__`. The answer schema of `packages/api-contract` refuses another kind too.

## Also checked

- `then` with `setVariable` is judged against the variables of the same page, with the issue of the plain action. The same function judges a draft operation once its patch is applied.
- `actionRefs` gives the page inside `then`; the operation, its args and the asked names are no references.
- A shared link: `runOperation` is left out also when its `then` would be allowed alone.
- `args`, `ask` and `operation`: limits, names, doubles, holes in the list, empty names, a line break at the end of the name.
- `packages/config` imports the entry `names` only; that file imports nothing.
- The corrected test in `packages/config/test/workflow-action.test.ts` asks no less: the seventh place, and exactly `runOperation` after it.
- `docs/DECISIONS.md`: the two lines on the plan and the 18 defaults match the note in `autobuild/plan.json`; I looked up most of the named steps in their briefs.
- Nothing is copied from elsewhere, so `THIRD_PARTY.md` needs no row. `autobuild/steps/tblk3.sh` and `autobuild/steps/tblk3-main-shell` are untouched.

## For later steps (nothing to do here)

- TBLK3S02b: until it is built, `runAction` in `packages/runtime/src/actions.ts` does nothing with a `runOperation` and writes no warning, and `actionTargets` in `packages/runtime/src/render/reach.ts` does not see a page named in `then`. The brief gives both to that step.
- An arg may be named `constructor` or `toString`, as a page parameter may. TBLK3S02b should look args up with `Object.hasOwn`.

## Commands

- `pnpm test packages/config packages/api-contract/test/link-config.test.ts packages/builder/test/forms/action-editor.test.tsx`: 88 files, 2067 tests passed.
- `node tools/checks/frozen.mjs`: 54 frozen files match. `node tools/checks/imports.mjs`: ok.
- `tblk3.sh ran static` and `tblk3.sh ran tests`: exit 0, so the builder's green runs of both are on the code as it is now. As I changed nothing, I did not run them again, nor `shell`. `pnpm verify` was not run, as the brief says; the whole run of this step is still to come.
