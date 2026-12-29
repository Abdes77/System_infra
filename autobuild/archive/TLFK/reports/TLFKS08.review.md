# Review of TLFKS08

`packages/finder/src/share.ts` is right and was not changed. Three things it promises were held by no test: breaking the code on purpose left the gate green. The tests are now in `packages/finder/test/share-run.ts` (22 lines added).

## Found and changed

1. **Medium: no test proved that the numbers come from the `rule` argument** ("its numbers as data"). With 4000, 2000, 1000 or 200 written into `shareOf`, every test passed. Added: a case with five other numbers, with both edges of the places and of the approaches.
2. **Medium: the test "is exact when a product passes 2^53" proved nothing.** With plain numbers in place of BigInt it passed too, because the chosen budget happens to round to the same amount. Added: two amounts where plain numbers answer one unit more.
3. **Low: a recorded decision without a test.** Basis points that are not whole are rounded down, and not a number counts as 0. Without the rounding `BigInt` would throw. Added: staff shares of 2500.9 and of not a number.

## Found and left

- **Low:** a `minApproaches` that is not a whole number makes `BigInt(rule.minApproaches)` throw. The brief says nothing about a malformed rule, and a loud error is defensible. The step that lets staff write `finder_defaults` / `share_rule` has to accept whole numbers only.

## Checked

- The order of the rows, the cap and the lower limit against the brief and design 4.2 and 9.3; every number under "Numbers to hold" is in a test.
- 15 deliberate faults in `share.ts`, one at a time, run against `share.node`: 14 now fail the test. The one left (capacity x price in plain numbers) changes no answer: that product is rounded only from 2^53 on, where it is above every budget.
- The two decisions of the builder agree with the brief, and their lines stand at the end of the section of track TLFK in `docs/DECISIONS.md`.
- Plain Node loads `src/share.ts`; no file outside the step changed; no frozen file changed; nothing was copied, so `THIRD_PARTY.md` needs no row.

## Commands, on the final code

- `node packages/finder/test/gate.mjs purity surface internal internal.node share share.node`: exit 0, `gate ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm verify` and `pnpm test:e2e` were not run (rule of the track).

Decisions: none new.
