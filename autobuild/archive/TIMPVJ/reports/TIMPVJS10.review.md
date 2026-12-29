# Review of TIMPVJS10

Every sentence of the step was read against the connector, the source, the fields file, the runner and the reports of TIMPVJS01 to TIMPVJS09. No false claim of a check against Jobber was found. Some sentences were wrong or left something out; those in `docs/` are corrected. The corrections to the builder's own report stand below, because a reviewer may write only this file under `autobuild/`.

## Found and corrected in the documents

1. **Medium, `docs/BUILD_REPORT.md`, K6.** The row gave the navigation at the end (p95 94.4, 86.6 and 82 ms) and "target met" for "not worse than at the start", without the reading at the start, 60.8 ms (`TIMPVJS01.md`). It now has it, and says that the bundle meets the target while the navigation is slower than the row at the start, though under its limit of 150 ms. The cause was not looked into.
2. **Medium, `docs/ARCHITECTURE.md`, known limits.**
   - Rows passed over were told as a fact. They follow only if Jobber's cursor is a place in the list, which is not known.
   - Added: more rows joining than the next page holds; a job without a time in a read of changes; an empty 204 or 304 to the first question of `fields`; a number field whose id ends in `_length` or `_width`; a pool too small for one note. In that last case every client is counted as cut, those without a note too (test J8), not only "parents with notes" as `TIMPVJS08.md` says.
3. **Low, `docs/ARCHITECTURE.md`, errors.** "A status other than 200 is no answer" could be read as covering 401, 429 and 503. The runner judges those from 400 on; only the others are `bad_answer`. Also: the caller, not the source, reads an object anew after `cursor_expired`, and the filter is asked from one second before `since`, not before "the last read".
4. **Low, `docs/ARCHITECTURE.md`, left out.** The visit and invoice schedules of a job (how it repeats), the tax details of a quote and the product behind a quote line are neither read nor counted, and no list named them.
5. **Low, `docs/THREAT_MODEL.md` and `docs/BUILD_REPORT.md`, TIMPVJ-P1.** "Signed out for good" is now "until somebody signs in again" (`failedNow` in `connectors/oauth/refresh.ts`). That the refresh tokens rotate is now "reportedly".
6. **Low, `docs/HUMAN_TODO.md`, 12.TIMPVJ-6.** The live test does not settle the answer to a cursor that has grown old either (`TIMPVJS09.md`); added.

## Corrections to the lists of `TIMPVJS10.md` (that file is unchanged)

For TIMPVW, which takes the sentences from there:

- `version_old` also comes when Jobber warns that the version asked for is about to end. Sentence: "Jobber answered with another version of its interface than the one we asked for, or says that this one is about to end."
- Left out, "Lines of requests; notes of properties and users": no source shows that Jobber has them (F34, vendor note section 3.3). Read it as "if Jobber has them".
- Left out, to add, each not counted: the visit and invoice schedules of a job, the tax details of a quote, the product behind a quote line.
- Screens: "Jobber gives no counts" should be "our source gives no counts". `projects.get` is a procedure of TIMPS, not of TIMPVW; TIMPVW only pauses the run with its code.

## Checked, no change needed

- The ten objects and their order, page sizes, 20 lines and 10 notes, waits, the 9.3 hours (5,000 x 3,350 / 500), the limits of 200, 1,000 and 6,000 pages, the error codes.
- All 20 notice codes of the source are in the list, `too_many_fields` of `joinFields` among them. `notes_not_read` says "up to"; `rows_fewer` and `rows_moved` say "may".
- `docs/HUMAN_TODO.md`: the terms line is first, with address, date and the four answers. TIMPVH, TIMPVGS10a and TIMPVJ-P1 stand on the first lines of items 2 and 7. The redirect address agrees with `.env.example` and the code.
- `autobuild/FINDINGS.md`: eight lines, one for each row TIMPVJS08 proved, with its severity, trial and proposal.
- The other KPI readings and the times of the full runs, against `docs/KPI_LOG.md` and the reports. The `docs/HOWTO.md` row and the two `docs/DECISIONS.md` lines.
- No copied file, no secret, no frozen contract file and no path of the "not allowed" list was changed, by the step or by this review.

## Files changed by this review

`docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/HUMAN_TODO.md`, `docs/THREAT_MODEL.md`; only sentences this step had added. `autobuild/state.json` was already changed when the review began and was not touched.

## Commands, after the last change of the documents

- `node autobuild/steps/timpvj-checks.mjs documents`: ok, exit 0
- `node autobuild/steps/timpvj-checks.mjs outside`: ok, exit 0
- `node tools/verify.mjs --only check`: exit 0
- No full `pnpm verify`, as the gate note says: only documents changed. No test was run, and nothing was checked against Jobber.
