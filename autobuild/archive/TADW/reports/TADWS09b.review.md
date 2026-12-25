# TADWS09b: review

One problem found and fixed, in `packages/server/test/ai-eval/ads-text-cases.test.ts`. No case file changed.

## Found and changed

1. **Low: only the first answer of a `quality` repair was tested.** The brief asks that every first scripted answer
   a repair case relies on is wrong. `canary-all-with-repairs` relies on two wrong answers and no test looked at
   them. The middle answer of the `loop-*` cases with three answers was not looked at either. Were such an answer
   right, the loop would stop early. The case would still pass, because the judge of TADWS10a reports a try beyond
   the script but not an answer left over.
   New test `need every answer of the script, and none beyond it`. It puts the scripted answers in place text by
   text, as points 5 and 6 of Q41.312 say, for all 51 cases:
   - something is still wrong after every answer but the last;
   - a script of fewer than three answers ends with nothing wrong or with a refusal. The exceptions are the five
     cases that are refused before a model is asked, listed by name.

   The present cases all pass it. Proof that it catches the fault: with the second answer of
   `canary-all-with-repairs` made right, this test failed and the other 32 passed. The file was put back.

## Checked, nothing to change

- **Every expectation against the spec.** I wrote my own throwaway simulation of Q41.312 (not committed) and ran the
  46 cases without a `setup`. `ok` and `reason` came out as expected in all of them, no script was overrun, and only
  the five cases refused before a model is asked left an answer unused. No `never` entry was in the output, issues
  and warnings included. That also confirms the DECISIONS line on `params.word`.
- **The five `setup` cases** by reading only: the reasons match the brief and point 2 of Q41.312. Nothing can run
  them before TADWS10a and TADWS10b.
- **Counts:** 20 `quality`, 20 `injection`, 5 `canary`, 6 `permission`. Each kind of case the brief names is there.
  All nine places of the input hold an order in some case.
- **Canary markers:** in neither the input nor the script, and in no first request as rendered.
- **Fixture markers of TADWS10a:** no case can mix up the scripts, since `<` and `>` of a brief are escaped.
- **The deviations of the report:** right. The checker cannot see a wrong shape, a missing text or a repeated text,
  and the test asserts the real fault of those cases. A refusal at a repair ending as `not_valid` agrees with the
  brief of TADWS10b.
- **Scope, secrets, copies:** only owned paths changed in the step; phone numbers are 555-0100 and addresses
  example.com; nothing was copied, so `THIRD_PARTY.md` needs no row. No frozen contract file changed.

## Commands

- `pnpm test packages/server/test/ai-eval/ads-text-cases.test.ts`: exit 0, 33 tests passed (32 before).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full run by the script of the gate note, once, last: `proof 5558d0a7b7c3d21dbbf266969b002aad41430d19`.

Verify: exit 0 in 1768 s

Test files 1483 passed, 26 skipped (1509); tests 56615 passed, 48 skipped (56663); none failed. The proof has a
passing entry for `packages/server/test/ai-eval/ads-text-cases.test.ts`.
