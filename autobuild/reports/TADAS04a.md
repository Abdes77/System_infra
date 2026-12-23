STATUS: DONE

TADAS04a, "[free] Reading the knowledge base, and the size of a picture".

## Done when

All test files are in `packages/server/test/advertising/planner/`. `node autobuild/steps/tada-checks.mjs tests <the three files>`: `Test Files 3 passed (3)`, `Tests 80 passed (80)`, `tada-checks tests: ok`.

- `knowledge.test.ts` holds: facts by category and display order; an archived fact is absent; `byPerson` for origin and `editedBy`; feature off; unknown tenant; no source; page states, the limit of 200 and the order; tenant B's facts, source and pages never appear for tenant A.
- `pictures.test.ts` holds: the four types; a JPEG whose size stands behind 65,536 bytes of metadata; 6 MiB and over; cut-off and wrong bytes; ratios at 1.9 %, 2 % and 2.1 % off; uploading, scanning, infected, failed, deleted files and a file of tenant B give null.
- `imports.test.ts` passes on the folder and finds each planted breach.
- Gate commands: `free`, `scope`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` each passed on the final code; `save TADAS04a` ended green (below). `report` and `verified` are run right after this file is written.

Verify: exit 0 in 1561 s (1556 test files, 59429 tests)

This last run was made by the orchestrator for this step, after a usage limit and a container restart and with the local databases rebuilt. No code changed for it.

The full runs before it, said plainly:

1. Red after 1599 s: `tools/db/prune-test-tenants.test.ts` (FINDINGS TADA-F2) and `packages/server/test/connectors/call.test.ts` (TADA-F3). Each passed alone (40 of 40, 22 of 22).
2. Red after 1679 s: `packages/server/test/request-path/request-path.test.ts`, over its 5 s limit (TADA-F4). It passed alone (25 of 25).
3. Cut off by the usage limit and the container restart before it ended: no result.
4. The orchestrator's run above: exit 0.

The step touches none of the three red tests; no test, limit or check was changed for them.

Size: 172 lines of code + 680 lines of tests

Rule 14: the size of a picture comes from the installed package `image-dimensions` (no parser of our own, no new package). The import test reads files with `parseAst` of the installed `vitest/node`, as `packages/ads-wire-linkedin/test/imports.test.ts` does. Nothing was searched on npm or GitHub and no file was copied.

Provides:

- `packages/server/src/advertising/planner/knowledge.ts`: `interface BusinessFact { id; category; title; content; byPerson: boolean }`; `interface BusinessKnowledge { facts: BusinessFact[]; website: { url; host } | null; pages: { url }[] }`; `type ReadBusiness`; `readBusiness(db: TenantDb, input: { categories: readonly string[] }): Promise<BusinessKnowledge>`.
- `packages/server/src/advertising/planner/pictures.ts`: `interface CleanFile { id; contentType; size: number }`; `interface PictureSize { width; height }`; `cleanFile(db, id: string): Promise<CleanFile | null>`; `pictureSize(db, file: CleanFile): Promise<PictureSize | null>`; `ratioOf<T extends string>(size: PictureSize, ratios: readonly T[]): T | null`.

For later steps, what `imports.test.ts` asks of every `.ts` file of the planner:

- TADAS12c has to add the exception for `stop.ts`: the test refuses the name `proposeChanges` and a whole-module import of `advertising/changes/` in every file today.
- A call to `adsNow` is not counted as reading the clock; `Date.now`, `new Date()`, `Date()`, `performance` and SQL `now()` are (`updated_at = now()` is allowed).

Deviations: none from the brief. Choices and additions:

- `imports.test.ts` is stricter than asked: it also refuses the server's root barrel, `require`, a dynamic import whose name cannot be read, and `knowledge.ts` handing the knowledge base on.
- One planted source in it is joined with `+`, because the `no-eval` check scans text and would take the planted dynamic import for a real one.
- Pages are ordered by the length of the path without query and fragment, then by address (`docs/DECISIONS.md`, TADAS04a; the second line there is the orientation of a turned phone photo).
- `autobuild/FINDINGS.md` got the lines TADA-F2 to F4, as section 1 of the contract file asks.

Skipped: none.
