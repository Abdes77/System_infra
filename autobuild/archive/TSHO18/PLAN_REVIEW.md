# Review of the plan of TSHO18

Two read-only critics that did not see the planning (completeness and architecture; step design, models and cost), one round. "S" is the step brief to change.

| No | Kind | Finding | Decision |
| --- | --- | --- | --- |
| 1 | MUST | S07: `accept:run --only verify` always runs out of its 1,000 s here (whole runs take 2,960 to 4,234 s); its parts and the lines typed by the builder prove nothing hard | S07 runs no whole `pnpm verify` and no shards. The one whole run is done at closing by the track session, on the head with `main` merged in (GitHub's run on the draft pull request may stand in: every job green). S07 keeps hard checks of its own: all tests of the package by path, typecheck, lint, check, `pnpm accept:run --only check:selftest --strict`, the documents. One line in docs/DECISIONS.md |
| 2 | MUST | S02: "NFKC then marks dropped" leaves a composed letter with its accent and a decomposed one without | NFKD, then drop marks, for the text, the identifiers and the names alike |
| 3 | MUST | S05, S01: 5 ms cannot hold for a huge input of no stated size | S01 refuses early on a running total of raw length and number of members (`too_large`); S05 states the largest input it generates. The 5 ms stays |
| 4 | MUST | S06 is not told that the settled points of S02 to S04 bind | "Read" of S06 names the rule sections of those briefs; a settled point is questioned in the report, changed only when it breaks the spec or lets private data out |
| 5 | MUST | S02: a joined run of more than 15 digits hides two telephone numbers side by side, or a price or date before a number | Such a run is still searched for a part that starts at a digit group with `+`, `00` or `0` and has 7 to 15 digits; only one unbroken string of more than 15 digits is no hit. Cases for each text |
| 6 | MUST | S02: a letter before the first digit excuses the whole run (`X5 0701234567`) | The letter excuses only the unbroken digit group it touches; the search goes on after it |
| 7 | MUST | S02: `telefon0701234567` | `+` is never excused; calling words count as endings of the letters in front, and get telefon, telefonnummer, ring, nr. Another letter glued in front stays an excuse, because the spec tells people to write a letter before a part number: a line in docs/DECISIONS.md |
| 8 | SHOULD | S02: how a short identifier is compared | By letters and digits too, with no letter or digit directly before or after; `AB 12`, `AB12`, `AB-12` as cases |
| 9 | SHOULD | S05: extra members tried in listings only | All four parsers, every place counted |
| 10 | SHOULD | S03, terms: the seller reads name, country and message of who makes a fixed-price offer; every member reads a wanted list with its company's name; the class is sent at a deal beside the identity numbers and the place; the seller may cancel an auction until the end, with a reason; days in which the other side's account is read-only or shut do not count | Each said in one plain sentence; "shown as a number" is for auctions only |
| 11 | SHOULD | S04: `open` to `accepted` by time is missing though time ends an auction | Added, with a line in docs/DECISIONS.md |
| 12 | SHOULD | S04: nothing opens a planned auction | Comment of `checkBid` and "For later tracks": the caller moves `planned` to `open` by its clock first |
| 13 | SHOULD | S01: shapes left to guess (countries, limits of maker, models, usageMax, priceMax, the form of an e-mail address), issue codes and exported type names not listed | Written out in full; `Issue` exported by that name |
| 14 | SHOULD | The generator of documents stands in a test file | S01 makes `packages/market/test/documents.ts`; S05 reads that |
| 15 | SHOULD | `DealTerms.tax` never null, a listing's price may be null | Decision line, and "For later tracks": the server asks for the tax word before an agreement |
| 16 | SHOULD | Letters of another script that look alike, and an identifier spread over two members, are told to nobody | Decision line and "For later tracks" for the screen text |
| 17 | SHOULD | S03: a wanted search that names nothing | It matches nothing, with a case in `MATCH_CASES` |
| 18 | SHOULD | Finished files of earlier steps are not protected | `protect` in S02 to S05 names them where a later step has no reason to change them (S05 may repair source code a quoted rule proves wrong, never `members.test.ts` or `size.test.ts`) |
| 19 | SHOULD | S05: growth test on refused input is noise; speed file shares a worker in a whole run | Repeat until a reading is over 1 ms; speed read alone is at most half the target |
| 20 | SHOULD | S05's review and S06 buy the same reading twice | S05 has no review of its own; S06 is its review, and says so |
| 21 | SHOULD | S07's review on Sonnet is under the table of COORDINATION section 13 | Opus, high |
| 22 | SHOULD | The reviewer's prompt and RULES tell him to run the whole `pnpm verify` | Each brief says that its commands replace that line |
