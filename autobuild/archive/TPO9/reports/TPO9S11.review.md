# TPO9S11 · Independent review

Reviewed: `git diff c1130b5ae d33e23594` (84ea1fda2 and d33e23594). The code of the sample wire was right. The written rule was not, and the shared case left two ordinary answers open. No frozen contract file was changed.

## Found and repaired

| # | How serious | Problem | Repair |
| --- | --- | --- | --- |
| 1 | medium | The table in `docs/ARCHITECTURE.md` made a further page or an entry without an id `unclear` only where *neither* our app nor the account has an entry. A wire built from it would answer an entry with the Page's id although ours may stand on the next page, and the next write would cut off ours. The sample wire already answers `unclear` there, and a test holds it. The comment in `wire.ts` did not name the entry without an id | Table and comment have an order now ("the first row that fits counts"); `docs/HOWTO.md` says to prove these two answers by recorded answers |
| 2 | medium | The shared case passed two wires that block a first connection for good: one that is `unclear` for our own empty list, one that is `unclear` because *another* app does not say its fields | Two checks at the end of `keepsFields`, one planted wire for each |
| 3 | low | The shared case never met Meta's form: only a wire in a form of the test's own ran through it | The sample wire of Meta passes the case, and is found at `the id page-1` once it ignores the account |
| 4 | low | No test held that `paging` with cursors and no `next` is no further page, or that another app without fields does not count | A test in `test/walk/beside.test.ts`; the sample wire was right already |
| 5 | low | "`write` replaces the whole list" stood as a fact; no page of Meta says so | "has to be taken as replacing (Meta does not say)" in `wire.ts` and `docs/ARCHITECTURE.md` |
| 6 | low | `docs/DECISIONS.md` calls a field too many harmless. If every entry carries the Page's id, another app's fields are written for ours too, and Meta may refuse one that needs a permission we lack | A line of its own; it stops our write and loses nothing |

The table in `TPO9S11.md` has the fault of number 1 too. It was left as written; `docs/ARCHITECTURE.md` counts.

## The builder's additions

- **The parent's id counts:** right. The Page behind an Instagram account is the one that can be asked. A Facebook Page has no parent, so nothing changes there.
- **Our own entry without `subscribed_fields` is unclear:** right. The reference says the field is added to each entry, so its absence is no "none".
- **A further page or an entry without an id is unclear while ours is not seen:** right. One ordinary case can stay blocked: a Page with more apps than one page of the answer holds, on which ours is not installed. `fields.request` cannot ask for a second page. See below.
- **An entry with the account's id and an empty list is unclear:** kept, and it is the weakest rule. I found no field it saves: a list that is said to be empty holds none. It is not an ordinary case, because `subscribed_fields` is required in the POST and the id already contradicts the reference. It is the first rule to loosen once a live Page was seen.

A first connection is not blocked: a Page with nothing installed, one with other apps only, and our app with an empty list all give `[]`.

## Can a field still be lost?

Not by `read` followed by `write` as the comment says, for any answer either page of Meta describes. Two ways remain outside this step:

- An answer with our app's entry *and* one with the Page's id gives only ours. Neither page describes such a mix.
- `subscribeLeads` in `packages/ads-wire-meta/src/leads.ts` writes `leadgen` alone. If POST replaces, and posts and ads use the same Meta app, it cuts off the fields of posts. The same can happen when two parts read and write at the same moment. Nothing was changed there; whoever joins the two has to settle it.

## Meta's pages

Both were read in full on 25 December 2026. The claims hold: the guide's only sample answer of the GET has `"id": "{page-id}"` and no `subscribed_fields`; the reference says "A list of Application nodes" and adds `subscribed_fields` to each. Neither says whether POST replaces or adds. The guide also says that a Page without apps gives an empty data set, which supports `[]` for a first connection.

## Other checks

- `fieldsSaid` is optional: stages without it compile and leave the case out. A `read` with two parameters compiles and is found.
- A wire that ignores the account is found by the case, in the test's own form and in Meta's.
- 84ea1fda2: the five calls are awaited, with runs and expectations unchanged. No dropped `fc.assert` is left in `packages/posts/test`.
- No test, limit or expectation was loosened.

## Left

- What a live Page answers, and whether POST replaces: TPO10. If it answers like the guide's sample, `read` is always `unclear` and the rule has to change.
- The shared case does not ask about a further page or an entry without an id, as the documents say.

## For a wire track

Take the account as the third parameter of `fields.read` and follow the table in `docs/ARCHITECTURE.md` from the top; the first row that fits counts. Look for our app's id first, then whether the answer is whole, then for the id of the account or its parent. Only `paging.next` means a further page; cursors alone do not. Never let what another app leaves out make the answer `unclear`. Ask for a long page (Meta's `limit`, to be checked on a live Page), or a Page with many apps stays `unclear`. Set `fieldsSaid` on the stage, and prove a further page and an entry without an id by recorded answers. The caller writes what it read together with its own fields, and nothing after `unclear`.

## Commands, after the last change

| Command | Exit |
| --- | --- |
| `pnpm exec vitest run packages/posts` | 0 (20 files, 3740 tests) |
| `node tools/kpi/posts.mjs --only KPO3 --gate` | 0 (accepted and refused 0, exceptions 0) |
| `pnpm test tools/kpi/test/posts.test.ts` | 0 (99 tests) |
| `node tools/verify.mjs --only typecheck` | 0 |
| `node tools/verify.mjs --only lint` | 0 |
| `node tools/verify.mjs --only check` | 0 |

The full `pnpm verify` was not run, as ordered.
