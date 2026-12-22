STATUS: DONE

TADTS11 · Lead forms and leads

Verify: exit 0 in 1289 s

Built: `src/lead-forms.ts` (`listLeadForms`), `src/leads.ts` (`listLeads`), `src/lead-region.ts` with `src/vendor/lead-region.json`; lines in `src/index.ts`, `src/notes.ts` and `test/open.ts`; 6 fixtures for `listLeadForms`, 20 for `listLeads`; `test/lead-forms.test.ts`, `test/leads.test.ts`, `test/leads.node.test.ts` and their shared `test/leads-run.ts`; six lines in `docs/DECISIONS.md`, seven in `docs/HUMAN_TODO.md`, one in `autobuild/FINDINGS.md`.

## Done when

1. Fixture check of the plan (check 3, run as written): exit 0. Checks 1 (contract hash), 2 (package tests) and 4 (behaviour script): exit 0. The checks that read this report were not run as written; what they ask of the full run holds (successful, 1,531 test files, the three test files passed, started after the last change in the package).
2. Fixtures per stage, in `test/fixtures/listLeads/`: task made `answer-task-made`; running `answer-task-created`, `answer-task-running`; done `answer-task-done`; failed `error-task-failed`; CSV `answer-csv`, `answer-csv-next-region`, `answer-region-without-leads`; JSON error `error-json`, `error-expired`; text error in the CSV `error-text`; also `answer-zip`, `error-columns`, `error-no-task-id`, `error-not-admin`. Zips are built in the test with `fflate` (describe `the zip`).
3. Tests in `test/leads-run.ts`, run under happy-dom and under node:
   - quoted commas and line breaks, byte order mark, ids of 19 digits: describe `the file`;
   - a zip bomb of 40,000,000 bytes that states 0, 100 or 33,554,432: stopped as `too_large`, with every byte `Inflate` gave out counted, between 33,554,432 and 34,000,000; one that states its true size is not unpacked at all (0 bytes); one that states a little more or less than it holds is an error: describe `the zip`.
4. One form with leads in all three regions, from New York and from Stockholm: describe `the regions`, and check 4 of the plan. The waiting page gives the same cursor: describe `the task`. 12,000 leads whole and in order, as CSV and as zip: describe `the file`.
5. The marked e-mail address in each of the 12 columns, for 12 ways to break a file, is in no error: describe `people's data`.
6. Commands:
   - `pnpm --filter @erp/ads-wire-tiktok typecheck`, `pnpm exec biome check packages/ads-wire-tiktok`: exit 0.
   - `pnpm test packages/ads-wire-tiktok`: 37 files, 1,775 tests passed.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
   - Full verify, two runs. Run 1: exit 1 in 1,384 s, one failed test outside this package (below). Run 2: `VERIFY-END exit 0 in 1289 s`; 1,505 test files passed and 26 skipped, 57,359 tests passed, 48 skipped, 0 failed.
7. The headings are below.

Test outside the package (finding TADT-TADTS11-1): `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)", timed out at 120 s in run 1 of 2. It passes alone (40 of 40, once, 21 s). It is the same test as in TADT-TADTS05-1. Not repaired here.

Not confirmed:
- What a region without leads answers. A file with the header row only is read as no leads. An empty file or an error ends the list before the remaining regions are asked: if TikTok answers that way, a form without leads in one region cannot be read at all.
- The code and form of the error for an expired file (the page only says `file not exist`), and the code for an account without the admin role.
- What stands in the zip: one CSV and nothing else is assumed.
- Whether `ad_id` in the file is our ad or one of its creatives.
- Whether forms moved to a Business Center (`transfer_status` `TRANSFERRED`) still come under the account.
- The same points stand in `WIRE_NOTES` (except the code for an account without the admin role), in the fixtures where one shows them, and as TADT-5 lines in `docs/HUMAN_TODO.md`.

For the chain session:
- After an error of `listLeads` in stage two or three (cursor beginning with `ask` or `file`) the task is spent: start again with `cursor: null`, whatever the error's class. An expired file may come as class `invalid` (TikTok's code 40000) or `unknown`, so the class must not decide this.
- An error in one region stops the list. Leads of regions read before are already with the caller; the new start brings them again, so drop by lead id.
- Each read of a form costs at least 9 requests and brings all leads the form ever had, because TikTok has no filter by time. TADI should read rarely and lean on the notification (TADTS11b).
- Forms with a CSV between 8,388,608 bytes and 10 MB cannot be read (`response_too_large` at the gate), and those above 33,554,432 bytes unpacked never can (`too_large`). A field `adId` in the input would help both; so would `libraryId` for forms moved to a Business Center. Both are changes of the contract.
- `parse` of a large file blocks: about 1 s for 8 MB and 3 s for 30 MB of CSV here, nearly all of it in `csv-parse`. It belongs in the job worker.
- `formId` of a lead is the form that was asked for; the column `form_id` is not compared with it.

Rule 14: no new search; the packages the research document chose were used. `fflate` lists and unpacks the zip, `csv-parse` (through `src/csv.ts`) reads the file. Written here: finding where the data of the zip's only file starts (three lines), because `fflate` does not tell it and its `unzipSync` cuts off silently at the size the zip states. The IANA zone names were chosen by country from the tz database (public domain); no file is copied, so `THIRD_PARTY.md` is unchanged.

Deviations (reasons in `docs/DECISIONS.md`):
- A file without `created_time`, `campaign_id`, `adgroup_id` or `ad_id` is an error too; the brief names only `lead id`.
- An id that is no number is an error of the whole file.
- A lead of the same second as `from` is kept. `from` without a time and a zone is refused (`day_invalid`).
- A zip with anything beside its one CSV, or with another unpacked size than it states, is an error.
- `test/leads-run.ts` is not in the brief's list; it holds the tests both environments share, as the package's other pairs do.

Skipped: the live check `node tools/ads/live-tiktok.mjs` (built by TADT2, needs a TikTok account): `docs/HUMAN_TODO.md`, TADT-5.
