# Review of TWS5S01

## Problems found and fixed

All are of one kind: changes of today's behaviour that no recorded case noticed. The recording is frozen from the next step
on, so TWS5S06 could have made them unseen. I made each change in `retrieve.ts`, saw all 126 cases pass, restored the file and
added cases.

1. **Medium: the order of the categories in the query of `coreFacts`.** Every core fact of the capped tenant is of category
   `services`, so dropping `array_position($3::text[], category)`, reversing it or ordering by the name passed. The
   builder's report says the order of the three queries was seen by a case; for this part it was not.
2. **Medium: manual and import facts are equal in that order.** `origin` in place of `origin = 'website'` passed, because the
   only cut fell among website facts.
3. **Low: a limit that is no finite number** (`NaN`, `Infinity`) gives the default 8. Giving 1, or the maximum, passed.

Changed, in `packages/server/test/knowledge/old-names.test.ts` and `old-names.recorded.json`:

- a fourth tenant, `mixed`: 95 core facts of four categories and all three origins, whose cut at 60 falls among the
  manual and import facts of `licenses` (`coreFacts mixed`);
- `retrieve capped: zinc` with the limits `NaN` and `Infinity`;
- `retrieve mixed: hours, licenses and financing limit=20`: three asked categories, each with more facts than one may add. It
  is the only case that fails when the look-up counts over all asked categories together.

The recording was written again from the untouched code: 130 cases, the 126 earlier ones unchanged, and a second writing gave
an identical file. One line for this is added to `docs/DECISIONS.md`.

## Checked

- 19 small changes of `retrieve.ts` against the new recording, one at a time, among them the two the brief names (`origin =
  'website'` dropped from an order, a returned key dropped): 18 make a case fail. The other hands the word matches to
  `rankFacts` in reverse; `rankFacts` sorts them itself, so the answer is the same. The file is restored (`cmp`).
- `seedFacts` is the former `seed`, unchanged; the cases and assertions of `retrieve.test.ts` are unchanged.
- No product code differs between the base commit and the working tree, so the recording is of today's code.
- With the recording missing, or holding a case the test does not run, the test fails.
- The plain member is really no administrator (`knowledge.items.list` answers 403), and the tenant without the feature
  answers 404 `NOT_FOUND`.
- No stub, no secret, no copied third-party file, no frozen contract file changed.

## Commands, after the changes

- `pnpm test packages/server/test/knowledge/old-names.test.ts packages/server/test/knowledge/retrieve.test.ts`, twice:
  2 files and 142 tests passed each time, without `KNOWLEDGE_RECORD`.
- The `node -e` count of the brief: exit 0. `git diff --name-only HEAD -- 'packages/*/src/*' apps tools`: empty.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again, as `autobuild/steps/TWS5-common.md` says for a reviewer. The builder's run is in
  `.tmp/TWS5S01-verify.log` (`exit 0 in 1782 s`) and is from before my changes, which touch only this test, its
  recording and `docs/DECISIONS.md`.
