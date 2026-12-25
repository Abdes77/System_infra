# TIMPVDS03c · The source `monday`: rows that move, and boards too long for one cursor

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under
"Done when" (each of them **top level**, its title the name alone or the name and then a space), every test of the files it names passed,
none skipped or todo, a type check of the step's test file (the repository's typecheck leaves tests out, so run the gate's `tsc` line
too), and the three phases, two at once: `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
Take a time in a test as the shortest of five runs or as CPU time, never as one reading of the clock; limits stay as they are.

**No full `pnpm verify` in this step:** the run of TIMPVDS04 covers it (board order 159, line in docs/DECISIONS.md). Stop what you started.

**Reviewer.** You did not see the work and are asked to break it. Run the step's tests yourself; plant at least three faults in the code (one of
them named here: the ids of the page before are no longer compared) and see a test go red for each, then restore the file; follow each operation or export to everyone who
can call it; feed each rule an input it was not written for. Throwaway tests are deleted. The report lists what you ran, planted and read;
a review that ran nothing does not count. After a change of yours: the step's tests and the three phases.

## Outcome

A read that may have missed a row says so, and a board of any length is either read to its end or refused at once. No case of the kit shows either, so the tests here are the only proof.

## Read

- packages/server/src/intake/sources/monday.ts and its test; monday-cells.ts, the table of notices in autobuild/steps/TIMPVDS03a.md; run.ts, `readSlice`
- autobuild/VENDOR_FACTS.md "Items and paging" and "Added at planning" (groups, `items_count`); autobuild/reports/TIMPVDS01a.md "Not confirmed"; docs/design/part-40-sources.md section 8
- fakes/monday.ts: the live list, its switches, groups, the clock
- autobuild/HARDENING_LIST.md rows 6, 14, 16 and 19: suspicions; rows 6 and 14 are closed here

## Owns

- packages/server/src/intake/sources/monday-long.ts and packages/server/test/intake/sources/monday-long.test.ts (both new): the state of a read over many cursors as pure functions (after this answer: what is counted, what comes next), and the tests of it through the real runner
- in monday.ts the lines that use it and the members of the cursor; repairs of the track's earlier files with a test each, named in the report; `- TIMPVDS03c:` lines in docs/DECISIONS.md

## Do not change

Files of track TIMPV1; the kit and its cases; the shared lists of TIMPVDS02.

## Interfaces

**Rows that move** (`rows_moved`). No page says that a cursor freezes its list, so a row can go to where the read has already been. The rule: **a read that cannot rule a loss out is never a plain `done`.**

- The first answer of the whole read gives `expected` = its `items_count`, and `began` = `ctx.now` less 60 s (two clocks). Both stay as they are when a group or the board begins anew
- A row handed on is **counted** when its `created_at` and `updated_at` can both be read and neither is later than `began`, and its id was not on the page before. The first condition: a later row is new, or may come from another group or place. The second: one row moved to the front shifts all others, so the last row of a page comes again at the head of the next and would stand for the lost one. The cursor holds the ids of one page
- At the end `counted` under `expected` gives `rows_moved` with the difference: so many rows **at most** may be missing. A row that was only edited, or deleted, during the read counts too; that is meant. A read finished by its first answer gives no notice
- By groups the count of the finished groups and that of the present one stand apart, so a group begun anew counts once
- **`rows_not_compared`**, the rows for which the vendor gives no number, or one that cannot be right: all of them where `items_count` is null and the read took more than one page; all of them where on a classic board more rows were counted than `expected`; on a multi-level board, where more rows older than `began` came than `expected`, its count names the top rows only: those are compared, and the lower rows are the count of this notice

**Long boards.** A cursor dies after 60 minutes, and the same board begun anew dies again. The cursor counts the calls made with the present vendor's cursor. Each page works out the calls left: the rows of `items_count` not yet handed on, divided by the limit of the next request after the first page, from the second page on by the rows given since this cursor's first page, divided by the pages since then (while that is 0, by the limit of the next request). A page without rows never makes a board long or refused by itself: it does not count in the calls made either (the kit's `never-ending`). A board is **long** as soon as calls made plus calls left are over 100, and stays so; calls made alone are enough, since `items_count` may leave out the lower levels. When the first answer shows it:

- a classic board with fewer groups than such calls is read **group by group**, each with its own cursor and time (that first page is given without rows; one call). The next group is the smallest id, as text, after the present one among the `groups` each page names, so no list is kept and none is skipped when one goes. `group_gone: true` (then there is no `rows`, `next` or `left`): an empty page, and the next group. Every other answer to a question for a group has its id in `group`, beside `rows` (03d: beside `parents`): one that is missing or not the group asked for is `bad_answer`, on an empty page too, since it would pass for a finished group. The first page of each group asks for 100 rows again, so the wait of 03b (`left`, `resetMs`) holds after each. When a group's cursor has died, that group alone begins anew; its rows are handed on again under
  the same ids, which the caller saves over (design section 8, "A page read twice is an upsert there")
- a long board that cannot be read by groups (levels, or more groups than calls) counts as one group: it begins anew once by the same rule

A board found long only later goes on. When its cursor dies it begins anew once, by groups where it can be, and is refused the second time. A board that is not long gives `cursor_expired`, as in 03b (the kit's `expired-cursor`).

**Begin anew:** when our own clock says that the cursor is dead, the new first page is the call of this question; when the vendor said so, the answer is an empty page and the next question asks (one call a page). The count of that group (or of the board that counts as one) and the ids of the page before are emptied with it.

**Refused:** a group, or a board that counts as one, whose cursor died twice; and beforehand, after the first answer, a board whose `items_count` is over `SOURCE_LIMITS.objectRows`, by groups or not (the runner would stop there anyway, after the calls were spent; for a subitem object this count is of parents and does not apply), or a board that counts as one group and needs over 1,500 calls. That limit is looked at on each page too, for a group by the calls made.
The answer is an empty page with the notice `board_too_long` and the calls, then `too_large` **with no further request**, never `cursor_expired`, after which the caller would start at row 1 three times. 1,500 calls in 60 minutes is 2.4 s a call, our judgement: a line in docs/DECISIONS.md.

**Known limits**, in the head of the file: whether `updated_at` moves with a change of place or group is not known, and a move that leaves it alone can be missed; so can a shift by more than a whole page between two calls. If a cursor stands for a row and just that row is moved, the read goes on from its new place: rows come and count twice, which can hide a later loss. On a multi-level board `calls_needed` is a lower bound, and a lost lower row shows only as `rows_not_compared`, until the live check shows what `items_count` counts. Rows handed on again count again in the runner's 250,000.

## Done when

- describe `rows that move`: **2,000 made-up histories** (`fast-check`, installed; the seed printed) over the pure functions and a small list in the test, not through the runner, so in seconds: between any two pages up to four rows are created, deleted, edited, moved in the list or to another group; pages of 5; whole and by groups (the 100 calls are an argument); a cursor that stands for a place, and one for a row. With a cursor that stands for a row, the histories never move the very row it stands for; one test by hand shows that case. Every row that was there all the time is handed on, or the notice counts at least the missing ones. Each of the two conditions of "counted", taken out, turns it red
- in it by hand, through the runner: a move after page 1; one row moved to a group already read while another is added to a later one gives the notice; nothing changed gives none; an `items_count` of null, of the top rows, of all levels, and one smaller than the rows of a classic board
- describe `long boards`: a fake board of over 100 calls (small pages set by the test) with a wait of 61 minutes right after the first page of the third group, and in a second test after its second page: all rows, fewer than twice the calls of one read, no notice; a group removed just before it is asked for does not stop the read; a group added; an answer for another group, with rows and empty, is `bad_answer`; a small budget: no 429 after the first page of any group; pages without rows make no board long; 10,100 rows are not long
- describe `begins anew`: a multi-level board whose `items_count` names the top rows only, and a board whose size is halved after page 1, each with waits of 61 minutes: no third start; the same with the vendor's refusal instead of our clock
- describe `refused beforehand`: 250,001 rows with and without groups, over 1,500 calls, a group that dies twice: the notice, `too_large`, and no further request
- describe `cursor`: every member of another type, missing or unknown is `cursor_expired` with no request; the longest cursor (500 ids of 19 digits, a vendor's cursor of 16,384 characters) stays under `SOURCE_LIMITS.cursorChars`
- the three phases pass

## Out of scope

Subitems (03d); the texts of the notices (03d); the runner; screens.
