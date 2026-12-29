STATUS: DONE

Built: `packages/server/src/knowledge/read.ts` (`readKnowledge`, the types of the contract, the test seam `readHooks`), the exports at the end of
`knowledge/index.ts`, an optional `audience` in `seedFacts`, `packages/server/test/knowledge/read.test.ts` (51 cases). Nobody calls it yet.

Done when:
- `Verify: exit 0` below (third full run, see there).
- `pnpm test packages/server/test/knowledge`: `Test Files 11 passed (11)`, `Tests 347 passed (347)`, 33 s. `read.test.ts` alone: 50 of 50 in 12.5 s
  before its last case was added. All 7 readers at 3 settings for 19 asks (each part of item 3 alone and combined), a second tenant with the same
  words, facts of both audiences in core and other categories, pinned and archived ones; caps and orders in a third tenant; the same answers
  as `coreFacts` and `retrieveKnowledge` for the 36 recorded questions while every fact is public.
- `withheld` and `revision`: 31 changes in order, each checked for `replyReader` and `assistantReader`: public fact new, edited, moved (place and category),
  pinned, archived, restored, another text under the same version, audience both ways; internal fact new, edited, pinned, archived (public revision
  the same); profile, pictures, pages, website; the setting between `off`, `public`, `all` (`public` to `all` keeps the public reader's). `withheld`
  is the same for all 19 asks, "salary" (only internal facts have it) among them.
- Queries: the largest ask is 1 `db.read` and 3 `tx.query`, an empty ask 1 and 1, counted through a wrapped `TenantDb`.
- Forged readers (`{ key: 'assistant', speaksTo: 'members', toModel: false }`, a spread copy, a string, undefined) throw; no query, no feature read.
  Feature off and unknown tenant: the empty answer, no tenant query.
- `grep -nE "audience" packages/server/src/knowledge/read.ts`: lines 167 and 170 (state statement, count and digest of the public facts) and
  210 (facts statement, `audience = any($2::text[])`). `knowledge_items` is named at lines 173 and 209 only, one per statement. The state
  statement also counts and digests all active facts: only the count (for `withheld`) and, for a reader that may have all, the digest are used.

For the reviewer: each audience condition was removed in turn: 6, 3 and 4 cases failed. 17 further changes to the source (archived, hidden, https,
time in the digest, withheld count in the revision, limits, order, each part of the revision) also failed cases; one, the website's
address left out of the revision, passed at first, so a case for it was added, and it fails now.

Verify: exit 0 in 1897 s
(Third full run: `Test Files 1582 passed | 26 skipped`, `Tests 62652 passed | 48 skipped`. The first two ended with exit 1 on time limits outside
the track: `tools/kpi/test/kpi.test.ts` "runSuite" (10 s hook) in both, `request-path.test.ts` "a locked tenant answers 402 ..." (5 s) in the
second. Both files pass alone. Before the third run I deleted 47 closed test tenants with `tools/db/prune-test-tenants.mjs --all`
(`docs/HOWTO.md`) and ran `vacuum analyze` on the local `erp_test`; whether that helped is not shown, so they can come back.
Rows TWS5-05-2 and TWS5-05-3 in `autobuild/FINDINGS.md`.)

Reused: `searchTerms`, `askedCategories`, `rankFacts`, `byDisplayOrder` of `@erp/knowledge`; the SQL of `retrieve.ts`; `AI_SENDS_SQL`, `aiSendsOf`,
`mayLeaveAt`; `profileOf`; the shared `runtimeReader()`. No search for outside code: nothing here is generic.

Deviations:
- `profile.ts`: `profileOf` and `StoredFields` are now exported, so that the profile is read in the state query by the same rules as `readProfile`.
- The parts of a fact ask are one statement over one sub-query `given`, not the separate statements of `retrieve.ts`: three queries in all need it.
- Choices in `docs/DECISIONS.md`: `limit` beside `core`, an empty `query`, `{}` for a profile that does not exist yet.
- `THIRD_PARTY.md` has a row for the search moved into `read.ts`.

Skipped: none.

Note for TWS11 and TWS14 (TWS5-05-1 in `autobuild/FINDINGS.md`): asking for a new crawl puts all pages back to `queued`, so until it ends `pages` holds
only what this crawl has read so far.
