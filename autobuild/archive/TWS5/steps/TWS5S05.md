# TWS5S05 · `readKnowledge`: the one way to read the knowledge base

## Outcome

`packages/server/src/knowledge/read.ts` exports `readKnowledge(db, reader, ask)` exactly as the common file's contract declares it (Q45.503,
Q45.504), with `KnowledgeAsk`, `KnowledgeAnswer`, `KnowledgeReader`, `BusinessProfile`, `KnowledgeImage`. Whoever reads the business's facts from now on
reads them here, and gets no fact that its reader may not have. Nobody calls it yet (TWS5S06 does).

**1. Who may read.** In this order: `assertKnowledgeReader(reader)` (throws before anything is read); the feature `knowledge.core` of
`db.tenantId`; the setting. Off, or an unknown tenant: the empty answer (`facts: []`, `profile: null`, `images: []`, `website: null`, `pages: []`,
`withheld: 0`, the fixed revision of "nothing"), no tenant query. The feature comes from the shared `runtimeReader()`
(`middleware/tenant-state.ts`, kept 30 s, as `extract.ts` uses it), with a test seam `readHooks.runtime` shaped like `extractHooks.runtime`.
Then `mayLeaveAt(sends, reader)`: `nothing` → empty lists, `profile: null`, `website: null`, `pages: []`, and `withheld` = all active facts;
`public` → `audience = 'public'` only; `all` → both. **The audience is a condition of the SQL**, never a filter afterwards; archived facts and
hidden pictures are never selected.

**2. One read transaction, at most three queries** (`db.read` once; the feature is no tenant query):
   1. the state, always, and always first: the setting (the SQL of `may-leave.ts` as a sub-select), the digests of item 4, the count for
      `withheld`, the profile row, the website; 2. the facts, when asked; 3. pages and pictures, when asked (one query, two JSON columns).
   The state first: a change between two queries then gives an old revision with newer facts, so the caller reads again; the other order
   would hide the change. The second and third query repeat the audience condition from the first one's result.

**3. What the ask means.**
   - `core: true`: pinned facts and `CORE_CATEGORIES`, at most `MAX_CORE_FACTS` (60), in today's order (pinned kept first at the cap, then
     display order). `limit` does not touch them.
   - `query`: today's search (`searchTerms` as quoted prefixes, `askedCategories`, `rankFacts`, 4,000 characters read), best first, `limit` default 8,
     clamped to 1..20 as today; `categories` beside it narrows the search. Nothing to search for: no facts.
   - `categories` without `query`: every fact of these categories in display order, at most `limit` or 500. Names that are no category are
     ignored; an empty list gives no fact, never all.
   - Several at once: core first, then the others not yet there. None of the three: `facts: []`.
   - `byPerson`: `edited_by` is set or the origin is `manual` or `answer`. `sourceUrl`: `page_url`. `takenAt`: ISO or null. No other column leaves:
     no quote, no person's id, no `audience`.
   - `profile`: `readProfile`'s fields without the cleared ones; `logoId` left out when its picture is hidden or gone. `images`: not hidden, at most
     100, role `logo` first, then the larger area, then id.
   - `website: true`: the oldest source of kind `website` (`{ url, host }`) and its pages in state `read` or `unchanged`, `https:` only, at most
     200, shortest path first, then address. Not asked: null and `[]`.
   Move the SQL of `retrieve.ts` here as it is, with the audience condition added (bound parameters only; no user text reaches `to_tsquery` but
   the words of `searchTerms`). `retrieve.ts` keeps its own copy until the next step swaps it.

**4. `withheld` and `revision`.**
   - `withheld` counts the tenant's active facts this reader may not have, whatever it asked. It must not depend on the question: "one match
     was left out" for the word "salary" would tell a public reader that such a fact exists.
   - `revision` is the SHA-256 (hex, `node:crypto`) of a versioned JSON list: what the reader may have (`nothing`, `public`, `all`); a digest of
     `id:version:updated_at` of every active fact **it may have**; version and `updated_at` of the profile; the same digest of the pictures not
     hidden; the website's address; a digest of the page addresses. It does not depend on the ask, so `readKnowledge(db, reader, {})` is a cheap
     "has anything changed".
   - It changes when a visible fact is written, archived, restored, pinned, moved or changes its audience, when the profile, a picture, the
     website or its pages change, and when the feature or the setting changes what the reader gets. `updated_at` is in it because a tenant
     restore can bring a version number back with another text.
   - **A change that touches only internal facts does not change the revision of a reader that gets public ones.** The number of withheld
     facts, the setting's word and the internal digest are not part of it. `nothing` has one fixed revision.

## Read

- `autobuild/steps/TWS5-common.md`
- `packages/server/src/knowledge/{retrieve,readers,may-leave,settings,profile}.ts`; `packages/server/src/knowledge/extract.ts` lines 84 to 102 (the seam)
- `packages/server/src/middleware/runtime.ts`; `packages/knowledge/src/rank.ts`
- `packages/server/test/knowledge/support.ts`; migrations 3700 to 3702, 4540 to 4542, 3790
- `docs/design/part-45.md` lines 190 to 232

## Owns

- `packages/server/src/knowledge/read.ts`; exports in `packages/server/src/knowledge/index.ts`: behind the file's last line, after one comment line (TKNW2 adds in the middle): `readKnowledge`, `mayLeave`, `websiteReader`, `replyReader`, `advertisingReader`, `finderReader`, `assistantReader`, `extractReader`, and the types `KnowledgeReader`, `KnowledgeAsk`, `KnowledgeAnswer`, `MayLeave`, `BusinessProfile`, `KnowledgeImage`, `KnowledgeAudience`. Not exported: `searchReader` (its one user is the procedure, which imports `readers.ts`), `KNOWLEDGE_READERS`, `defineKnowledgeReader`, `assertKnowledgeReader`, `readHooks`
- new test `packages/server/test/knowledge/read.test.ts`; an optional `audience` in `seedFacts`

## Do not change

- `retrieve.ts`, `extract.ts`, `model.ts`, the recorded answers, `readers.ts` (its seven entries).

## Interfaces

- Provides `readKnowledge` to TWS5S06, the measurements and the tracks TWS4, TWS11, TWS14, TWS16, TADA, TLFP, TSI5.

## Done when

- `Verify: exit 0` (common file) is in the report
- `pnpm test packages/server/test/knowledge` passes with `read.test.ts`, real database, one world seeded once, about 20 s or less:
  every registered reader by every setting, two tenants, facts of both audiences in a core and in another category, pinned and archived ones; for each ask of item 3 alone and combined
- cases for `withheld` and `revision`: each change of item 4 one by one, for a public and a members' reader; the same revision after an edit, a new, an archived internal fact and after `public` → `all` for a public reader; `withheld` the same for a question that matches an internal fact and one that does not
- a case counts the calls of `tx.query` for the largest ask through a wrapped `TenantDb`: at most 3, one `db.read`
- a forged reader (`{ key: 'assistant', speaksTo: 'members', toModel: false }`, a spread copy) throws and no query ran; the feature off gives the empty answer and no tenant query
- `grep -nE "audience" packages/server/src/knowledge/read.ts` shows the condition in every statement that names `knowledge_items`

## For the reviewer

This is the step a leak would come from. Remove the audience condition of each statement in turn and see a case fail. Check that nothing in
the answer or in the revision tells a public reader that an internal fact exists beyond the number `withheld`.

## Out of scope

- The old names (TWS5S06), speed at 5,000 tenants (TWS5S12), a member's or an API procedure of its own.
