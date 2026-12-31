# Review of TADTS15

## Found and changed

1. **Medium, `docs/ARCHITECTURE.md`, "What a caller must know".** The text said that every `unknown` outcome is read back "before anything is sent again". For a stop this is wrong: `WIRE_NOTES.setStatus` and TADTS09 say a stop is sent again, and a safety pause built from this text would wait. `sendResults` cannot be read back at all, and a transfer needs the balance and TikTok's transaction list. The point now says this.
2. **Medium, `docs/BUILD_REPORT.md`, K6.** Reading of the gate put in: start 76.2 ms and 317.25 kB, end 63 ms and 319.71 kB. The track's target is "not worse than at the start"; the shell is 2.46 kB larger, so it is written as missed as worded. The limits (150 ms, 350 kB) are met. The package is imported by nothing, and main's own last reading was 319.67 kB.
3. **Small, `docs/HUMAN_TODO.md`.** Two open points of TADTS09 had no line: what the campaign budget path answers when nothing changed, and whether an end is still stated with `SCHEDULE_FROM_NOW`. Two TADT-5 lines added.

Documents only, so no test was added. No frozen contract file was changed, by the step or by this review.

## Checked, no change needed

- The new sections against the code: file list, 23 + 4 operations and the lead notification, absent members, `accountOf` and its two nulls, identity text, the three lead regions, the signature header, `maxResults` 650 with its test, the places of the version number, error codes 40016, 40042, 40044 and 40050.
- The verify times of TADTS02 to TADTS14 against the step reports; the verify log of TADTS15 ends with `VERIFY-END exit 0 in 1229 s`.
- Every `WIRE_NOTES` entry with `confirmed: false` has a TADT-5 line (`test/harden/notes.test.ts`); I also read the "Not confirmed" lists of the step reports and of the research document against them.
- `pnpm check:licences` exit 0 (810 packages); no file copied. No file deleted against `origin/main`. No line removed from the six documents.
- One `TADTS15 | KAD14` row. The gate's K6 row carries the step name `S081`, the default of `tools/kpi/k6.mjs`; left as it is.

## Commands after the changes

- `pnpm test packages/ads-wire-tiktok`: exit 0, 51 files, 3,036 tests; `KAD14 28/28 100.0 %` (table read in a run before the changes).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node tools/checks/findings.mjs --report` and `node tools/checks/kpi-log.mjs KAD14`: ok.
- Not run: the full `pnpm verify` (the brief says so), and `pnpm accept:run`, whose recorded results I read only.
