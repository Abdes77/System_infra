# TIMPS1S06b · Wire the two packages in

> **Needs the packages, and is the first step that does.** The orchestrating session **pauses the run after TIMPS1S10b** until both packages are
> finished and merged, then resumes it; this step does not begin on an unmerged tree. It has merged both heads, `claude/final-build-timpk` (`packages/intake`) and `claude/final-build-timpr` (`packages/intake-files`), into this
> branch. Begin with `node autobuild/steps/timps1-gate.mjs packages`. If it fails, write `STATUS: BLOCKED`, "the package
> branches are not merged", and stop. Merge nothing yourself; never write a stand-in.

## Outcome

`packages/server` may import both packages, the contract may use `@erp/intake`'s types, no app can reach the file readers,
and a test fails the day the two packages' table types drift apart.

## Read

- autobuild/SPEC.md Q40.101; docs/design/part-40.md 14.1 and the opening lines of 14.2 and 14.3
- .dependency-cruiser.cjs whole (`folders`, `allowed`, `serverOnly`, the loop on `@erp/script-sdk`), tools/checks/imports.mjs
- packages/intake/{package.json,src/index.ts}, packages/intake-files/{package.json,src/index.ts,src/table.ts,test/imports.test.ts}

## Owns

- packages/server/package.json, packages/api-contract/package.json, pnpm-lock.yaml (by `pnpm install` only)
- .dependency-cruiser.cjs (the entries named below), packages/server/test/intake/table-types.test.ts

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- Every other existing line of .dependency-cruiser.cjs.

## Interfaces

- `packages/server/package.json`: `"@erp/intake": "workspace:*"`, `"@erp/intake-files": "workspace:*"`.
- Dependency rules: `packages/server` gets `T('intake')` and `T('intake-files')`; `packages/api-contract` gets `T('intake')`, used
  for **types only** (`import type`), so that no parser, phone library or dictionary reaches the browser bundle (K6).
  TIMPK and TIMPR bring their own entries (`folders`, `allowed`, `serverOnly`, and the `continue` that keeps
  `@erp/script-sdk` out): keep them. One changes: `allowed['packages/intake-files']` from `[]` to `[T('intake')]`, so that the
  package's owner can take out the copied types. Prove for every app that an import of `@erp/intake-files`
  is refused; `apps/portal` has a list of its own, so if the import passes there, add the refusal to it.
- **The copied types.** Q40.101 asks that `@erp/intake-files` import `Cell`, `SourceTable` and `SourceBundle` from `@erp/intake`
  and its copy (`src/table.ts`) be gone. This track may change nothing in that package, and its own
  `test/imports.test.ts` refuses every `@erp/` import, so its owner does that. Until then:
  `table-types.test.ts` proves at compile time that each of the three is assignable in both directions between the
  packages, and at run time that a `readSource` result of a small CSV goes into `detectColumns` without a cast. When the
  owner has done it (TIMPR does it at its own turn into main, if TIMPK is there by then), the test still passes. Record it as `- TIMPS1S06b:` in docs/DECISIONS.md.
- Read what the two packages really export and compare with design 14.2 and 14.3. List every difference under
  `Contract differences:` in the report ("none" if none): the steps after this one read it before they start.

**Rule 14.** Say in the report that wiring needed no new npm package in packages/server.

## Done when

- `node autobuild/steps/timps1-gate.mjs packages` and `node autobuild/steps/timps1-gate.mjs fences` exit 0
- `pnpm install --frozen-lockfile` exits 0 and leaves the tree as it is
- `pnpm test packages/intake packages/intake-files packages/server/test/intake/table-types.test.ts` passes
- `node tools/checks/imports.mjs` exits 0, and the report shows its refusal of a trial import of `@erp/intake-files` from
  apps/client, apps/portal, apps/admin and packages/blocks (tried and taken out again)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- The report holds `Contract differences:` and the `Verify:` line

## Out of scope

- Any use of the packages in product code (S06c on); repairing either package: a defect goes into the report.

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 1,150 to 1,370 s here; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S06b.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S06b` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S06b` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
