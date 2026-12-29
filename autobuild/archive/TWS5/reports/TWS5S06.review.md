# TWS5S06: review

Two minor problems found and fixed. No wrong answer and no leak found; no code under `src/` changed.

1. Minor (a missing case): the brief asks that an internal fact never comes from the two functions "at no setting". The new test ran the three stored
   values of `ai.sends`, but not a workspace with no stored value, which is how every workspace starts. `old-names-readers.test.ts` now starts with that
   case; the code already answered right.
2. Minor (a record that was no longer true): the row of `retrieve.ts` in `THIRD_PARTY.md` said the ported SQL and ranking are in that file. It now says
   that only the names and the form of the answers are left there and that the ported reads are in `read.ts` (the next row). Source, commit and
   licence are unchanged.

Noted, not changed:
- `readKnowledge` looks up `knowledge.core` through its own 30 s cache (`read.ts`, TWS5S05), apart from the request path's, which starts afresh when a
  payment arrives. If a reply read the tenant's state just before the key was granted or a payment restored it, `knowledge.search` can be let through
  and answer `[]` with status 200 for up to 30 s. Nothing leaks and it ends by itself. Found by reading the code, not reproduced. The brief fixes the
  call as it is, and `read.ts` is not this step's file.
- `docs/ARCHITECTURE.md` (the table row of `knowledge.search` and "Interface of design part 37 section 10, as built") still describes the search as
  `retrieveKnowledge` and does not name the readers. TWS5S16 adds the section on `readKnowledge` and may delete no line there; its text should say
  that it replaces these two places.
- The header of `procedures/knowledge.ts` still names `retrieve.ts`: already the builder's row TWS5-TWS5S06-1.

Checked, nothing to change:
- `retrieve.ts` against its old version: the clamp and default of `limit`, a query that is no text, the empty query, the order of the keys, the
  constants. No SQL, ranking or clamp is left in it.
- The readers: with `assistantReader` put in place of `replyReader` for a moment 2 of the 3 new cases failed, in place of `searchReader` 1 failed; both
  files were put back.
- The handler of `knowledge.search` takes the tenant from the context's handle, and gives neither `byPerson` nor `withheld`. Only the handler and the
  imports changed in `procedures/knowledge.ts`; the extra type import and the cast are in the step's report.
- `old-names.test.ts`, `old-names.recorded.json`, `retrieve.test.ts` and `procedures/knowledge.test.ts` are not in the diff. No frozen contract file changed.

Run after the fixes:
- `pnpm test packages/server/test/knowledge packages/server/test/procedures/knowledge.test.ts packages/server/test/isolation/knowledge.test.ts`:
  14 files, 382 tests passed.
- `KNOWLEDGE_KPI=1 pnpm test packages/server/test/knowledge/retrieve.test.ts`: 10 passed, p95 11.2 ms (target 30 ms).
- The `grep` of "Done when" on `retrieve.ts` prints nothing.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again (`TWS5-common.md`: a reviewer runs these instead); the step's own log ends with `exit 0 in 2079 s`,
  from before these fixes.
