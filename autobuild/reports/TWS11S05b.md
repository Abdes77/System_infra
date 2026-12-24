STATUS: DONE

# TWS11S05b · Into the crawl: every page read fills the profile

Verify: exit 0 in 2364 s

## The full runs

Two. The second is the proof: it ran from 04:16:49 to 04:56:13 UTC on 24 December 2026, and no file of the step changed after it started.

1. 2,382 s, `exit 1` at `pnpm test`, database rebuilt just before (736 MB to 26 MB). 78,773 tests passed. Two failures, both outside this step and both known; right after, the two files passed together (86 of 86). Finding TWS11-S05b-1. Log: `.tmp/TWS11S05b-verify-1.log`.
   - `tools/kpi/test/kpi.test.ts`, `beforeAll` of 'runSuite', its 10 s hook limit (as TWS11-S05a-3).
   - `packages/server/test/knowledge/profile.test.ts`, "writes the first profile, then merges into it": it refuses `555` anywhere in audit rows that hold random ids, and this run's tenant id ended in `f12b7555a4` (as TWS11-S05a-6). No value was in the rows. The file is TWS5's and was not changed.
2. 2,364 s, `exit 0`. `Test Files 1926 passed | 27 skipped (1953)`, `Tests 78778 passed | 50 skipped (78828)`; typecheck, lint and check ok. Log: `.tmp/TWS11S05b-verify.log`. **The database was not rebuilt before this run**: `fresh-db.sh` refused, because it took the shell command that also held the words `pnpm verify` and `vitest` for a running test. The run used the database the first run had left.

The coordinator asked about a leftover from before the pause: it was a rename in `packages/knowledge/src/html.ts` (the check `no-crm-code` refuses the identifier `contact`; one use and one comment were still to be changed). It was already in the tree, saved at 03:36:20, before both full runs. After the pause no file but this report was changed; the comparison under item 4 was run again on the final code, with temporary copies that are removed.

## Done when

1. **The `Verify:` line**: above, alone on its line.

2. **`pnpm test packages/knowledge packages/server/test/knowledge packages/server/test/isolation`**: run with `packages/server/test/procedures/knowledge.test.ts` added: `Test Files 93 passed (93)`, `Tests 4552 passed (4552)`. After that run `crawl.ts` (an extra call never waits longer than the policy says), names in `html.ts` and one new test changed; the changed parts were run again (`brand.test.ts` and `crawl.test.ts` 47 of 47; `html.test.ts` and `binding.test.ts` 78 of 78), and the green full run covers all of it. The cases, in `packages/server/test/knowledge/brand.test.ts` (36 tests, through `runKnowledgeCrawl` and the local test server unless said otherwise):
   - the profile after a reading (names, address, phone, mail, hours, languages, colours, each with `from` and `url`); read again unchanged: version still 1, no second `knowledge.profile.update` audit row, no event
   - a person's value stays; a field a person cleared stays empty and raises no question
   - feature off, or source not confirmed: `found` and `pictures` null, no sheet asked for, no profile, the finish's audit row as before
   - a run cut off between `saveFinds` and the finishing change stays `crawling` and ends right when run again, with one profile write

3. **Hostile cases** (same file; those of `extractPage` in `packages/knowledge/test/html.test.ts`):
   - redirect to an address of 2,000 characters: the profile is saved with the row's address
   - `saveFinds` that throws: the source is `ready`, the audit row says `finds: "failed"`, the log has the error's name and not its text; `onPageRead` that throws: the page is recorded without finds
   - 1 MiB of blanks in title, description, `og:site_name` and link text (`html.test.ts`); in an `alt` of 1 MiB (`brand.test.ts`, on `onPageRead`)
   - style sheets: another host, `http:` of another host, a private address, another port (0 connections to the other host); behind a redirect, 5 MB, wrong type, 404; three that never answer
   - 2 MiB of `<b>`, and four other shapes of 2 MiB, read by `extractPage` in under 1,000 ms of processor time
   - a page at every limit at once: the event loop was held for 376 ms at most (best of three, limit 1,500)
   - robots.txt after 4.5 s and three sheets that never answer: every slice under 14 s, the start page recorded, the waits of the sheets together at most 6 s
   - JSON-LD with `__proto__`; page text that orders the reader to set a value
   - the budget of `extractPage` twice and all readers together, processor time of the best of three runs, limit 1,500 ms: 663 ms (end tags deep down), 720 ms (list entries), 641 ms (pictures and links), 221 ms (blanks). Measured alone, not beside other work

4. **Content hashes**: six fixtures of `packages/knowledge` (`HOME`, `STYLED`, `BROKEN`, `LONG`, `BASED`, `site.html` of `fixtures-brand`) compared with hashes recorded from the code before this step. Beside that, not kept as a test: the old `extractPage` against the final one on 60,000 random small pages, 180,000 comparisons (two thirds with a copy whose text is gathered in pieces of a few characters, so that small pages reach that code): no difference. `HOME` of `extract.test.ts` has the hash of `HOME`. The generated pages of `packages/server/test/knowledge/site.ts` have no hash case of their own.

5. **The binding** (`packages/knowledge/test/profile/binding.test.ts`, 53 tests): the two type-level statements, and every value of the pages the brief names passes `parseProfileValue` and stays as it is. No reader gave a form the profile refuses, so none was repaired for that.

`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each ended 0.

## For the reviewer

**One request for a style sheet.** `styleSheetsOf` (`profile/brand.ts`, line 104) names only addresses of the same site and port. `readSheet` in `crawl.ts` then checks again, whatever it was given:

| Case | Refused by |
|---|---|
| another host, `http:`, private address, other port, user in the address | `gate.check(url, policy)`, line 457 |
| robots.txt disallows it or did not answer | line 461 |
| no time left of the 6 s, no byte left of the 512 kB | `extraPolicy`, line 462 |
| does not fit the slice's 14 s or 16 MB | the gate wrapper, lines 358 and 359 (`SliceOver`) |
| redirect, error status, not `text/css` | line 467 |
| too large, never ends | the gate itself, by `maxResponseBytes` and `timeoutMs` of the call |

A sheet written as `http:` on the site's own host is asked for as `https:`, as links are.

**Can a page make the slice run over 20 s?** A call starts only while the time so far, its own timeout and 1 s fit 14 s, so the last one ends by 13 s. After it come the readers (0.7 s of processor time for the worst page found) and the database write. With the finishing change and `saveFinds` that leaves about 6 s of room. This is reasoning from the limits; the longest slice actually tested is the one with the slow robots.txt.

**Can a public page change a field the own website gave?** Not through `saveFinds`: rule 2 of `mergeProfile` holds also while the website's page waits to be read again (tested). `saveProfile` alone would allow it, as the brief says.

`Reused:` `htmlparser2`, `zod` and the readers of S01 to S04, `saveProfile`, the slice's gate wrapper and robots.txt cache, `runtimeReader`, the test server and gate of `@erp/egress/testing`. No search for outside code: nothing here is a generic standard. No package added, no file copied.

`Deviations:` (each but the last two has its line in `docs/DECISIONS.md`)
- `PageRead` has one more member, `depth?` (left out: the start page): nothing else a page gives tells `onPageRead` that it is the start page.
- A public page gives no colours and no pictures: they are those of the site it stands on.
- `found` holds each value as `parseProfileValue` gives it back; for the readers' values that is the same text.
- A style sheet that was refused does not use up the 512 kB of the others; its bytes count in the slice's limit.
- `extractPage` has two more options, `maxDepths` and `maxElements`, set only by the second reading, and stops gathering text that `maxChars` would cut anyway. The second reading also passes on at most 20,000 lines. This is how the 1,500 ms are kept.
- `outside` holds addresses of at most 300 characters, and leaves out the `sameAs` of a `Person`.
- `saveFinds` reads confirmed sources only, websites too.
- A title or description with more than 2,000 raw characters can now read differently, as the brief's cut demands; that is the one case besides 512 open elements where a content hash can move.
- `packages/server/test/knowledge/site.ts` (support, not named under "Owns"): its `handler` may answer with a promise, for the slow robots.txt.

`Skipped:` none.

`Screens owed:` none
