# TIMPVGS10: review

One small problem found and fixed, in the live test. No file under a `src` folder and no frozen contract file changed, in the step or here.

## Found and changed

1. **Minor.** `packages/server/test/live/intake-google.live.test.ts`: the full read of contacts stops after 50 pages without
   a word. It then printed `sync token length 0` and passed, which reads as if Google had given no sync token, one of the
   points the check has to settle. The line now also prints `more 1` or `more 0`, with a comment. There is no test for it:
   it is one printed value in a test that is skipped without a token, and it was not run against the made-up vendor.

## Found and left

2. **Note.** `docs/KPI_LOG.md` has three K6 rows of this step, not the two the report speaks of: 106.8 ms (24 December),
   69.5 ms and 95.5 ms (25 December). The report quotes 69.5 ms; the last row and `autobuild/kpi.json` say 95.5 ms, from a
   later run of the command, after the report was written (by the times, the gate's). All three meet the target of 150 ms. The log only gets
   rows, so none was removed. Against the merge base with `origin/main` it has 6 lines added and 0 removed.
3. **Note.** `.tmp/intake-sources/google_sheets.json` now says 822 requests, the KIMP21 row 821. The report names such a
   difference of one between runs for Contacts only; it happens for Sheets too. The figures KIMP21 measures are 0 in both.

## Checked by reading

- Nothing secret is printed: statuses, byte counts, counts, lengths, 1 or 0, and codes. A failed call gives its code only;
  an answer of the wrong shape is `bad_answer`, without the vendor's text; the input errors name a field, never its value.
- No request without the variables: both describes are skipped, also when a variable is empty.
- The requests are the connectors' own, through `egressFromEnv()`, with the token as the secret `oauthAccessToken`. Every
  point of the brief's list is asked, and the inputs stay within the limits the operations set.
- `.env.example`: both variables, empty, each with its comment. They split no older comment; the line after them is so on `main`.
- The KIMP rows match the JSON files but for point 3, and say "fake only: Google was not called".
- The full run, from its files and not run again: exit 0 in 3,269 s, began 02:30:40 UTC, after the last commit of TIMPVGS10c
  (02:19:16 UTC); 111,300 of 111,365 tests passed, 0 failed, `google-harden.test.ts` in it with 126. It ran before the change above.
- Nothing was copied from elsewhere, so no row in `THIRD_PARTY.md` is missing.

## Run after the change

| Command | Exit | Time |
| --- | --- | --- |
| `pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS10.json` | 0 | 3 s |
| `env -u INTAKE_GOOGLE_ACCESS_TOKEN -u INTAKE_GOOGLE_SPREADSHEET pnpm test:live intake-google` (2 skipped, both lines on stderr) | 0 | 11 s |
| `verify.mjs --only typecheck` and `--only lint`, two at once | 0 and 0 | 63 s together |
| `node tools/verify.mjs --only check` | 0 | 98 s |

No suite, no K6 and no full verify was run, as the brief says. No server was started; PostgreSQL was running and still runs.
