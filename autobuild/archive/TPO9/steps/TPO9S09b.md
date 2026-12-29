# TPO9S09b · The plans of the slots test in smaller sets

## Outcome

`packages/posts/test/slots.test.ts`, "10,000 generated plans over three weeks", judges the same 10,000 plans as today, in
more and smaller sets, so that no set comes near the 5,000 ms limit of a test on a busy machine.
Why: set 1 timed out once at 5,000 ms beside typecheck and lint; alone a set of 2,000 takes 2.1 to 2.7 s.

## Read

- `packages/posts/test/slots.test.ts`, lines 1 to 210 (`arbCase`, `judge`, the `it.each` of the 10,000 plans)

## Owns

- `packages/posts/test/slots.test.ts`: only the `describe` of the 10,000 generated plans and what it needs
- one line at the end of `docs/DECISIONS.md`, beginning `- TPO9S09b: `

## Do not change

`judge`, `arbCase`, any expectation, any timeout, `vitest.config.ts`, anything in `packages/posts/src`.

## How

The plans stay the very same ones: seeds 1 to 5 with 2,000 each. Each test judges a slice of one seed's plans, at most 500
(20 sets or more). A smaller sample under another seed is not the same plans. If drawing the 2,000 plans of a seed costs
little beside judging them, draw them where they are needed; measure it and write both times in the report.

## Done when

- The sets together judge exactly the 10,000 plans of before: the report says how that was compared (for example a hash of
  the plans in order, before and after, by a throwaway script in the scratch folder, not committed).
- A set takes at most 1,000 ms when the file runs alone; the report gives the slowest.
- A planted fault in `slotsBetween` (undone again) still turns the sets red.
- No timeout raised, no plan and no expectation removed.
- `node autobuild/steps/tpo9-checks.mjs step TPO9S08b`, and `node tools/verify.mjs --only typecheck`, `--only lint`,
  `--only check` exit 0. No full `pnpm verify` in this step.

## Out of scope

Every other test; the speed of `slotsBetween`.
