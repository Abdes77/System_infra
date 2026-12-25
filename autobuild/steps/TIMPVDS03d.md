# TIMPVDS03d · The source `monday`: subitems, levels, all cases of the kit, the notices' texts

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under
"Done when" (each of them **top level**, its title the name alone or the name and then a space), every test of the files it names passed,
none skipped or todo, a type check of the step's test file (the repository's typecheck leaves tests out, so run the gate's `tsc` line
too), and the three phases, two at once: `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
Take a time in a test as the shortest of five runs or as CPU time, never as one reading of the clock; limits stay as they are.
It also runs all of packages/server/test/intake/sources and packages/server/test/connectors once, wants every case of the kit passed in monday-cases.test.ts, the figures of KIMP20 to KIMP22 at target, and a text in both catalogs and a line in NOTICES.md for every code of `NOTICE_CODES`.

**No full `pnpm verify` in this step:** the run of TIMPVDS04 covers it (board order 159, line in docs/DECISIONS.md). Stop what you started.

**Reviewer.** You did not see the work and are asked to break it. Run the step's tests yourself; plant at least three faults in the code (one of
them named here: the ids the vendor cut off are dropped instead of asked for) and see a test go red for each, then restore the file; follow each operation or export to everyone who
can call it; feed each rule an input it was not written for. Throwaway tests are deleted. The report lists what you ran, planted and read;
a review that ran nothing does not count. After a change of yours: the step's tests and the three phases.

## Outcome

Subitems and every level of a multi-level board are read whole, also where the vendor cuts its nested list. Every case of the kit passes, and each notice has a sentence a person understands.

## Read

- packages/server/src/intake/sources/monday.ts and monday-cells.ts; packages/server/src/connectors/types/monday.ts, the operations `import_children` and `import_items`; monday-long.ts; `readLines` in pipedrive.ts (a list finished by ids on the next page)
- autobuild/VENDOR_FACTS.md "Subitems" and "Added at planning"; autobuild/HARDENING_LIST.md rows 6, 9 and 14; the table of notices in autobuild/steps/TIMPVDS03a.md
- packages/server/test/intake/sources/kit.ts lines 78 to 185 and 355 to 520, then only the cases that fail; pipedrive.test.ts where it calls `sourceCases`
- `git show origin/claude/final-build-timpvg:autobuild/handoff/TIMPVG/NOTICES.md` if it is there (the form); `connectors.pipedrive` in packages/i18n/locales/en.json

## Owns

- packages/server/src/intake/sources/monday-subitems.ts; packages/server/test/intake/sources/monday-subitems.test.ts and monday-cases.test.ts (`source cases: monday`); autobuild/handoff/TIMPVD/NOTICES.md (all new)
- in monday.ts the lines that hand a subitem object to the new file; `connectors.importNotices.<code>` in en.json, and ar-XB.json by `pnpm i18n:test-language`: added keys only; a key another track has already added stays as it is and is used
- repairs of the track's earlier files with a test each, named in the report; `- TIMPVDS03d:` lines in docs/DECISIONS.md

## Do not change

Files of track TIMPV1; the kit and its cases (a case that cannot pass is a finding in the report, never a loosened case); the shared lists of TIMPVDS02.

## Interfaces

**The object `<parent>.<child>`.** A sub-item board may refuse to be paged itself, so the pages are pages of **parents**, with `subitems` nested.

- parents asked = `max(1, ceil(size / 5))`, so 100 at the size 500 and fewer after each `too_large` until it is one: the runner halves 500 to 250 to 125, and with "at most 100" the same refused request would go out three times. After the first page `max(1, floor(min(100, cap) * size / 500))`, with `cap` from the cost of the first page as in 03b
- the guard of each page: the parent board and its rows as in 03b, though of the parent's columns only the subtasks column is asked for; its subtasks column still names the child board of the key, else `not_found`; the **child board's** columns against the saved fields (gone, archived, another type: `cursor_expired`); a subitem of another board, or under a parent that is not its `parent_item`, is `bad_answer`; one without a `parent_item` is kept and counted (`subitems_without_parent`)
- **a list the vendor cut**: each parent also gives `subitems_ids`. Ids that did not come go into the source's own cursor, with nothing else about them, and the next page asks for them with `import_items`, `max(1, ceil(size / 5))` ids a call, before the next parents. Only an id that `items(ids:)` does not give either is missing for good (deleted meanwhile): the notice `subitems_not_given` with the count. An item asked for by id that now stands on another board is no longer a subitem of this one: it is left out and counted in `subitems_not_given`, never `bad_answer`. An id that was not asked for is `bad_answer`.
  **No read ends `done` with an id neither handed on nor counted**
- more than 1,000 subitems on a page: with several parents `too_large`; with one, the first 1,000 are handed on and the rest waits in the cursor. At most 2,000 ids wait there, and our whole cursor stays under the runner's 65,536 characters; more is `too_large`, so one item with over 3,000 subitems stops its object with a code: a known limit in the file head
- a page of parents without subitems is an empty page. `rows_moved` by the rule of 03c, over the parents (their `created_at` and `updated_at`) against `items_count`; a subitem that went from a parent not yet read to one already read shows only if the vendor moves the `updated_at` of the parent it left: a known limit in the file head. Long boards as in 03c, counted in pages of parents: 10,000 parents are 100 calls; the pages of ids count too

**Levels.** `import_page` with `all_levels` gives every level of a multi-level board in one flat list; an id twice, on one page or two, is one row by its id; `parent_item` gives the tree.

**Texts.** One plain sentence for each code in `connectors.importNotices.<code>`, for the person who runs the import, with `{{count}}` where it helps: what was left out or changed, and what to do. `board_too_long` says how to divide the board. In NOTICES.md, at most 80 lines, for TIMPVW: each code, which question gives it, what the person should do, its key; the calls a read takes; the account's tier and
the design's "stop at half", which only the caller can hold (TIMPVDS02); the size kept after `too_large`; that `rows_moved` is "at most"; how links to two boards are resolved.

## Done when

- every case of `SOURCE_CASES` and `EXTRA_CASES` passes in `source cases: monday`, and .tmp/intake-sources/monday.json is at target
- describe `cut lists`: a nested list cut at 25 without a word, in one parent and in all; a parent with 501 and one with 1,200 subitems; an id deleted between the two pages, and one moved to another board (the notice, and the read goes on); an item nobody asked for (`bad_answer`); a stop after each page; every subitem once
- describe `subitems`: null lists under the field limit are read again smaller, each request asking for fewer parents, and all rows come once; at one parent `rate_limited`; crossed keys of row 9 refused without a row; cursors of a board and of its subitem object exchanged
- describe `child columns`: a column of the child board goes, is archived, changes its type (`cursor_expired`), is added (nothing); `long boards`: subitems by groups, with a wait of 61 minutes
- describe `levels`: every level once, with parents; the union of ids over all objects of the account has no id twice
- describe `notices`: every code of `NOTICE_CODES` is given by at least one test and has a text in both catalogs
- the report has the heading `## Plan changes needed`, for TIMPVDS04 to 05b, with `None.` under it when there is nothing
- the three phases pass

## Out of scope

Files, comments and docs of monday.com; a call from TIMPVW; the runner; screens.
