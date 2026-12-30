# Review of TIMPU2S08Ba

Two small faults found and corrected, one known point left open. No behaviour changed.

Loosened: no other case

## Found and corrected

1. **Low: one more own copy of `Cell`.** `packages/server/src/intake/documents/bundle.ts` kept `type Cell = string | null;`, although the outcome of the step is that `Cell` is declared once, in `@erp/intake`. It now has `import type { Cell } from '@erp/intake';`. Types only, so no new test; typecheck and the existing `bundle.test.ts` hold it.
2. **Low: `docs/ARCHITECTURE.md`, section 2, was made untrue by this step.** It said `intake-docs -> (none)`, while `.dependency-cruiser.cjs` now allows `intake`. One line is added under it: `+ intake`, its table types only. The file is on the list the builder could not change; the reason is this real mistake, and TIMPU2S09 only adds lines there and does not name this one. Nothing another track wrote was rewritten.

## Open, not repaired

**Low: the reading process can read `@erp/intake` by its link.** The brief asks for proof that the process starts "without `@erp/intake` readable". As worded, that does not hold where development packages are installed. Measured with Node 22.24.0 and `--permission`, with read access to `src`, `package.json` and `node_modules` of packages/intake-docs:

- `packages/intake-docs/node_modules/@erp/intake/src/table.ts`: readable; `@erp/money` behind it too
- `packages/intake/src/table.ts`, the real path: `ERR_ACCESS_DENIED`
- `import('@erp/intake')` from the package folder: `ERR_ACCESS_DENIED`

`vitest`, a development package that was there before, is readable in the same way. What is readable is our own source, no secret, and nothing loads it. The cause is `OWN` in `packages/intake-docs/src/process/host.ts`, which the brief freezes. The builder reported it correctly, in the report and in docs/DECISIONS.md, for the owner of that file.

What does hold: the process does not need the package. With the link `node_modules/@erp/intake` taken away for a moment, `process.test.ts`, `host.test.ts` and `parent.test.ts` passed (122 tests). The link was put back.

Seen, not changed: the header of `packages/intake-docs/test/imports.test.ts` still says "It never imports a workspace package"; the brief allows no other line there. `packages/intake-files/src/table.ts` and `packages/server/src/intake/sources/table.ts` keep their own copies of the three types, without `'document'`; their headers leave that to TIMPS and TIMPVW.

## Checked

- **Every case of `imports.test.ts`, before and after.** One line of one existing case differs: `@erp/intake` became `@erp/records` in "refuses a workspace package, another package and another Node module". "depends on the eight packages of the track and on no workspace package" is word for word the same. One case is added. `importViolations` only drops whole lines `import type { ... }` or `export type { ... }` from exactly `'@erp/intake'`; the pattern can take no quote, brace or second statement with it.
- **A value import fails a test.** Added to `packages/intake-docs/src/table.ts` one at a time, `import { assertTable }`, `export { assertTable }` and `import { type Cell as C }` from `@erp/intake` each failed "has files and no violation". The file was put back.
- **packages/intake and packages/intake-docs, line by line.** Only `table.ts` (one word) in the first; `table.ts`, `package.json` and `imports.test.ts` in the second. Nothing beyond "Owns". At run time `src/table.ts` exports nothing.
- `DocumentBundle` is in no code; only in files under `autobuild/`. `bundle.test.ts` still pins `kind: 'document'`, which the wider type no longer does.
- `pnpm install --frozen-lockfile` accepts the lockfile. The DECISIONS lines name both edits, the cases, the reason and the agreement.
- No file was copied from elsewhere. No frozen contract file changed.

## Commands, after the changes

All 18 checks of the step exit 0: packages/intake 2304 tests, packages/intake-docs 1556, src/intake and the evaluation 2905; typecheck, lint and check. The full `pnpm verify` was not run, as the brief says.

The first run of these checks overlapped 15:31:06 to 15:31:32 UTC, when another agent had rewritten `extract.ts` and `request.ts` by mistake. It was stopped and does not count. Both files equal HEAD; all checks were run again from 15:32:17, and typecheck once more without its cache (53 of 53 tasks run).

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `docs/ARCHITECTURE.md`
