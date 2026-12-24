# TIMPD1S01b · Review

Two gaps in the cases, both fixed. No wrong expected answer was found.

## Problems found

1. **Medium: the first rule for emptied values was not proven per object** (`cases/gate.ts`). An implementation that judges
   "more than 50 and more than a tenth" only for all objects added up passed all 115 cases, so a large healthy object could have
   hidden a smaller one losing 51 of 400 values (contract C4 and C7.6 forbid exactly that). The existing case of a small emptied object
   (10 of 10) only proves it for the second rule.
   Added: "a small object with 51 of 400 values emptied beside a large healthy one, stops".
2. **Low: no case had an amount on a row in no group** (`cases/compare.ts`). C4 says `source` adds up every row. An implementation
   that leaves unexplained rows out of the source's sum passed all cases.
   Added: "a row in no group with an amount: unexplained, and in the sum of the source alone".

The suites now have 117 cases: `Q40.611 judgeRun` 63, `Q40.612 groups` 20, `Q40.612 sums` 34. The step's own report still says 115
(62, 20, 33), the count before this review.

## What was checked

- Every expected answer against contract C4, C7.6, C7.8, design D13 and 5.4, and the corrections of the design review; every case the brief lists is there.
- The cases against a throw-away implementation written from C4 (under `.tmp`, deleted): all pass. Against 53 variants of it with one
  wrong rule each: 51 failed at least one case before the fix; the two others are the problems above, and each now fails one case.
- The suites call the implementation only inside `it`, skip nothing, and use the `describe` titles of the brief.
- The two `- TIMPD1S01b:` lines in `docs/DECISIONS.md` agree with C3 and C4.
- Nothing outside "Owns" changed, no `gate.ts` or `compare.ts` in `src`, no frozen contract file, no copied file, no secret.

## Commands after the fix

All checks of the step in the plan exit 0:

- "the cases fail": "117 cases, all fail as they must"
- `pnpm test packages/server/test/intake/decide`: 65 passed; without a database: "65 tests passed without a database"
- the type check of the test folder: exit 0
- `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side: exit 0 each

No full `pnpm verify` was run: the brief says this step needs none, and no file vitest collects was changed.
