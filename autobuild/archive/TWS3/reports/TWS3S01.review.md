No changes needed. The review changed nothing outside `autobuild/` (only this report).

**`pnpm verify` is not green in my run: exit 1, three cases of one file this step does not touch.** See "The red run". The step changed no frozen contract file and no path under "Do not change".

## The red run

`pnpm verify`, started 31 December 2026 23:03 UTC: typecheck, lint and check ok; tests `3 failed | 174954 passed | 92 skipped`, `Test Files 1 failed | 3837 passed | 42 skipped`. An earlier run, started about 22:33 UTC, was ended by my own limit of 1700 s; typecheck, lint and check were ok there, and the same file already had three red cases.

The file is `packages/server-admin/test/lifecycle/archive.test.ts`. It takes `NOW = new Date()` and runs ticks up to eleven hours later. In the last hours of a month these fall into the next month, one more audit month is then due, and the counts differ. What I did to see it:

| `NOW` of the file | Result, the file alone |
| --- | --- |
| unchanged, 1 January 2027 00:03 UTC | 18 passed |
| set by hand to 20 January 12:00 | 18 passed |
| set by hand to 31 January 23:10 | 3 failed, the same three as at 23:03 |
| set by hand to 31 January 22:33 | 3 failed, the same three as at 22:33 |

The file was put back after each. I did not repair it: it belongs to another track. I did not run the whole `pnpm verify` again after midnight, so no run of mine is green as a whole.

## Problems found

None in the step that needs a change. Small things, left as they are:

- The limit of 80 characters in `eventOf` is never what decides: the longest valid event has 79. Without the line all tests stay green. It is in the brief and keeps long texts from the patterns.
- `docs/DECISIONS.md` says Australia, Canada, Japan and New Zealand "were looked at". The line is the brief's; the builder says they were not looked at in this step. All four ask.

## The line in `client-packages.json`

Right, and narrow: one file may import `@erp/site/words`, nothing else. `site-script` does not check what `src/words.ts` itself imports, but `words.test.ts` holds that it imports nothing, and the check for forbidden code reads it once it is in a bundle. I bundled `src/client/words.ts` with the script's settings: only the two word files went in, 1,619 bytes before gzip.

## Trying to break it

- **A country, a spelling, a header.** Found none within the rules of the spec. Lists, lower case, `XX`, `T1`, a header sent twice, a bad name in `CLIENT_COUNTRY_HEADER`, each proxy header and an unmarked own domain all give null, and null asks. The eight provider headers are those of Vercel's page, which I read.
- **What remains.** A company's own nginx that passes its domain on to our address under the host name of our address sends none of these headers, so the country would be the proxy's. The door's origin check (`isFromHost`) compares the page's host with ours and should refuse the answer then. Read, not run; S05 and S07 should keep that check in front of every answer and beacon.
- **The cookie.** No value found that turns a refusal into a yes, or a `yes` into `over`. The first cookie of the name counts, also when it is malformed.
- **Changed by hand, tests red each time (13):** the yes at one day ahead (two ways), at 365 days, the refusal at 183 days and at day 0; `signal` ignored; `yes` taken for `over`; half a refusal; a newer wording; `direct` ignored; `XX`; a bad header name falling back to Vercel's; `in` instead of `hasOwn`. The files were put back.

## The laws, read as a sceptic

- **United States:** in the cited PDF I read section 1798.120 (a) to (c), and of 1798.135 only the lines on the browser's signal. They give a right to opt out of sale and sharing, a browser signal can exercise it, and below 16 years a yes is needed first. They do not say that no consent is needed for a cookie; the note says openly that this part is an understanding and not a sentence that was read. The owner decides in 12.TWS3-1. Not named there: claims under California's wiretap law against website tracking. That is from memory, no source read.
- **Liechtenstein** art. 61(4) and **Switzerland** (guidelines 1.1, sections 2.1, 3.6, 3.12): read in the PDFs, they say what the lines say.
- **Norway** 3-15, **the EU** art. 5(3) and **EFTA's page** on 2009/136 (not taken into the EEA Agreement): the fetching tool quoted parts that fit; I did not see the whole texts.
- **United Kingdom, Iceland:** not tried again; the lines say they were not read.

## Run

- `pnpm test packages/site/test/client packages/site/test/imports.test.ts packages/server/test/sites/consent`: 7 files, 365 passed, at the start and again at the end.
- `pnpm build:site-script`: 461 bytes gzip. `node tools/checks/site-script.mjs`: exit 0.
- Typecheck, lint and check: ok inside `pnpm verify`.

## Only read

The whole diff, the two items of `docs/HUMAN_TODO.md` and the lines of `docs/DECISIONS.md` against the brief, `.env.example`, `client-ip.ts` (`edgeHeader` is only exported, its behaviour is the same), `isFromHost`. Of the table **Used:** I checked only a few rows. The new functions have no callers outside their tests yet. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## For the chain session

- `packages/server-admin/test/lifecycle/archive.test.ts` is red in the last hours of every month, on any branch. Its owner should give it a fixed time inside the month.

Package tests: exit 0, code 0b1cd81c0153d799, 2887 s, 2027-01-01 00:53 UTC, 1 commands of the brief
