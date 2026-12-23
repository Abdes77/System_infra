# Review of TADPS02c

No case of the step was wrong. Missing were 8 rule sets, 6 attacks and one test; all are added. One defect outside this step still needs a mend before TADPS08b (last section).

Reviewed on: Opus 5.6

Changed after the full run: `packages/server/test/advertising/policies/attack-cases.test.ts`, `packages/server/test/advertising/policies/cases/attacks.json`, `packages/server/test/advertising/policies/cases/rule-sets.json`

`docs/DECISIONS.md` has two new lines. No frozen contract file changed. No case that was there before was changed.

## Found and fixed

1. **Medium: a check that forgets a name of a signal passed every case.** No good rule read `clicks`, `dayOfMonth`, `recentRate`, `beforeRate`, `score`, `median` or `metric` (Q41.1315). Added R-135 to R-140, good rules that together read every name of every signal and compare names with names, so that their types count too. A new test asks this for each signal and level.
2. **Small: no bad case depended on the type of the sample value alone.** Added R-141 (`gt` between two names that are true or false) and R-142 (`contains` between two numbers), each asked for by the test.
3. **Medium: attacks that were missing.** I wrote twelve of my own first. The list held most of them. Added, some found while comparing with the briefs:
   - A-93 (TADPS07b): a legal condition that throws only when both rates are unknown. Tried with `evaluate`: two nulls count as text, and `lt` on text throws. A-16 needs a set the check refuses; this one passes it.
   - A-94 (TADPS08b): the most aggressive legal set, on a whole day.
   - A-95 (TADPS05b): a start that failed begins the slow start.
   - A-96 (TADPS05b): an account connected twice, so that the closed row between has no pace to hand on.
   - A-97 (TADPS05d): two launches at once, each of which fits alone.
   - A-98 (TADPS12b): a tenant's rule removed and written anew under the same number.

## For the builders of TADPS05b and TADPS12b

A-96 and A-98 ask for slightly more than the spec's words. Each has a line in `docs/DECISIONS.md`.

- **TADPS05b:** Q41.1306 takes the pace from "the last closed row". It must be the last closed row that has a `first_active_at`. Else an account held to 12 may begin at 857.
- **TADPS12b:** `remove: true` deletes the row. If the next rule is number 1 again, the claim, which compares numbers only, lets a raise of the removed rule pass.

## Checked

- **Rule sets.** I wrote the check a second time from Q41.1310, the brief of TADPS06a and the step's lines in `docs/DECISIONS.md`, on the real `parseExpr` and `evaluate`, in a throw-away script. All 134 cases of the step agree, and so do the 8 new ones.
- **Attacks.** I read all 92 against the brief of the step that runs each, and checked the amounts of the pace attacks by hand. A-5 agrees with PV-13. Every attack the brief names is there.
- **Commands.** The two test files pass (58 tests). `scope`, `free`, `frozen` (255 cases compared), `attacks --complete` and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0. I did not run the full `pnpm verify` (contract section 1).
- `verified TADPS02c` failed before this report existed, only because the line "Changed after the full run:" was missing. I did not run it again after writing the report.
- **Copied code.** None, so `THIRD_PARTY.md` needs no row.

## Still open: mend before TADPS08b

The builder's finding TADP-F2 is right; I ran `attacks --step TADPS08b` and got `attackCase('A-0') names no case`. The literal is in `packages/server/test/advertising/policies/cases.test.ts`, a file of TADPS02a that this step may not change. Until that id is passed as a variable there, the gates of TADPS08b, TADPS05c, TADPS11b, TADPS14 and TADPS16a cannot pass.
