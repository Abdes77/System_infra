# Review of TIMPVAS03 · The source `airtable`

No fault found in the source, and none of its code is changed. Four tests were missing or did not hold what they should; they are added in `airtable.test.ts`.
Two facts for later tracks are added to `docs/DECISIONS.md`. No frozen contract file is touched, nothing is copied from elsewhere, and there are no stubs.

## Found and changed

1. **`last` could be lost on the second page of the same bases (medium, test only).** The code keeps it, but no test did: every test had at most one more base on a page with a next one.
   With `last` dropped after the first page, the builder's tests hold nothing against it, and a base that goes then hides another without a word. Test added with three bases; the fault is red, in that test only.
2. **`quota_spent` as a code of the whole connection had no test (low).** The runner cannot make it of a status today; TIMPVH will. Test added for all four codes, asked of the source itself; the fault is red, in that test only.
3. **"Done when": a field there on page 1 and gone on page 2 (medium).** The builder's test takes the field away from the first page on. Test added: the cells of page 1 stay, those after it are empty, the columns stay, no notice and no error.
4. **"Done when": a page with names of 8,000 characters costs about what short names cost (medium).** It was tested only for the pure functions, against a fixed limit, not for a page. Test added in `rows` through the runner, long against short; the fault "key made of JSON text" is red.
   It uses the token entry, because of the next point.

## Found, not repaired here

5. **A sign-in makes a large page slow (medium, `connectors/call.ts`, closed to this step).** `callConnector` cleans every text of an answer by itself once there is a value to clean, as the refresh token.
   Measured on one page made for it (100 records, 498 fields, three values a cell, short names): 5.4 s of CPU by the sign-in, 0.4 s by the token. This was there before the step. Line for TIMPVH in DECISIONS.
6. **Two ways to miss a base rest on what Airtable does not document (low).** An offset of bases that counts places, or bases that change order between two pages. Both need more than 1,000 bases. Line in DECISIONS.

## What I ran

All after the full verify in the main checkout had ended. No full `pnpm verify`, as the gate note says.

- All ten commands of the step's gate, after the last edit of code, tests and DECISIONS: exit 0. That is 1,796 tests in 35 files, none failed, skipped or todo; the figures; the `tsc` line; typecheck and lint; check.
  On the first round the `tsc` line was red for a type in my own new test; repaired, and all ten run again.
- `.tmp/intake-sources/airtable.json`: rows 485, pages 8, stops 16, requests 503, planted 3; missing, repeated, badRequests, badBuilds and found 0. The token entry's own test asserts the same five zeros.
- 19 faults, one at a time, against `airtable.test.ts` and `airtable-cells.test.ts`; both source files compared afterwards, unchanged. 18 red:
  `last` not kept; `last` not compared; `quota_spent` not of the connection; the rest of the bases dropped; the next page of bases dropped; `base_gone` not counted; `none` not counted; a page without records ends the read; an odd record skipped; the size not capped; 422 of `read` as `refused`; 422 of `objects` as `refused`; no body ends a read; no body in `fields` as `not_found`; no notices of `read`; no limit of pages; the pace at 100 ms; notices keyed by JSON text.
  One green: the label cleaned again for every cell. It changes time only, and the builder's report says that no test holds it.
- A probe outside the repository: 36,000 lists of 3 to 9 bases, 1 to 4 on a page, with one base removed, added or moved between any two calls, for three kinds of offset.
  With an offset that names the last base, or an iterator that keeps its list, no base was lost by removing or adding: whole, or `cursor_expired`. The losses are those of point 6.

## What I read

The brief; the whole commit; `airtable.ts`, `airtable-cells.ts` and `define.ts`; `run.ts` from the codes to the slice; `wait.ts`; most of `call.ts`; the finished connector (the copy here is the same as the one of TIMPVAS02 in the main checkout); the fake; `drive` and the small helpers of the kit; the brief of TIMPVAS03b.
The DECISIONS lines of TIMPVAS03a and of its review are all carried over.
