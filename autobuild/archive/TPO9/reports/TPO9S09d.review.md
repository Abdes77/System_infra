# TPO9S09d · review

No changes needed.

## Checked

- **The pages, fetched again by the reviewer on 2026-12-25.** All four quotations are word for word on the pages the report names: article `title` "must be less than 400 characters", `thumbnailAltText` "must be less than 4,086 characters", `altText` of the Images and MultiImage APIs "Maximum length is 4,086 characters". A search of the Posts API and Post Schema pages for lengths found none for these fields. So 399, and 4085 as the smallest for the shared member, are right.
- **Rule file.** Only `linkTitle.max`, `pictures.altMax`, `rev` and the source entries of the two lengths changed; the note says which field has which number.
- **Judging.** `check/channel.ts` and `stand-in/judge.ts` both refuse only above the maximum, in UTF-16, so 399 and 4085 pass and one more is refused, with the places the brief asks for. The tests use the real rules and exact issues. That they were red before the change is read from the old values (`null`, 4086), not run again.
- **KPI.** The new limit `linkTitle.max` builds its documents only in forms where the title goes out. The changed case in `posts.test.ts` (`linkTitle.min` as the unknown number) proves the same as before.
- **DECISIONS.** Three new lines, none changed. The full runs named there are in the reports of TPO9S02 and the reviews of TPO9S03b, S06a, S09 and S09c.
- **Copied files, contracts.** None copied, no frozen contract file changed, `packages/posts/test/walk/` untouched.

## Run by the reviewer

| Command | Result |
| --- | --- |
| `tpo9-checks.mjs step TPO9S08b`, `plants` | ok, exit 0 each |
| `posts.mjs --only KPO3 --gate`, then with `--seed 7` | seed 7: exit 0, 45 of 45, accepted and refused 0. The first run's result was cut from my output, so it is not confirmed here; the builder reports exit 0 |
| `pnpm test packages/posts tools/kpi/test/posts.test.ts` | 21 files, 3,817 tests passed |
| `tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |

Full `pnpm verify`: not repeated, as the review changes no code (the brief allows this). The builder's log `.tmp/tpo9-verify.log` ends with `exit 0 in 2099 s`, 1,941 files and 82,590 tests passed, as reported.

## Seen, not changed

- Low: `checkLengths` judges `linkTitle` also when the title is not sent (LinkedIn with a video or several pictures, where the link stands in the text, or with no link). With a real maximum, a leftover title above 399 signs now stops such a post. It errs to the safe side, the place names the field, and the code is older than this step and outside what it owns.
- For a later step: the builder's finding that the MultiImage page allows 20 pictures while `pictures.max` is 10 and not confirmed.
