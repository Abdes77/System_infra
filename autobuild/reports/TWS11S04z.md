STATUS: DONE

# TWS11S04z · The early readers together

Verify: exit 0 in 2396 s

## Done when

- **Full verify**: the line above. It ran after the last change to code and documents, with nothing beside it. Log `.tmp/TWS11S04z-verify.log` ends `exit 0 in 2396 s`: `Test Files 1848 passed | 27 skipped (1875)`, `Tests 76362 passed | 50 skipped (76412)`; typecheck, lint and check ok. Checked again for this second report: `git status` and file times show nothing under `packages/`, `tools/` or `docs/` changed after the run started (about 21:28 UTC).
- **`pnpm test packages/knowledge`**, `together.test.ts` included: `Test Files 17 passed (17)`, `Tests 831 passed (831)`.
- **`node tools/checks/findings.mjs --schema`**: `findings ok: ... agree`, exit 0.
- **Plan changes needed** and the numbers of collected lines: below.

Earlier full runs, none of which is the proof above:

1. 2410 s, exit 1: `request-path.test.ts` "a locked tenant answers 402" (5 s limit; alone 25 of 25) and the `beforeAll` of 'runSuite' in `tools/kpi/test/kpi.test.ts` (10 s; alone 22 of 22). Both are row TWS11-S04z-3.
2. 2261 s, exit 0, before the `fc.assert` repair.
3. Stopped by its process ids for the `fc.assert` repair, not counted.

## Collected lines

- **Decisions:** 19 lines added to `docs/DECISIONS.md`: S01 3, S01b 3, S02 5 (4 from the report, 1 from the review), S03 2, S04 6. The second S04 line is the one the review gave in place of the builder's. S01a had none to add beyond its line already there.
- **Findings:** 1 collected (TWS11-S01-1), added to `autobuild/FINDINGS.md`. The other five reports say none or have no findings.
- **Own lines of this step:** 3 in `docs/DECISIONS.md` (two joints, the `fc.assert` repair) and 3 rows in `autobuild/FINDINGS.md` (TWS11-S04z-1 to -3).

## How they fit

`packages/knowledge/test/profile/together.test.ts` builds a `PageFound` from `contactFrom`, `hoursFrom`, `socialFrom` and `brandFrom` without a cast, and `mergeProfile({}, [page])` gives all eleven fields back.

Repaired at the joints, each with a case there:

- **One social profile, two entries.** `socialFrom` takes `www.`, `twitter.com`/`x.com` and another case as one profile, `mergeProfile` did not, so two pages gave it twice. `merge.ts` now uses `profileKey` of `social.ts`.
- **Another firm's opening hours.** The hours' reader of JSON-LD took nodes that the details' reader passes over (`creator`, `author`, `sponsor`, `memberOf`, `brand`), so a web agency's hours could be given as the business's. It now uses the same list, except `location` and `itemListElement`.

Left and written as findings: the logo reader knows fewer business kinds than the details' reader (an existing case of `brand.test.ts` holds that rule), and it knows fewer signs of a hidden element than `html.ts` (as the S02 brief says).

**`fc.assert` without `await`** (found by chain C, board order 118, sent by the coordinator with a patch): four calls in `profile/merge.test.ts` and one in `text.test.ts` could not fail their tests. They are awaited now, all five properties hold, no property was changed, and `git grep -n -E '^\s*fc\.assert\(' -- packages/knowledge` finds none. `packages/experiment-rules` has the same fault; it is not this track's and was left.

Reused: the four readers, the `OTHERS` list of `details-jsonld.ts`, the address reading of `social.ts`. No new dependency or copied file.

Deviations: the two `fc.assert` test files are outside this step's "Owns"; changed on the coordinator's order.

Skipped: none.

UI_DEFERRED: none.

## Plan changes needed

None of the five steps ended blocked. For upcoming briefs:

- **TWS11S10b:** add to "Read" the "for TWS11S10b" sections of `TWS11S01.md`, `TWS11S01b.md` and both their reviews (readings left out, wrong weeks still possible), and rows TWS11-S04z-1 and -2 of `autobuild/FINDINGS.md`. Its brief names only the report and review of S10a, so these would not be seen.
- **TWS11S08:** the `values` of a question from `mergeProfile` do not include the stored value, also when the stored website value is kept against differing public pages (S04 review).
- **TWS11S09:** item 3 says a value that contradicts the profile raises a question. `mergeProfile` raises one only when finds differ among themselves; one new value that differs from the stored one raises none. S09 has to add that or change the sentence.
- **Any later brief that uses `fast-check`:** say that `fc.assert` is awaited.
