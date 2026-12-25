STATUS: DONE

# TADBS10: Figures and the places file

Built in `packages/ads-wire-microsoft`: `src/report.ts` (`submitReport`, `pollReport`, `downloadReport`, `REPORT_NOTES`),
`src/report-file.ts` (`readReportFile`), `src/places-file.ts` (`placesFileUrl`, `placesFile`, their types, `PLACES_NOTES`),
`src/unpack.ts` (`unzipSingle`, `gunzipLimited`, the one table reader, the errors of the file store),
`src/vendor/countries.json` (227 names from Microsoft's page) and three test files.

## Done when

- **`runFixtures` passes for every operation of this step, with `accountOf`.** The five calls stand at the top of the three test files.
  `node autobuild/checks/tadb-checks.mjs tests report.test.ts:10 report-file.test.ts:14 places-file.test.ts:6`: `2738 tests passed`, `tadb tests ok`.
- **65 MiB of zeros packed small is refused.** `report-file.test.ts`, "a file that grows too large", for a zip and for a GZip: it counts what
  fflate gives out, which is at most the limit and one chunk; no clock. One chunk is at most about 4 MiB (4,096 packed bytes at a time).
- **A file cut at every tenth byte never throws**, and is never taken: tested for a zip, a zip that is stored, a zip with its sizes behind the
  file, a GZip, and through `readReportFile` and `placesFile`.
- `node autobuild/checks/tadb-checks.mjs`, each exit 0: `fixtures submitReport pollReport downloadReport placesFileUrl placesFile`,
  `changed`, `wire`, `scope`, `scope frozen`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Full `pnpm verify`, first run:

      Test Files  1490 passed | 26 skipped (1516)
      Tests  58322 passed | 48 skipped (58370)

Verify: exit 0
Verify time: 1581 s

No earlier full run was red.

## For the reviewer

- **Rows lost without an error.** fflate does not check the sum (CRC-32) of a file while streaming, and says nothing when a file ends between two
  blocks. `unpack.ts` therefore compares the sum and the size its packer wrote. A throwaway script, not kept, changed every byte
  of a small report in four ways: none was read with other figures. One case cannot be noticed: a places file that came **unpacked** and was cut at the end of a
  row. We always ask for GZip, and the note says it.
- **The day.** Given as it stands and shifted nowhere; the range is compared as text after a check that the day exists.
- **Size.** The same script read a made-up report of 880,000 rows (about 60 MiB unpacked) in about 6 seconds with 260 MiB of memory, with `Buffer`
  taken away. A single row over 65,536 bytes is refused, because the table reader's time grows with the square of its length.

## Rule 14:

Used, all installed for this package before: `fflate` (MIT) for unpacking and `csv-parse/browser/esm/sync` (MIT) for the table. Nothing was
copied and no dependency added; I made no search on npm. Own code, because the purity test allows no other package: the CRC-32 (fflate has
one but does not export it) and the few lines that find the sum in a zip (fflate does not give it out).

## Deviations:

- **Four fixtures corrected**, each with its row in `CORRECTIONS.md`. Microsoft's page: "The string has a length up to 40". The ids meant to have
  40 characters had 39 (`submitReport/answer-longest-id`, `pollReport/build-longest-id`), those meant to have 41 had 40
  (`submitReport/error-id-of-41`, `pollReport/throws-id-of-41`). Each got one more digit.
- `src/request.ts` lies outside "Owns": `isDay` now has the word `export` and a comment. Nothing else changed there; it repairs no fault.
- `csv-parse` cannot take a byte order mark away from plain bytes (its option `bom` throws there), so `unpack.ts` does it.
- Stricter than the brief, with lines in `docs/DECISIONS.md`: a column that stands twice, a file without a head and a sum too large to be exact are
  `report_unreadable`; `placesFile` refuses a country that is not two capital letters.

## Unconfirmed:

Only a live account can settle these; the notes name them: whose day a row is, what an account without `ConversionsQualified` gets, whether
Microsoft writes `--` or nothing for a missing figure, the host of both files, the size of the places file, and what the store answers for an old address.

## Skipped:

No live check belongs to this step (no call to an advertising platform is allowed), so there is no new entry in `docs/HUMAN_TODO.md`.
No screen was built or left out.
