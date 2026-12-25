STATUS: DONE

# TPO9S09d · Two of LinkedIn's lengths, read at the source

## The pages, read 2026-12-25 (version li-lms-2026-11, fetched as Markdown with curl)

All under `https://learn.microsoft.com/en-us/linkedin/marketing/`.

| Field | Words of the page | Page | Greatest |
| --- | --- | --- | --- |
| Title of an article | `title`: "The length must be less than 400 characters." (required) | `integrations/ads/advertising-targeting/version/article-ads-integrations` | 399 |
| Alt text of an article's picture | `thumbnailAltText`: "The length must be less than 4,086 characters." | the same | 4085 |
| Alt text of a single picture | `altText`: "Maximum length is 4,086 characters, recommended length is less than 120 characters." | `community-management/shares/images-api` | 4086 |
| Alt text of a picture among several | the same sentence, in the MultiImage schema | `community-management/shares/multiimage-post-api` | 4086 |

The Posts API page (`community-management/shares/posts-api`), which the file named for `pictures.altMax`, and the Post Schema page (`.../post-api-schema`, `Media.altText`) state no length. Both claims of the wire track hold.

## Built

- `packages/posts/src/rules/linkedin.json`: `linkTitle.max` 399, `pictures.altMax` 4085 (one member for three fields, the smallest wins), `rev` 2. New source entry `linkTitle.max`; the entry `pictures.altMax` now names the article page, read 2026-12-25, with a note that says which field has which. No other value or source changed, no new member, no code in `src` changed.
- Tests: `check.test.ts` (link title 399/400, alt text 4085/4086 with the real rules, at `link_title` and at the medium), `stand-in/judge.test.ts` (the pretended network takes 399 and 4085 and refuses one more), `rules.test.ts` (expected values, page, day, note).
- `tools/kpi/posts/kpo3-limits.mjs`: the limit `linkTitle.max`, so that the generator meets the new number (`ALL_NUMBERS` 45 of 45).

## Done when

- Test at the greatest length and one more: red before the change to the rules: `pnpm test` of the three files gave `Tests  9 failed | 441 passed (450)`, among them `a title of the link, at LinkedIn's own length`, `an alternative text, one sign past LinkedIn's length`, `linkedin: linkTitle.max, 399 is right and one beyond is not` and `linkedin: pictures.altMax, 4085 ...`. After: `pnpm test packages/posts`: `Test Files  20 passed (20)`, `Tests  3718 passed (3718)`. (The new `linkTitle.max` pair first had a mistake of mine, `link is not defined`, fixed before this run.)
- `node autobuild/steps/tpo9-checks.mjs step TPO9S08b`: `tpo9 step TPO9S08b: ok`, exit 0.
- `node autobuild/steps/tpo9-checks.mjs plants`: `tpo9 plants : ok`, exit 0.
- `node tools/kpi/posts.mjs --only KPO3 --gate` and with `--seed 7`: both exit 0, `numbers of the rule files with an accepted document at them: 45 of 45`, `KPO3: accepted and refused 0, exceptions 0`.
- `pnpm test tools/kpi/test/posts.test.ts`: `Tests  99 passed (99)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full run, last, with nothing else beside it:

Verify: exit 0 in 2099 s
`Test Files  1941 passed | 28 skipped (1969)`, `Tests  82590 passed | 51 skipped (82641)`.

## Decisions

Three lines `- TPO9S09d: ` at the end of `docs/DECISIONS.md`: the values, the changed KPI test, and the correction about the full `pnpm verify`.

Code search (rule 14): none; the step only changes values read from LinkedIn's pages.

Deviations:
- `tools/kpi/test/posts.test.ts`: the case "a new number ends the measurement" used `linkTitle.max` as its unknown number. It is known now, so the case uses `linkTitle.min`; what it proves is the same.
- `packages/posts/test/rules.test.ts`: the article page has no code in the register of design part 58; the test calls it `LA`. `pictures.altMax` of LinkedIn joins `BUILT_LESS`, as two of its three fields would take one sign more.
- `packages/posts/test/walk/beside.test.ts` (frozen) still writes its own LinkedIn rules with `max: null` and 4086. It does not compare them with `rulesOf`, and it passes.

Seen and left alone (other values are frozen for this step): the MultiImage page says "Minimum of 2 images and maximum of 20 images", while `pictures.max` is 10 and marked not confirmed. The article page also caps `description` under 4,086, a field the rules do not have.

Skipped: none.
