# TIMPRS13r: One independent review of all repairs

You did not see the work. Review the repairs of TIMPRS13a and TIMPRS13b together, against the review they answer: `autobuild/archive/TIMPR/reports/TIMPR.fable-review.md`. Read the code before the builders' reports (`TIMPRS13a.md`, `TIMPRS13b.md` in the same folder); their briefs are beside this file.
Your report goes to `autobuild/archive/TIMPR/reports/TIMPRS13.review.md`.

## Try yourself, each read in a process of its own

- Inputs A and B of MUST 2, the long-integer JSON of MUST 1 (`{}` and `[]`, plain and in a zip), the zip of 8.5 million short quoted rows (`TIMPRS13a.md`), the zip of 39 one-column CSV files (SHOULD 5): seconds and peak, before (commit 76e3100f) and after.
- A valid file with 19-digit ids: every digit, as a cell, nested in a cell's text, as a key, negative, in a zip. Texts that look like the mark the repair puts in. Compare old and new results on many generated files.
- Whether giving way changes a result: two reads at once, input bytes changed while a read waits (the contract of 14.2 and the tests on it), an error thrown after a pause, order of notices.
- Each new limit at the number and one above it, and whether a valid file within design 14.2 now fails that did not before. Each protection of SHOULD 6 taken out: is its test red, and does none hang?

## Decide

- Charsets of a vCard: `KOI8-R`, `macintosh` and the IBM code pages (437, 850, 852, 866 and the like) were decoded before and are now guessed. They are real charsets of old address books and hide nothing from a scanner that UTF-16 does not. Put back those that `iconv-lite` knows as single-byte text charsets that contain ASCII unchanged, unless you find a reason against it; `UTF-7`, `UTF-7-IMAP`, `hex`, `base64`, `binary` and the like stay out.
- A workbook whose parts are stored uncompressed does not give way while it is read (1.4 s for 499,000 numbers). Repair it if the change is small, with a test; else a line in `autobuild/FINDINGS.md`, id `TIMPR-F4`.
- The text files of a zip may hold 52,428,800 bytes together whatever `maxBytes` is, so with the recommended server limits the slowest zip still takes 5 to 7 s. That number is the default of `maxBytes`: try to bound the text by `maxBytes` itself, so that a caller who lowers it lowers both
  (code `unpacked_too_large`; the default stays the same number). Do it if no frozen case and no line of design 14.2 speaks against it, with a test and the new reading in section 6j; else say what does.

## Rules

Fix what you find in the working tree, each with a test that is red without it. Frozen: `packages/intake-files/test/fixtures/`, `test/cases/`, `test/make/`, `test/make-fixtures.ts`, `test/fixtures.test.ts`. Change nothing in `tools/`, other packages, `vitest.config.ts` or elsewhere under `autobuild/` but your report and that line. Never raise a limit, add a skip or retry, or loosen a test.
Correct `docs/ARCHITECTURE.md` section 6j, the TIMPR sections of `docs/BUILD_REPORT.md` and `docs/DECISIONS.md` where your changes or your readings make them untrue.

## Done when

- The report has a row for each of the nine findings: repaired, documented or open, and what you ran to see it.
- `pnpm test packages/intake-files --reporter=default` passes with KIMP10 at target; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0.
- Then the full `pnpm verify`, in the background to its end, exits 0: the line `Verify: exit 0 in <s> s`. It takes some 20 to 30 minutes here, more than one shell call may last. Change no file outside `docs/` and your report after it began.
