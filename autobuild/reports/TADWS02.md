STATUS: DONE

# TADWS02 · Read the platforms' pages; the length rules

Built: `packages/ads-text/src/rules/length.{google,microsoft,meta,tiktok,linkedin}.json` (29 rules),
`src/lengths.ts` with `lengthRules`, its export, `test/lengths.test.ts`, and
`docs/research/advertising-text-rules.md`.

## Done when

- **`pnpm test packages/ads-text` passes, `lengths.test.ts` in it.** `Test Files 3 passed (3)`,
  `Tests 96 passed (96)`. The seven pairs with their fields and numbers, order, second rule after the
  main one, empty for Amazon and wrong pairs, every file through `ruleFileProblems`.
- **A row for every rule file; a page or "none found" for every code.** A one-off script looked for the id
  and page of every rule and for every member of `TextIssueCode` in the research file: no rule missing,
  `29 codes, missing: []`. A second script looked for each quote in the saved text of the pages; all were
  found except the quotes read only through WebFetch (two FTC pages, Meta's financial services page and
  Meta's page on ads in several languages), whose text came through that tool's summary.
- **Not confirmed / Differs from design**: below.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each.
- **Full `pnpm verify`**, run with the gate note's script on the final files:

Verify: exit 0 in 1159 s

  `Test Files 1385 passed | 26 skipped (1411)`, `Tests 50534 passed | 46 skipped (50580)`, no failed test;
  `proof 699cc5334db4dc95bbba44b219886b082de8ce4b`, `lengths.test.ts` passed in it. The skipped tests are
  not from this step: it skips none.

## Not confirmed:

- `meta.feed.business_name` (1 × 75): no page of Meta found that states a length for a Page name.

## Differs from design:

| Rule | Design | Page |
| --- | --- | --- |
| `meta.feed.primary_texts` | 2,200, advised 125 | 1,024, advised 150 |
| `meta.feed.headlines` | advised 40 | advised 27 |
| `meta.feed.descriptions` | advised 30 | advised 25 (Meta's carousel page; the page for one image gives none) |
| `linkedin.feed.business_name` | 25 | 100 (Page name; 25 is for follower and spotlight ads) |
| `google.performance_max.headlines.short` | none | at least one headline of at most 15 |
| `google.demand_gen.headlines.short` | none | at least one headline of at most 30 |

The Performance Max description of at most 60 is now confirmed, by Google's "Common errors" page.

For the reviewer, the points of judgement:
- The smallest number of 1 for Meta's headlines and primary texts and LinkedIn's headline and introductory
  text is the design's. Meta calls the fields optional; LinkedIn says nothing. These rules are still
  `confirmed: true`, which the research file defines as "characters and largest number of lines".
- The two short headline rules come from guidance on Google's asset pages, not from a refusal of the API.
  With them a text lacking such a headline gets the error `too_few`.
- Meta states 4,096 for the body on its page about ads in several languages; the stricter 1,024 is used.
- Microsoft's business name is read from the logo ad extension: a responsive search ad has no such field.

## Deviations:

- Microsoft's and Amazon's help and some Meta pages are empty for `curl` and WebFetch. They were opened in the
  machine's own headless Chromium, not signed in. The research file names the way for each page.
- 16 CFR part 251 (the word "free") could not be opened; `ftc.gov` answers `curl` with 404 for the pages tried
  and WebFetch opens its guidance pages.
- `CAPABILITIES.texts` of track TADS must take these numbers, not those of design 14.7 (its test compares both).

Rule 14: no search for a package; the step is data and small glue. Nothing was copied.

Skipped: none.
