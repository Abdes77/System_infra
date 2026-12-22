# TADVS01A: review

One missing case found and added. No expected answer was wrong.

## Found and changed

1. **Missing case, low to medium.** `starts.json` delivered an event twice with 100 runs left and with none left, but not with
   exactly one left. `startRun` asks for the month's limit before it looks at the unique trigger key
   (`packages/server/src/workflows/runs.ts`), so a second delivery that got that far would answer `limit` and raise
   `skipped_limit` for an event that had its run. Q41.2006 wants one run and "nothing more". Added `twice-runs-last`: one run
   started, nothing skipped. The list now has 74 cases (the builder's report says 73).

Changed after the full run:
- packages/server/test/advertising/reach/cases/starts.json

## Checked

- **Expected answers worked out again from the requirements**, then compared by a scratch script (not in the repository): all 69
  report readers, among them all twelve of `other_credential`, and what starts, is skipped or writes nothing in all 73 starts. No
  difference. The input values of the starts and the 61 event workflows with their paths and codes were read through against
  section 4 of the contract, Q41.2001 to 2003 and the brief: nothing wrong.
- **The order of the answers** against `rpc.ts`, `stage.ts` and `session.ts`: session, stage, feature, then right. `restricted`
  lets a read through, `shut` does not. A session of another tenant is `UNAUTHENTICATED` before the stage is looked at.
- **The builder's choices in `docs/DECISIONS.md`** against the code: an input that is no text is left out, as `keptInputs` of the
  webhook does; a repeated value is reported at its list, as `uniqueList` does; issues are sorted as `compareIssues` sorts; the
  index holds enabled workflows only, so a disabled one writes nothing.
- **What the brief asks for at least**: every item of the three lists has a case.
- **The tests**: they assert the "Done when" items, nothing is skipped or mocked. `cases.ts` imports only types of the product and
  keeps an own `__proto__`.
- **Scope**: no product code, no frozen contract file and no copied file in the step; nothing for `THIRD_PARTY.md`.

## For the later steps

- `advertising.core` and `advertising.public` stand in `report-readers.json`, because the brief asks for the features there.
  `C free` reads code files only, so its `ok` says nothing about the JSON.
- With one run left and two workflows on the topic, one starts and one gets `limit`. Which one is not settled by any text, so
  there is no case for it.

## Commands, after the change

- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach/cases.test.ts`: ok (exit 0)
- `node autobuild/steps/tadv-checks.mjs free` and `scope`: ok
- `node tools/verify.mjs --only typecheck`: ok in 25.2 s; `--only lint`: ok in 3.9 s; `--only check`: ok in 74.2 s
- The full `pnpm verify` was not run: the brief and section 1 of the contract forbid it to the reviewer.
