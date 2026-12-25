# TADSS02c: PREPARED (not closed)

Worktree: /tmp/claude-0/s/820859868534/scratchpad/lane02c (base 8f788b0cd, TADSS02d). All staged with `git add -A`, nothing committed.
Patch: /tmp/claude-0/s/820859868534/scratchpad/TADSS02c.patch. No autobuild/reports/TADSS02c.md was written.
No forbidden file was needed, so there is no second patch.

## What is done

- `packages/ads/src/capabilities.ts`: meta `feed` primaryTexts 2200 -> 1024; linkedin `feed` businessName 25 -> 100; one `sources`
  entry for each (read 2026-12-25, confirmed); the header sentence "texts ... have no source here" now names the two exceptions.
- `packages/ads/src/plan-rules.ts` `checkUrl`: the `i` flag is gone from the scheme pattern, `\p{Cs}` is in the refused
  characters, one comment line. The brief says "one line"; it takes two code lines.
- `test/plan-rules.test.ts`: the two numbers in the tables; `UNSENDABLE` (HTTPS://, Https://, cut emoji in path, query, fragment)
  on finalUrl (google) and on privacyUrl and thankYouUrl (google, meta, tiktok, linkedin); accepted: `https://EXAMPLE.com`
  (was `HTTPS://`), and a whole emoji in path, query and fragment (shows `\p{Cs}` takes only halves).
- `test/capabilities.test.ts`: one test for the two numbers and their sources.
- Size: 26 changed lines of code and comments (21 capabilities, 5 plan-rules) + 37 of tests.
- Both numbers were read again with WebFetch: the Meta page says body text 1,024 (titles, descriptions 255); LinkedIn
  a566295 says 100. The Spotlight page (a425222) and the single image ad specs page, which the brief cites and the new
  comment names, were NOT opened here.

## Commands run (each computing one under `flock /home/user/System_infra/.tmp/machine.lock nice -n 10`)

| command | exit | result |
|---|---|---|
| `pnpm exec vitest run` of the two test files, tests changed, code not yet (red) | 1 | 49 failed |
| `pnpm test packages/ads/` (last run, on the staged code) | 0 | 30 files, 4492 tests |
| `pnpm test packages/ads-text` | 0 | 14 files, 1705 tests |
| `pnpm typecheck` in packages/ads (last run, staged code) | 0 | |
| `node autobuild/steps/tads-checks.mjs tests packages/ads/test/plan-rules.test.ts packages/ads/test/capabilities.test.ts` | 0 | 2 files, 831 tests (before a comment-only rewrap) |
| `node --experimental-strip-types --no-warnings .tmp/tadss02c-lengths.mjs` | 0 | see below |
| `... tads-checks.mjs scope` | 0 | ok |
| `... tads-checks.mjs only TADSS02c` | 0 | 4 files, all its own |
| `... tads-checks.mjs attacks --step TADSS02c` | 0 | 182 cases, asked for 0 |

`scope` and `only TADSS02c` accept every changed file. Lint / biome was NOT run (not in my list); line width was checked by hand
(the one line over 100 is a `page:` URL string, which the formatter does not break).

## The one comparison of the two packages (brief, "Interfaces")

Script: lane02c/.tmp/tadss02c-lengths.mjs (ignored by git). Output:

    second rule, ads-text only: google.performance_max.headlines at least 1 of at most 15
    second rule, ads-text only: google.performance_max.descriptions at least 1 of at most 60
    second rule, ads-text only: google.demand_gen.headlines at least 1 of at most 30
    fields in @erp/ads: 26, same chars: 26, rules in @erp/ads-text: 29

No field differs in chars, min or max; no field is in one package only. These are the three second rules the brief names.

## Left of "Done when" (builder)

- `node autobuild/steps/tads-checks.mjs proof KAD1` (not run)
- `node autobuild/steps/phases.mjs` (not run)
- the `only` check again, then `Landing alone:` (the `.tmp/alone` worktree on origin/main; not done)
- `node autobuild/steps/tads-checks.mjs save TADSS02c` (not run), and the report
- after any code change: `scope`, `only`, `attacks --step` again

## Lines for the report

- `Rule 14:` no new piece that is generic: `URL` and the `\p{Cs}` class of the language, the numbers from the platforms' pages; no package searched or added.
- `Provides:` `CAPABILITIES.meta.texts.feed.primaryTexts.chars` 1024, `linkedin ... businessName.chars` 100; `checkPlan` answers
  `url` for a scheme not in small letters or half a character in finalUrl, privacyUrl, thankYouUrl.
- `Decision line:` - TADSS02c: `checkPlan` now takes `https` in small letters only and refuses an address with half a character
  (TADK-F4, F5): stricter, never looser (`https://EXAMPLE.com` replaces `HTTPS://EXAMPLE.com` among the accepted); Meta's
  primary text is 1,024 and LinkedIn's business name 100, from the platforms' pages (read 25 December 2026); the second length
  rules stay in `@erp/ads-text`.
- For the chain session: `docs/design/part-41.md` 14.7 still says 2,200 and 25 (file not edited).
- `Deviations:` two code lines in `checkUrl` instead of "one"; the header comment of CAPABILITIES adjusted so it stays true.

## Decisions taken here

1. Sources go into `sources` (the brief allows that or a comment); the LinkedIn comment names the specs page in words.
2. The address cases are one table used by all three members, instead of separate cases.
3. A whole emoji added as an accepted case.
4. The comparison script reads the JSON rules and imports capabilities.ts directly; no dependency between the packages.
5. TADK-F4/F5 in autobuild/FINDINGS.md left as they are; the builder may note them. F4's other half (Meta's `webLink`) stays
   unchanged: wires are not to be touched, and `checkPlan` now refuses the capitals before them.
