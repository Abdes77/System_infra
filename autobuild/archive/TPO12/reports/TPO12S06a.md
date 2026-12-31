STATUS: DONE

# TPO12S06a: A small Google, and the shared cases

## What was built
- `packages/posts-wire-google/test/pretended/google.ts`: `createSmallGoogle(options)`, with `handle`, `fault` and `standing`, in front of `createPretendedNetwork(rulesOf('google_business'), ...)`. It imports `@erp/posts` and `@erp/posts/stand-in`, nothing of `src/`, and was written before `src/` was opened. Options: `people`, `pictures`, `worksForMs`, `listedAfterMs`, `refuses`, `isOldestFirst`.
- `packages/posts-wire-google/test/pretended.test.ts`: 197 tests.
- `docs/research/posting-google.md`: the four facts, from pages opened on 2026-12-25 with the mode `page`. `test/recorded/place/{request,answer}.json` say `true` now; `error-404.json` stays `false`.
- `src/` needed no change: the wire passed every case at the first run.

## Done when
- **Gate**
  - `node autobuild/steps/tpo12-checks.mjs step TPO12S06a` -> `ok`
  - `... kpi` -> `TPO12-K1 recorded answers: 11 of 11 (100 %)`, `ok`
  - `... facts` -> `ok`
  - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> exit 0 each
  - `... verified TPO12S05` -> **fails here**: `autobuild/reports/TPO12S05.verify.md is missing`. The session writes that file (common file, section 4), no builder may. The gate stays red until it is there.
- **Time.** `pnpm test packages/posts-wire-google` -> `Test Files 13 passed (13)`, `Tests 1843 passed (1843)`, 1.81 s.
- **Cases of each stage.** `[at once]` 86, `[7 minutes]` 86, `[strict]` 12, by hand 13 (`[refused text]` runs twice): 197, at least 196 asked.
- **Planted faults in `src`**, one at a time, each restored (`git diff` of `src` is empty):

| fault | fell |
| --- | --- |
| a 500 read as `later` | 30: `server_before` and `server_after` at the sending (text, picture), a change, a removal, the accounts and the facts, and `answers that say nothing`, in both stages |
| `redeem_at` not sent | 5: `an offer arrives as one` (text, picture, both stages), `[link of an offer]` |
| `redeemOnlineUrl` not read | 1: `[link of an offer]` |
| `REJECTED` read as `published` | 2: `[refused text]`, at once and while it works |
| second page of the list dropped | 3: `a look goes through all pages` in both stages, `[oldest first]` |
| second page of accounts dropped | 3: `every account is found, on all pages` in both stages, `[places]` |

  Nine more, tried before the last tidying of the small Google, were found too: the second page of places dropped, the language not sent, `book` sent as `LEARN_MORE`, another end time, the address of a place not read, `blocked` never set, no format header, a `readMask` without `title`, a page token not encoded.

Rule 14: nothing generic in this step.

## Deviations
- **The language is kept by place and instant of a post, not by its number.** When a create acts late and another post is made before it, the late one gets another number than was foreseen, and the two would swap languages. TPO12S06a2 plays exactly that. `[language]` holds it. Two posts at one place in the same millisecond end the test with an error.
- The hours of an event are kept the same way, for the pretended form has only days.
- The names of the shared cases come from a plain loop: `$name` of `it.each` is cut at 40 signs, and mode `step` did not find one of them.
- A place in nobody's table is 404 below `localPosts` (its parent cannot be right) and 403 by its name, as the pretended network says. No page answers the second (`place_by_name`).

## Known limits of the small Google
- A post that is still `PROCESSING` while its removal acts late cannot be told: a look by id, a change and the list with the newest first stop the test with an error, and the list with the oldest first leaves it out. No case here meets this.
- It refuses what our wire never sends though Google may take it: other buttons, `filter`, `orderBy`, a page size over the most.

For TPO9: no fault of the pretended networks was found.

Finding for the keeper: `git diff ec29d6a12 HEAD -- packages/posts` holds only what belongs to `removedIsEmpty` and `someId`. TPO9 since `ec29d6a12`: `comments.fields.read` takes the account as a third argument, with stricter rules, and a stage may have `fieldsSaid`; `linkedin.json` has other limits; the rest is comments. This wire has no `comments`, so it follows none of it.

Skipped: none. Google's interfaces were not called. The five new questions stand under `## For the live check`: one for the live tool, four by hand.

Plan changes needed: none.
