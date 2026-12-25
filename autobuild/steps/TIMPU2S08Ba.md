# TIMPU2S08Ba · The table types in one place

**This step runs only after track TIMPU1 has reported "ready" and its final head is merged into this branch.** The orchestrator holds the run until then. The chain session has agreed to the two edits, on the conditions below. Your first command proves the merge: `node -e "const p=require('/home/user/System_infra/packages/intake-docs/package.json');if(!p.exports['./process'])process.exit(1)"` must exit 0. If it does not, the run was started too early: write `STATUS: BLOCKED`, "TIMPU1 is not merged", and change nothing.

## What the first attempt found

TIMPU2S08B ended BLOCKED: under `dependencies` the line makes `readablePaths()` of packages/intake-docs/src/process/host.ts follow the link to packages/intake, and the reading process may then read more folders than before. `host.test.ts` caught it and is right. Decision of the orchestrator: `devDependencies`, because only types are imported and nothing of the package is there at run time; `host.ts` is not touched. The first check of the plan was wrong in the same place and asks for `devDependencies` now, and that `dependencies` does not have it: both go into docs/DECISIONS.md.

**All other work of that attempt is good and is given to you**: `git apply /tmp/claude-0/s/586333240113/scratchpad/s08b.patch` puts it into the working tree (without that file: autobuild/failed/). Read it, change what this brief has otherwise (package.json, case 1, the DECISIONS lines to `- TIMPU2S08Ba:`), run `pnpm install`, go on with the checks.

## Outcome

`Cell` and `SourceTable` are declared once, in `@erp/intake`, and a document's bundle is a `SourceBundle` like every other file's. (Q40.430, the part left out of TIMPU2S01)

## Read

- packages/intake/src/table.ts, packages/intake/test/surface.test.ts; packages/intake-docs/src/table.ts, package.json, test/imports.test.ts, test/shapes.test.ts
- .dependency-cruiser.cjs lines 75 to 95 and 255 to 270; `grep -rn DocumentBundle packages/server`

## Owns

- **Edit 1**: packages/intake/src/table.ts: `'document'` as one more word of `SourceBundle.kind`. If packages/intake/test/surface.test.ts or another test there pins the kinds, that one word is added there, and nothing else.
- **Edit 2**: packages/intake-docs/src/table.ts: its own `Cell` and `SourceTable` go, in their place `export type { Cell, SourceTable } from '@erp/intake';` under a header that keeps the rules a reader follows; the line `"@erp/intake": "workspace:*"` under **`devDependencies`** of its package.json, never under `dependencies`; `'packages/intake-docs': [T('intake')]` in .dependency-cruiser.cjs with the two comments there made true; pnpm-lock.yaml by `pnpm install`.
- packages/intake-docs/test/imports.test.ts: the two cases and the one new case named below
- packages/server/src/intake/documents/types.ts and the files that name `DocumentBundle`; packages/server/test/intake/documents, packages/server/test/ai-eval: that name only; docs/DECISIONS.md

## Do not change

- Every other file of packages/intake and packages/intake-docs. Both belong to finished tracks: a fault you see there is reported, not repaired. tools/checks/**. No behaviour of anything.

## Interfaces

- `import type` and `export type` only: they vanish when Node runs the file, so the reading process loads nothing of `@erp/intake`. The package's process tests start that process and must pass unchanged; never add a value import.
- **The test that pins the opposite.** The chain session agreed to correct two cases; only the second is needed now.
  1. "depends on the eight packages of the track and on no workspace package": **stays word for word as it was**, title and list (the step before had changed it; that is undone). One line may be added beside it: the only workspace package among `devDependencies` is `@erp/intake`.
  2. "refuses a workspace package, another package and another Node module": the example `export * from '@erp/intake';` becomes `export * from '@erp/records';`, which stays refused.
  And one **stricter case is added**: from `@erp/intake` only `import type` and `export type` are allowed, nothing at run time (`import { x }`, `import { type X }`, `export *`, a dynamic import and `import.meta.resolve` are each refused), with the few lines in `importViolations` it needs. No other line of the file changes.
- `toBundle` returns `SourceBundle`; `DocumentBundle` is gone from the whole repository.
- **docs/DECISIONS.md** names both edits, each with its file, and by their titles the corrected case and the one that could stay as it was ("depends on the eight packages ..."), with the reason: Q40.430 and design part 40, 14.1 (one table type for all sources), **not** a run that failed; and the agreement of the chain session of 23 December 2026 with its conditions. The acceptance report will name them again.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU2S08Ba').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes 17 to 25 minutes and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpu2s08ba-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpu2s08ba-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPU2S08Ba.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 2 MB: never open it whole), under `## Final build, track TIMPU2`, one line each, starting `- TIMPU2S08Ba:`.
- **A test with a time limit that fails** is run once more alone, with nothing else running: if it passes, its figure goes into the report under `Time notes:`; if it fails alone, the code is too slow. The limit is never raised.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.
- Reviewer (independent, you did not see the work; write your findings, then this exact line if it is true: `Loosened: no other case`): compare every case of imports.test.ts before and after; read the whole difference in packages/intake and packages/intake-docs line by line against "Owns"; anything beyond it is undone. Prove that a value import of `@erp/intake` in packages/intake-docs/src fails a test, and that the reading process starts without `@erp/intake` readable.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- all tests of packages/intake and all of packages/intake-docs pass, `host.test.ts` unchanged
- in packages/intake at most table.ts and one test differ, by one word each; in packages/intake-docs only table.ts, package.json and imports.test.ts
- `DocumentBundle` is nowhere; the evaluation and the tests of src/intake/documents pass
- the report has `Edit 1:`, `Edit 2:`, `Test corrected:` (case 2, old and new line; case 1 unchanged) and `Frozen: none`

## Out of scope

- Everything else of `@erp/intake`: how a bundle of kind `document` is mapped is unchanged.
