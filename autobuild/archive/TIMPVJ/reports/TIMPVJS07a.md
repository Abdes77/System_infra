STATUS: DONE

# TIMPVJS07a · The source `jobber`, second half: quote lines and client notes

Nothing here was checked against Jobber: no page of Jobber's was read and no request was made to it.

Files: `packages/server/src/intake/sources/jobber.ts`, `packages/server/test/intake/sources/jobber.test.ts`, four `- TIMPVJS07a:` lines at the end of `docs/DECISIONS.md`.

## Done when

- **Describes `long lists` and `rows lost`**: `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS07a` -> `timpvj-checks tests: ok`.
  - `long lists`: both objects whole and stopped between any two calls (sizes 50 and 7); 20, 21, 47, 22 and 21 lines, a long quote last on a page and last of all, a quote without lines; the request that belongs to each cursor (parents with their list, `ids_only` after `bare` alone, `import_rest` for `more` alone); a parent gone in the middle; the same `next` for ever, with and without rows; waits of `import_rest` and `ids_only`; `repeatLine`; the parent too large at every size down to 1; a note over 4 MiB; `ids_only` too large; the size lowered with parents waiting; the queue and the 65,536 characters; `import_rest` too large above 5; empty 204 and 304; a gone bare parent; bad parents and lines; cursors not ours.
  - `rows lost`: parent deleted between pages, line deleted before `import_rest`, `addLines` and a later delete, a short list on the page of parents and in `import_rest`, `rows_moved`, nothing on unchanged data (sizes 1, 7, 50, with and without `shift()`, `repeatLine` included), the sums of `notes_not_read` and `lines_not_read` over all ten objects written by hand.
  - The describes of TIMPVJS06 pass. One test of `plain lists` changed: it named eight objects and asked `quote_lines` for `not_found`; it now names ten and asks `notes` for `not_found`, since `quote_lines` is now an object.
- **Types of the tests**: `node autobuild/steps/timpvj-checks.mjs types TIMPVJS07a` -> `timpvj-checks types: ok`.
- **The two folders**: `pnpm test packages/server/test/intake/sources packages/server/test/connectors` -> 36 files, 1919 tests passed.
- **Phases**: typecheck and lint together -> exit 0; `node tools/verify.mjs --only check` -> `verify: ok`.
- No full `pnpm verify`, as the brief says (TIMPVJS07b covers it).

Also run, in throwaway tests that are deleted: the kit's cases (`sourceCases`) with all ten objects set to `full`, 40 of 40 passed; 60 reads of `quote_lines` at sizes 1, 3, 7 and 50, half with `shift()`, with lines and quotes deleted at random between pages: every read that missed a line which was there all the time had a notice.

## Changes to earlier steps:

None in `jobber-fields.ts`, the connector or the fake files.

## Deviations:

- The cursor also holds the object's name and `since`.
- "A cursor that would pass 65,536 characters is `too_large`" is applied with room for the first waiting parent's cursor to grow (4,196 characters). Without that room a queue could outgrow the limit at a later `import_rest`, where halving the size frees nothing and at size 1 the object would stop.
- A parent twice in one page of parents waits once and is not counted `row_repeated` itself; its lines are.

## Known limits (for TIMPVJS08 and TIMPVJS10)

- At size 1, more than 6,000 parents in a row without a line or note end the object with `bad_answer` (`EMPTY_PAGES`, run.ts). The size does not grow again in that read, so one fat parent early in a large account can lead there (TIMPVJS08).
- A pool so small that even one row of one list is dearer than it gives `parent_cut` for each waiting parent: the connector's `too_large` does not say which of the two it was.
- `gone` is no proof of a deletion; no caller may delete a record because of `parent_gone`. `deleted` is never filled.
- A line that comes again in a later answer is handed on twice; the caller keeps it once by its id.
- A quote or client that moves during the read may be passed over until the next full read.
- New notice codes: `parent_gone`, `parent_cut`.
- Nothing for `docs/HUMAN_TODO.md` or `docs/THREAT_MODEL.md` beyond these.

Existing code (rule 14): nothing generic is built here, so no search. Used what is there: `zod`, `jobber-fields.ts`, the connector's `import_rest` and `ids_only`, the runner and the kit.

## Skipped:

None. This step has no live check.

`autobuild/state.json` was already changed when the step began; not touched.
