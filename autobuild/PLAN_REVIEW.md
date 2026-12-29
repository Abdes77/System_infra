# Plan review, track TAS12

Round 1, 29 December 2026. Three critics (A architecture, S step design and gates, C cost); 42 findings. The track session decided where they left a choice. MUST and SHOULD as the critics gave them.

## A, completeness and architecture

1. MUST, the reader outside the server has no track. **Applied**: no brief, check or comment names a track; S06 records the gap in ARCHITECTURE, HUMAN_TODO and DECISIONS and a check refuses the old name; the track session tells the chain session.
2. MUST, a test of S03 contradicts `system-file.ts`. **Applied**: S03 states today's answers (declared `text/plain` is kept as `….html.txt`), the file is under "Do not change".
3. MUST, a page kept as text reaches the model raw. **Applied**: S02 judges the name and the first characters; also for `text/csv`, which has the same hole. The stored type stays. In attack 3 of S04.
4. MUST, hidden places missing in XLSX. **Applied**: merged cells, colour by theme, index and fill, runs, default width, small fonts, each with a named test in S01a and its counterpart in S01b.
   **Not as proposed, one point**: `zeroHeight="1"` hides only rows that are not written (ECMA-376, 18.3.1.81); a written row says itself whether it is hidden, so a value under it is seen. The test says that.
5. MUST, large honest sheets give nothing. **Applied**: `keep` (500 rows, 20 tables), all rows counted, "at least" when a limit ends the count.
   **Added**: merged ranges stand behind the rows, so an early end would let covered text through; S01a searches the rest for them, and gives `unpacked_too_large` when the end of the part is not reached.
6. MUST, holes in the S02 gate. **Applied**: `checks/reader-off.mjs`: new files too, `documents.ts` not left out, value imports, `import()` and paths. In S02, S03 and S04.
7. MUST, the switch does not hold for files already read. **Applied**: asked at each call in both directions, `reading_off` never final, no migration; two named tests in S02, attack 7 in S04.
8. SHOULD, the registration point stands in the assistant. **Applied**: neutral `packages/server/src/adapters/document-reader.ts`; the assistant consumes it.
9. SHOULD, two tenants at once. **Applied**: attack 2 of S04.
10. SHOULD, long pages lose their picture. **Applied**: S02 draws once more, narrower; named test.
11. SHOULD, faint text on picture pages. **Applied**: named as not covered in S02 and S06, tried in attack 3 of S04.
12. SHOULD, the HTML decision is not where callers look. **Applied**: S03 owns the comment of the contract and exports the mapping. No row in UI_DEFERRED (S8).
13. SHOULD, only one way out is tested. **Applied**: S03 lists every reader of the type and the bytes, and tests each sender.
14. SHOULD, `sheet_rows` promises rows that were cut. **Applied**: `sheet_cut:<page>:<rows>`; `rows` counts all rows; named test with three wide sheets.

## S, steps and gates

1. MUST, the second run can pass over red. **Applied**: there is no second run. Each suite runs once, by its own command, with its whole output kept, and is judged by `resultOf` of `tools/accept/run.mjs`.
2. MUST, the browser suite is judged loosely. **Applied**: failed, flaky, skipped and not run are each a failure, the floor holds; GitHub's `e2e` is named as open proof. It runs to its end, as decided, and is then "missed on time".
3. MUST, an old pass counts. **Applied**: `docs/acceptance/suites.json` is neither read nor written; a KPI counts only when this run wrote its reading; no fresh database is a failure of K1.
4. MUST, a second start mixes two runs. **Applied**: `apart-lib.sh`: process file, run id, own log and worktree, one end of its own id, refusal while either script runs.
5. MUST, the S02 grep matches nothing. **Applied**: replaced by `reader-off.mjs`, tried against seven planted faults; it fails when it finds too few sources.
6. MUST, the check on old tests blocks the reviewer and misses changes. **Applied**: `checks/old-tests.mjs` against the commit of main: every old line still there, imports aside; fixtures the same bytes. Also in S04.
7. MUST, nothing says when to wait. **Applied**: HANDOVER.md, and `evidence` is the first check of each step.
8. MUST, S06 orders what rule 16 forbids. **Applied**: no row in UI_DEFERRED; the need for words stands in ARCHITECTURE.
9. MUST, the floor can be lowered unseen. **Applied**: `tools/accept` and the tools of the count are protected in S05, `suites.json` is part of the code compared, limits and floor are read from the commit.
10. SHOULD, a review that changed code is not verified. **Applied**: `<step>r`; the gate compares the content.
11. SHOULD, names do not prove cases. **Applied**: `checks/named-tests.mjs` with `named-tests.json`: each named case passed, none skipped.
12. SHOULD, KTAS12A can read 100 % while files fail. **Applied**: exact outcome and code a file; three codes stand in no row; asserted, not only printed.
13. SHOULD, an open finding cannot be recorded. **Applied**: its form stands in S04, HUMAN_TODO under "Owns".
14. SHOULD, a new start erases a red run. **Applied**: logs are never overwritten, a cause is required, S05 lists every run.

## C, model, cost and time

1. MUST, `start` beside a running run. **Applied** with S4: it refuses; `stop` ends the old one first.
2. MUST, the wait is not written. **Applied** with S7.
3. MUST, S04 is too big. **Applied**: the named files went to S03, not to a step of their own (decided: one gate and one full verify fewer); the reading is the diff of the sources.
4. MUST, S01a on too dear a model. **Applied**: split into S01a (XLSX) and S01b (ODS), the assistant's reader is S01c; all three on the cheaper one.
5. MUST, an hour on runs known to be cut off. **Applied** with S1: straight to the own command. It is done for every suite, also `check:selftest`, because `accept:run` keeps only 20 lines.
6. SHOULD, order and stop. **Applied**: check:selftest, kpi:k2, kpi:k1, verify, test:e2e; the first real failure ends the run.
7. SHOULD, K1 and K2 five times. **Applied**: not by the builder of S04; in its gate and in the acceptance.
8. SHOULD, the full verify twice on the same content. **Applied**: taken over when the content is equal and it ended with 0; the log names the run.
9. SHOULD, S05 checks twice. **Applied**: KTAS12A is read from the log; lint, check and the named files run in the gate only.
10. SHOULD, the briefs do not say that they replace the rules. **Applied** in both parts, with the real duration.
11. SHOULD, split S02. **Not applied**, decided: one step saves one full verify; the reason stands in its `why`.
12. SHOULD, "no right changes" is not tested. **Applied**: the calls and order of `mayUseFiles`, `ownFile`, `fileForDownload` are frozen in S02 and S04, shown by the diff in the report and read by the reviewer.
13. SHOULD, S02 does not need the spreadsheets. **Applied**: `depends_on` is empty; the brief says what holds without `sheets.ts`.
14. SHOULD, time tests go red under load. **Applied**: constants for about 0.7 s alone (80 MB unpacked, 100,000 kept cells, 1,500,000 elements, 4,000,000 steps), from new measurements; the 2 s stay. The 100 ms of S04 became 200 ms for a request beside two hostile files.

## Tried on 29 December 2026

- `verify-apart.sh`, `accept-apart.sh`, `accept-suite.mjs` in a small repository with made-up suites: second start, start of the other script, changed code, change of documents only, red, stopped and died runs, a foreign end line,
  a flaky test, too few tests with a lowered floor, no fresh database, no reading, a changed reading, the full verify taken over. Each gave the refusal it should.
- In this repository: a real full verify started and stopped (worktree gone, no process left), the acceptance up to `check:selftest` (24 s), stopped.
- `reader-off.mjs`, `old-tests.mjs`, `named-tests.mjs`, `readings.sh`, the export check of S01a and the grep of S06 against planted faults, and once without one.
- Not run: a full verify to its end, `test:e2e`.
