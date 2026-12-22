# TADNS08 · Harden

## Outcome

Someone who did not write the functions has tried to break them, and what broke is repaired. You are
that person: do not read the reports of S01 to S07, nor docs/DECISIONS.md. Look for an input inside the limits that gives a
wrong answer, `NaN`, an infinite number, `-0`, another answer in another order, or a call over 1 s, and
for a bad input that is not refused or refused with another message. Each find becomes a case first,
then a repair.

## Read

- autobuild/SPEC.md: Q41.201 to Q41.211 and "Decisions taken by default"
- autobuild/steps/TADN-contract.md (all)
- packages/ads-signals/src/** (all; about 600 lines). Read src/rates.ts, src/pacing.ts and src/waste.ts line by line
  against Q41.204 to Q41.206: no reviewer has seen them
- packages/ads-signals/test/reference.ts, test/cases/types.ts, test/generate.ts

## Owns

- packages/ads-signals/src/** (repairs), test/** (added cases and tests; test/golden.json only as below)
- docs/DECISIONS.md (`- TADNS08:` lines in the track's section)

## Do not change

- The contract of Q41.202 (names, members, meanings) and the design. No case or test is removed or
  loosened. An expected value changes only when it contradicts the spec, with the calculation in the
  report.
- packages/ads-signals/package.json, src/types.ts, src/index.ts (frozen for this step), and any file outside
  packages/ads-signals except docs/DECISIONS.md (add your lines at the end of the track's section).

## Interfaces

Attack at least these, and write each with its result under `Attacks:` in the report:

1. Fractions near 0 (5e-324, 1e-300) in every member that allows parts: overflow, 0 × infinity, 0 / 0.
2. All values at their upper limit at once, and `Totals` at `MAX_SAFE_INTEGER`.
3. Values where rounding decides: exactly at each threshold, one part in 10^7 to both sides, ties of
   `round6`, the 2^52 border.
4. `anomaly`: MAD that rounds to 0 but is not 0; all points equal but one; an even and an odd number of
   points; `window` 1; `minPoints` 1; years 1970 and 9999; days over a leap day.
5. `fatigue` and `compareRates`: hits above tries; shares of 0 and 1; `drop` 0 and 1; `sameWithin` 0;
   `minHits` 0; `minDays` equal to `maxDays`; tries 10^12 against 1.
6. `splitBudget`: 1,000 items at 10^12; `floor` × items above 1; all scores 0 but one; equal scores and
   ids that differ only in case or accents; minimum equal to maximum; total 0; only locked items; money
   left when all are at their maximum; an item dropped in step 5 with a minimum of 0 beside it.
7. `waste`: λ just below and above a whole number, λ of 0, the largest λ the limits allow, a count far
   above λ.
8. Refusals: arrays with holes, objects without members, texts that look like numbers, `BigInt`,
   `Number` objects, dates, inherited members, `p` as an array, `p` with a member set to `undefined`,
   unknown members beside missing ones; the message never holds a value.
9. Input changed by a call; results that share an object with the input or with another result, or with
   `DEFAULTS`.
10. The guards themselves: a source text that test/source.test.ts or test/imports.test.ts should refuse
    and does not.
11. A call over 1 s at the limits (4,000 rows, `window` 400, 1,000 items, the largest λ), by hand; never as
    a test on the clock.

A repair that changes any result of the golden file: `node --experimental-strip-types
packages/ads-signals/test/golden-run.ts --write` in the same step, with the changed formula named in a
`- TADNS08:` line.

**For the reviewer.** Besides the repairs, compare test/reference.ts with its first version
(`git log --format=%h -- packages/ads-signals/test/reference.ts`): no check in it may have become looser, and no
answer turned into `null`, by S03 to S08. Write the result under `Reference:`.

Rule 14 (autobuild/RULES.md): nothing generic is written here; `src` keeps importing nothing.

## Done when

- every attack above has its result in the report; every find has a case that failed before the repair
- `node autobuild/steps/tadn-checks.mjs tables totals rates smoothedRate pacing waste anomaly fatigue compareRates splitBudget`
  and `… cases` (the same nine names), `… golden`, `… package`, `… round6` exit 0
- the `… tests …` command among the checks of this step in autobuild/plan.json (all 25 test files) exits 0
- the report has a line `Read line by line:` with what was compared in rates.ts, pacing.ts and waste.ts
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report has the lines `Attacks:`, `Finds:` (or `Finds: none`), `Golden file:` (changed or unchanged) and
  `Time:`
- last: a full `pnpm verify` exits 0, with its proof, as contract section 6 says

## Out of scope

- New functions or parameters; policies (TADP); a rewrite for taste.
