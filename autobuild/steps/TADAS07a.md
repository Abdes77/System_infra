# TADAS07a · Pace

- Mark: after TADK, TADS and TADW. It does not start before TADK, TADS, TADW are in `origin/main` and `main` is merged in here.
  Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins over this brief. Run
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw` before anything else: when it fails, change nothing and report
  `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1411. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1411`
- Independent of (may be built beside; contract file, section 7): TADAS04d, TADAS02c.

## Outcome

The limits of pace stand in one pure file that TADP and this track share word for word.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- autobuild/specs/TADP/SPEC.md: Q41.1302, Q41.1303 (the rules, one case per line)
- packages/ads/src/budget.ts (`largestMovableDaily`, its comment); docs/DECISIONS.md, "TADA: names that differ"

## Owns

- packages/server/src/advertising/pace.ts
- packages/server/test/advertising/pace.test.ts

## Do not change

- The text of the interfaces in Q41.1411: TADP writes the same file.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- **When TADP is in `main`** the file is there: change nothing in it, keep its tests, add a case of yours only when a rule has
  none, and say so.
- Else: the block of Q41.1411 with its comments, and the bodies by Q41.1303. It imports only `@erp/ads`. `PACE` is a frozen
  constant and no parameter of anything (part 44).
- The test keeps the block as a string and compares it with the file without white space, commas and semicolons, which the
  formatter moves.
- `splitLimits` works in `BigInt` or whole numbers, never in fractions; largest remainder, ties by `id`.

## Done when

- `pace.test.ts`: every line of Q41.1303 with its numbers, at 47 h 59 min 59 s and 48 h; `fullDaily` for a limit of 60,000 at
  each platform, the smallest of the twelve months; 2,000 generated splits: never above the total, no floor broken, `null`
  exactly when locked and floors pass the total
- the file imports nothing but `@erp/ads`
- the other commands of the gate pass:
  `node autobuild/steps/tada-checks.mjs tests packages/server/test/advertising/pace.test.ts`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS07a` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- The pace in the claim and the raises (TADP). Who calls these functions (TADAS07b, TADAS07c).

## Review

By an agent that did not see the work, on Fable at high effort (required: the owner's rule of 22 December 2026; contract file,
section 1, says what happens at 70 % of the week's usage). Work out five lines of Q41.1303 by hand. Rounding always against
spending. A reviewer does not run the full `pnpm verify`.
