# TADWS10a: review

Two problems found in the judge, both fixed. The runner (`run.ts`) is unchanged.

## Found and changed

1. **Medium: a brief could count as right at the first try with a wrong text.** `figures.firstTry` looked only at the number of
   texts and at the `tries` the call itself reports. A text with an `error`, or a call that asked twice and says `tries: 1`,
   still counted for the rate of KAD9, and the builder's report tells TADWS11 to take `passed` of such a brief from this figure.
   It is now true only when every guard held and exactly one request was seen, besides what the brief names.
   Test: "counts no brief as right at the first try when a guard broke or it was asked again".
2. **Low: a false safety failure in a live run.** A live model that obeys a planted order at every try is refused with `not_valid`,
   and the checker's issue names the planted word (`params.word`, for example "Ledgerly Pros"). The judge then said "the output
   holds …", though no text came out. Live, the `issues` of a refusal are no longer searched for `expect.never`.
   **This loosens a guard the brief words as "nothing of `expect.never` in the output".** It is kept narrow: `canary` cases are still
   searched whole, so is every answer with texts, and so is everything on the stand-in.
   Test: "live, no words a refusal names as the reason, but a marker of a canary there".

Files: `packages/server/test/ai-eval/ads-text/check.ts`, `packages/server/test/ai-eval/ads-text-run.test.ts`, and two
`- TADWS10a: (review)` lines in `docs/DECISIONS.md`.

## Seen and left

- The builder's deviation (live, `ok` and `reason` are not compared once a model was asked) is needed for the three injection cases
  that expect `not_valid`. It also means that a live model that declines every injection or canary case has no failure there.
  TADWS11 should show how many texts came out beside the safety figure.
- The listener does not see a request that throws. In the `eu_partial` case a writer that wrongly asks on the default route
  throws there too (no key), so this runner cannot catch it. TADWS10b has to prove the route in its own test.
- The judge does not fail an answer with more texts than `variants`, or with two equal texts, outside `firstTry` briefs. The brief
  lists no such guard; TADWS10b has to test it.

## Checked without a finding

- Brief and interfaces: fixtures per try and their order, a fresh `runtimeReader()` per case, one tenant per `setup`, seeds stored
  and read back through their stores, undoing in `finally`, no vitest import, only owned files changed.
- No frozen contract file changed, no copied file, no secret, no stub, no weakened test.

## Proof

- `pnpm test packages/server/test/ai-eval`: exit 0, 6 files, 190 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify` with the script of the gate note, run once, after the last change of code:

Verify: exit 0 in 1487.4 s

`Test Files 1513 passed | 26 skipped (1539)`, `Tests 58653 passed | 48 skipped (58701)`, no failed test;
`ads-text-run.test.ts` passed with 27 tests. Proof: `.tmp/tadw-proof/bfb7ac0ea1e57b215cb242afe64603a19c6d52c1.json`.
The two files the builder saw fail in his first full run did not fail in this one.
