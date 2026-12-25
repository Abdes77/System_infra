# Review of TLFKS10

No changes needed.

## Checked

- `scoreOf` against Q39.110, design 9.3 and the brief: rounding down in whole numbers, no questions gives 1000, `fit` at the line and with every `must` right, own members only, the order of `because`. The signatures match the brief.
- `orderOf`: `hash53` of plan id, U+001F and key. The test works out the expected values with its own BigInt loop, not with the code under test.
- The decision that a stored value other than `yes` or `no` is `unknown:<key>`: agrees with the type `Answers` and changes neither score nor fit. It is in `docs/DECISIONS.md`, at the end of the section of track TLFK, as in the report.
- Each case named under "Done when" has a test with a real assertion, in happy-dom and in node.
- The tests catch faults: seven changes made to `src/score.ts` one at a time (line compared with `>`, rounding to nearest, inherited members read, `must` ignored, U+001F left out, `no` not counted as wrong, `unknown` counted as wrong) each failed `gate.mjs score`. The file was put back each time.
- Scope: only the four owned files, the decision line and the step's report changed. No frozen file, no copied code, no stub, no secret.

## Commands

- `node packages/finder/test/gate.mjs purity surface internal internal.node score score.node`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm verify` and `pnpm test:e2e` were not run, as the rules of the track say.
