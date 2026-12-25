STATUS: DONE

# TADBS09: Fixtures: reports, places file, goals, results (attempt 2)

178 fixture files for the eight operations, `test/make-report.mjs`, and tests in `test/fixtures.test.ts`. No file of `src` and no
fixture of TADBS03a or TADBS03b was changed. Attempt 1 wrote the fixtures, the script and the tests of the bytes and hashes. This attempt made
only what the brief's "Settled by the orchestrator" asks:

- `test/fixtures.ts`, `resultShapeProblems`: an `error*.json` of `sendResults` must have `ok: true` and a list with at least one entry and
  an error in every entry. All other operations, and `answer*.json` of `sendResults`, are judged as before.
- `test/fixtures.test.ts`: 10 tests for it. Refused: one applied entry, an entry without `error`, an error `{}`, half an error, an empty list, no list,
  `ok: false` with an error, `ok: false` with entries. Passes: every entry refused. The rule touches no other operation and no `answer*.json`.
- Renamed from `answer-*` to `error-*`, contents unchanged: `cut-body`, `empty-object`, `fault-for-all`, `fault-internal`, `front-server`.
- `CORRECTIONS.md`: the row for `fixtures.ts`, with "contract (Q41.820)".

## Done when

- `node autobuild/checks/tadb-checks.mjs fixtures submitReport pollReport downloadReport placesFileUrl placesFile listConversions createConversion sendResults`: `tadb fixtures ok`.
- `node autobuild/checks/tadb-checks.mjs changed`: `tadb changed ok`.
- `pnpm test packages/ads-wire-microsoft`: 19 files, 2538 tests passed.
- `node packages/ads-wire-microsoft/test/make-report.mjs`: `sha256sum -c` over `downloadReport/*` and `placesFile/*` before and after: the same bytes. A test makes them again too.
- `Rule 14:` and `Unconfirmed:` stand below.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. `tadb-checks.mjs scope`: ok.
- Full `pnpm verify`, one run in this attempt, not red before: 1487 test files and 58122 tests passed, 48 tests skipped (none in this package).

Verify: exit 0
Verify time: 1738 s

## What was checked again in this attempt

- Every hash in the requests of `sendResults` with `printf '%s' '<text of the note>' | sha256sum`: all match.
- A sample of 11 fixtures was read; those of `submitReport`, `createConversion` and `sendResults` were compared with the research document. Not every file was compared again, and no page of
  Microsoft was fetched in this attempt. No operation of these eight exists in code yet, so the fixtures are proved for form, bytes and hashes, not by running code against them.

Rule 14: no search was needed. `fflate` (MIT, already installed) packs the zip and GZip files; the hashes come from `sha256sum` and are tested with `node:crypto`. No file was copied, so `THIRD_PARTY.md` has no new row.

Unconfirmed: 71 of 178, each with its open part in `note`:

- submitReport: `error-foreign-account.json`, `error-front-server.json`, `error-start-in-the-future.json`, `error-too-many-reports.json`
- pollReport: `error-front-server.json`, `error-id-not-valid.json`, `error-report-gone.json`
- downloadReport: `answer-commas-between-thousands.json`, `answer-leads-dashes.json`, `answer-leads-empty.json`, `answer-only-a-head.json`, `answer-other-figures-dashes.json`, `answer-other-figures-empty.json`, `build.json`, `error-conversions-for-qualified.json`, `error-file-gone.json`, `error-link-expired.json`, `error-spend-dashes.json`, `error-spend-empty.json`, `error-status-400.json`, `error-status-410.json`, `error-status-429.json`, `error-store-busy.json`
- placesFileUrl: `error-front-server.json`, `error-language.json`
- placesFile: `answer-comma-in-a-name.json`, `answer-country-and-text.json`, `answer-country.json`, `answer-last-name-is-no-country.json`, `answer-not-packed.json`, `answer-other-columns.json`, `answer-other-letters.json`, `answer-text-over-two-parts.json`, `answer-text.json`, `answer.json`, `build.json`, `error-file-gone.json`, `error-link-expired.json`, `error-store-busy.json`
- listConversions: `answer-long-type.json`, `error-front-server.json`, `error-goals-missing.json`, `error-goals-null.json`, `error-types-not-passed.json`
- createConversion: `answer-errors-missing.json`, `answer-errors-null.json`, `error-front-server.json`, `error-internal.json`
- sendResults: `answer-errors-null.json`, `answer-refused-bad-time.json`, `answer-refused-bad-value.json`, `answer-refused-consent.json`, `answer-refused-for-two-reasons.json`, `answer-refused-in-future.json`, `answer-refused-lost.json`, `answer-refused-no-match-key.json`, `answer-refused-other-currency.json`, `answer-refused-too-old.json`, `answer.json`, `build-click-id-that-is-none.json`, `build-email-only.json`, `build-email-with-dots-after-the-at.json`, `build-email-with-nothing-before-the-at.json`, `build-email-written-freely.json`, `build-phone-only.json`, `build-phone-written-freely.json`, `build.json`, `error-empty-object.json`, `error-fault-for-all.json`, `error-fault-internal.json`, `error-front-server.json`

Deviations: an `error: {}` inside an entry is refused too, because an object without a `class` is no WireError. The brief asks for "an error" and does not name this case.

Skipped: none. No live check belongs to this step.

For the next step: TADBS11 finds the five faults of `sendResults` under `error-*.json`, each with `ok: true` and an error on every entry. The choices
the briefs left open (values of `field`, codes of refusals, the size limit of `listConversions`) are in `docs/DECISIONS.md` under TADBS09.
