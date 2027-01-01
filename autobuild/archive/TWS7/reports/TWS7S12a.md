STATUS: DONE

Built the generator of hostile documents (`packages/site/test/support/hostile.ts`), the reader of pages (`test/support/read-page.ts`), the conformance test (`test/parts/conformance.test.ts`) and `src/examples/samples.ts`. `PARTS` is still empty, so the conformance test judges only the test parts so far.

Verify: exit 0 in 1028 s

That is the second full run: 1595 test files passed, 26 skipped; 63094 tests passed, 48 skipped. The first run ended `exit 1 in 1294 s` with one failure outside this step, and nothing was changed between the two runs.

Finding for the keeper: `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)", ran into its limit of 120,000 ms in the first full run. Run alone straight after, the file passed (40 tests, 17.6 s), and it passed in the second full run. The cause was not looked for.

## Done when

- **300 hostile and 300 broken documents.** `pnpm test packages/site/test/hostile.test.ts packages/site/test/parts/conformance.test.ts`: 2 files, 131 tests passed, 4.1 s in all, the slowest case 0.7 s. 0 exceptions, 0 intrusions, every hostile document accepted by `checkSite`. Of each document at most two pages are rendered: the first page and language, and one that changes with the seed. Every test part is shown more than 30 times. More than 270 of the 300 broken documents are refused by the check (asserted).
- **The reader bites.** 53 passing cases under "the reader finds": 41 planted intrusions that also stand in the twin, so each is found for what it is (exactly one finding of the expected kind), 10 differences from the twin, a page whose `&lt;` was undone, and one case that nothing is found before anything is planted.
- **It does not bite honest work.** 11 passing cases, among them JSON-LD with every hostile text as a name, `tel:` and `mailto:` from fields, `legal` and data, and a form with `base.own`.
- **The conformance test fails for wrong parts.** 26 wrong parts (`WRONG_PARTS`), the six of the brief among them. Each must give its own fault and no other. Nine honest test parts give none.
- **Same seed, same document, twin and data.** Test "is the same for the same seed, and another for another", for both generators.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. `pnpm test packages/site`: 19 files, 834 tests passed.

Also tried, with throwaway code that is not committed:
- 40,000 documents, half of them broken, one page each: no exception, no refused hostile document, no intrusion. After that the random generator was replaced and the unsafe addresses made more frequent; 20,000 documents then gave one false finding (an unsafe address that was a valid id with the mark). That address was replaced; the large run was not repeated after this last change, only the 600 documents of the test.
- Four mistakes put into `src` one at a time (`readAddress` lets `javascript:` through; it accepts a user name in an address; section ids are not tested; the site's name in a `data-` attribute): each made `hostile.test.ts` fail. `src` was restored.

Existing code (rule 14): no search. `htmlparser2` 12 and zod were installed and named by the brief. The generator of pseudo-random numbers is a few lines after Marsaglia's published xorshift; no file was copied.

Files other tracks also edit: `docs/DECISIONS.md` (seven lines at the end).

Deviations:
- `hostileSite` and `brokenSite` also give `twinData`, the data with harmless words, and take an optional `loaded`. A twin rendered with the hostile `data` works too, but a difference caused by data is then in both pages and is not seen as one.
- `intrusions` takes an optional `parts` (default `PARTS`), and its `base` must have `given`, the addresses it gave out. `remembering(base)` makes such a base from any other.
- `samples.ts` also holds `DATA_SAMPLES` (loader key to well-formed values), with `profile.current` in the shape TWS7S05b describes. A part whose loader has no value there fails the conformance test.
- `test-parts.tsx`: the new parts are in `ALL_PARTS`, not in `TEST_PARTS`, because the older tests count on that list.
- The reader treats more attributes as addresses than the brief lists (`cite`, `ping`, `background`, `data`, `longdesc`, `manifest`, `xlink:href`), by the same rule.

For the steps that build on this:
- Until `PARTS` has a part `legal`, the conformance test uses the one of the test parts, because no document is accepted without it (TWS7S05a). `hostileSite` throws without one.
- Markdown is recognised by the class `prose`, so a part shows it through the kit.
- By the brief's list, the mark in `value` or `placeholder` is an intrusion: a text of the document may not stand there; an id may.
- CSS of a part: `accent` and `main` are grounds, never a text or border colour on the page. A rule that sets such a ground must set its text colour too.
- In the data, one word without a space counts as a code and is mostly kept, so a sample of a loader should have texts of several words.
- TWS7S10 should pass `twinData` when it renders the twin.

Skipped: none.
