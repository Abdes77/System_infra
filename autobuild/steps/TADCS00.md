# TADCS00 · The free half together

- Mark: **free**: it uses only what `main` had on 23 December 2026, and leaves it green alone (section 2). It is built
  **alone**.
- Requirements: Q41.1729. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1729`

## Outcome

From a tenant on the CRM template to the payload and back from an answer to the next state, the free pieces work together
without any advertising code, and what they need from TADI is exactly `OriginsOf` and the arguments.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 2 3 4 5` (of
  `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- all of `packages/server/src/advertising/results/` and the reports of the ten steps
- with `req`: Q41.1709, Q41.1713

## Owns

- `packages/server/test/advertising/results/chain.test.ts`
- `packages/server/src/advertising/results/*.ts`
- `packages/server/test/advertising/results/*.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- `chain.test.ts`: a tenant on the CRM template with a person, two leads and a sale; hand-made origins; then `findSale`,
  `roleFor`, `resultReader`, the history, `resultMoments`, `personAround`, `originFor`, `mayLeave`, `resultValue`,
  `resultPayload`, `readAnswer` in turn, without a table for the results yet. At least: a granted person, an unknown one outside
  the protected countries, a "no" on a second lead, a sale never qualified, an answer lost and repeated.
- Mend what does not fit **in the step's own files**, with a test, and name each under `Seams:`. Frozen files (attack cases,
  oracle) stay.
- Read the combined diff for doubled helpers, a rule that stands in two files, an export nobody will use.
- `Plan changes needed:` names the later briefs that no longer match, with the sentence to change, or "none".

## Done when

- `chain.test.ts` with the five cases
- every free attack case is run: `attacks` passes for each of the free steps
- `node autobuild/steps/tadc-checks.mjs free` passes over the whole half
- these pass: `node autobuild/steps/tadc-checks.mjs free`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results`, `node autobuild/steps/tadc-checks.mjs scope TADCS00`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/tadc-checks.mjs
  save TADCS00` ends with exit 0 (the full `pnpm verify`) and the report has its line `Verify: exit 0 in <s> s`; the report also
  has `Rule 14:`, `Provides:`, `Deviations:`, `Plan changes needed:`, `Seams:`

## Out of scope

- Anything that needs TADI. No new rule.

## Review

By an agent that did not see the work, on Opus at high effort. Read the free half as one piece: does a "no" found by the match
really reach the payload; can a caller pass by `mayLeave`; does one step call something `null` that another reads as "not known,
so allowed"? Do not run the full `pnpm verify` (section 1).
