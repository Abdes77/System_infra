STATUS: DONE

Verify: exit 0 in 6944 s
Counted: route 44 found (30 to convert, 14 stay), block 4 found (3 to convert, 1 stays), panel 0, table 13 found (13 to convert); with the expected lines the ceiling is route 69, block 3, panel 0, table 17; 15 lines stay today, 5 more are expected to. No difference from the list in the brief.

The one verify that counts ran on the final code: `Test Files 3178 passed | 39 skipped (3217)`, `Tests 142564 passed | 86 skipped (142650)`. The skipped files are existing ones (37 of them in `test/live` folders and the like, which need a key or service); none is from this step. An earlier run was cut off by the restart of the machine: it had no end line and no failed test, and is not counted. The whole run took 116 minutes, longer than the 75 minutes the brief expects.

## Done when

1. **`node tools/checks/blocks-first.mjs` passes on the repository.** Exit 0 in 0.47 s (limit 2 s):
   `blocks-first ok: to convert: route 69 (30 today, 39 expected), block 3 (3 today, 0 expected), panel 0 (0 today, 0 expected), table 17 (13 today, 4 expected); 15 stay today, 5 more are expected to`
2. **Fixtures, each with an expect.txt.** All 13 of the brief, and two more (`track-and-stays`, `two-lines`): `new-route`, `new-screen-file`, `own-content-beside-page`, `unreadable-path`, `block-without-settings`, `block-named-after-module`, `block-of-module`, `coded-panel`, `settings-table`, `dead-line`, `short-reason`, `wrong-ceiling`, `expected-of-finished-track`. Each fails with exactly one sentence, in 0.06 to 0.2 s (limit 0.6 s).
3. **blocks-first.test.ts.** `pnpm test tools/checks/test/blocks-first.test.ts`: `Tests 39 passed (39)`. It passes for `calendar`, a redirect, pages that only draw `PageView` or `StandardPage`, a new `stays` line with the ceiling unchanged, and an expected line of a running track. It also holds the ways to hide a screen: later component, `.lazy`, `.update`, renamed import, whole-module import, spread, own component called `PageView`, nested parents and constants in other files, a helper, a route in a package.
4. **`pnpm check:selftest` under 45 s.** `selftest ok: 258 fixtures of 46 checks`, 25.7 s, measured while this step's test ran beside it.
5. **The gate's commands and the full verify.** `pnpm typecheck` exit 0; the full verify as above (`VERIFY-END exit 0 in 6944 s`; `tblk1.sh ran verify-TBLK1S01` exits 0: the code is the same since).

## What was built

- `tools/checks/blocks-first.mjs`: `findingsOf` reads the tree, `judge` holds the findings against the file; TBLK1S02 can add `--count` and the comparison with main beside them.
- `tools/checks/blocks-first-allow.json`: 109 lines, 48 of them `expected`; the line in `tools/checks/index.json` before `selftest`; four lines in `docs/DECISIONS.md`.

## Not seen by the check (also in the head of the script)

- A page without a path that draws something around the pages under it (the shell does this).
- A view that a component picks by reading the address itself.
- A component handed to `PageView` as a value.
- A block type registered outside `standard.ts` and `packages/blocks-staff`.
- A file of the apps named like a test.

Deviations:
- Parser: `parseSync` of `@swc/core`, not `typescript`, as the brief says (DECISIONS).
- Stricter than the brief: the check also refuses lines that are not sorted, a name in `alsoCounted` that is no block type, a route made in `packages/*/src`, other makers of routes than `createRoute`, and a route with an `id`, no path and no page under it (DECISIONS).
- A module's name of several words counts as a first word too (DECISIONS).
- Addresses of the expected lines: tables, TUI08, TUI19, TAS5, TSI1, TAB6, TADY and several others were seen on the branches or in the specs. I did not find `/operations/stops` (TBUY6) in the specs I searched; that line rests on the brief and on design section 11, which names it.

Existing code (rule 14): no search made; the check is specific to this platform. Used: the installed `@swc/core` and `tsx`.

NOT FROM BLOCKS: none, the step builds no screen.

Skipped: none.
