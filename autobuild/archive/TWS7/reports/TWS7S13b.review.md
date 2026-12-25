# TWS7S13b · Review

Three medium and five low problems, all in the documents, all corrected. The readings were right.

## Problems

1. **Medium. `siteChangeSchema` was described as judging a list.** It is the schema of one change; a list given to it is refused (tried with a real list). `docs/ARCHITECTURE.md` now says so, with `z.array(siteChangeSchema)` for a list from outside, that `applySiteChanges` holds each change against it itself, and that `replaceText` adds no language.
2. **Medium. A warning of TWS7S11 to later tracks was missing.** Its report says callers give `diffSites` only documents that `checkSite` accepted (39 s for 120,000 entries that are no sections). Neither document had it. Added to `docs/ARCHITECTURE.md` ("Changes") and to what is left open in `docs/BUILD_REPORT.md`.
3. **Medium. Point 3 of the hand-over could mislead TWS1.** It said `pictureWidths` gives some of the four widths. It gives those below the real width, then the real width itself (700 gives 480 and 700), and `srcset` names that file. Corrected in `docs/ARCHITECTURE.md` and `docs/BUILD_REPORT.md`.
4. **Low. Browser code "imports only relative paths".** The check `site-script` refuses a relative import outside the browser places. Corrected in `docs/HOWTO.md` point 8 and `docs/ARCHITECTURE.md`.
5. **Low. Findings of TWS7S11 in `docs/BUILD_REPORT.md`.** The one about `egress-only` was missing, and the two of its review were written as repairs without a weight. Corrected.
6. **Low. `designFrom` was named only as the source of the default colours.** What it is for (a full set from one or two colours of a business) is now said. Also: one bad colour becomes the default of its role, not of the whole set.
7. **Low. "It is pure"** did not leave out the browser places, and `remembering` was described as a reader of pages. Both corrected.
8. **Low. The table of steps** gave the full verify after the review for TWS7S01 only. Added for S05a, S08, S09 and S12b.

**For the chain session:** the report of the step (`autobuild/reports/TWS7S13b.md`), which a reviewer does not edit, still has the old wording of point 3. Take the hand-over from `docs/ARCHITECTURE.md`.

## Checked without a change

- KWS1 to KWS3, K1 and K2 against `autobuild/kpi.json`; the browser suite against `docs/acceptance/suites.json`; the figures of `pnpm verify` against the step reports.
- All 30 codes of `checkSite` are listed and exist, as do the limits, reserved paths, members of `SiteBase`, 12 parts with 29 variants, `data-page` and `data-version`, and the contract of a KPI file.
- Names in backticks were searched in `packages/site`, `tools/kpi` and `tools/build`. Not found, apart from names of documents and shortened file paths: `safePicture`, marked as TWS18's.
- The two narrowed checks, the dependency rules, and that no app or package uses `@erp/site` yet.
- `docs/DECISIONS.md`: the decisions the brief lists are there.
- No file was copied, so `THIRD_PARTY.md` needs no row. No frozen contract file was changed by the step or the review.

## Runs after the last change

- `node tools/verify.mjs --only check`: exit 0 (`verify: ok in 80.8 s`).
- `pnpm test packages/api-contract/test/contract.test.ts`, which reads `docs/ARCHITECTURE.md`: 18 passed.

Before a last change that only restored line breaks: `node tools/checks/kpi-log.mjs` for `KWS1`, `KWS2` and `KWS3`, exit 0 each; the 17 test files that name one of the three documents, 345 tests passed.

Not run: the full `pnpm verify`. Only documents changed, and the brief asks for `--only check`. For the same reason there is no new test.
