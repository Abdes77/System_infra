# TIMPU3S06B · Repair what the second reading found

## Outcome

Nothing that a picture page holds is dropped, joined or left out without a word. An agent that did not see the work read the two repairs of TIMPU3S06 (commit ba7587187c) on 31 December 2026 and the files its review had not looked at. Both repairs were not sufficient. (Q40.451, Q40.452, Q40.453)

## Read

- packages/server/src/intake/documents/: join.ts, picture-loop.ts, picture-pages.ts, estimate.ts, extract.ts; packages/server/src/adapters/model-files.ts
- autobuild/reports/TIMPU3S06.review.md; the tests "attack 7:" and "attack 8:" in packages/server/test/intake/documents/pictures-attack.test.ts and their helpers (picture-support.ts)

## Owns

- packages/server/src/intake/documents/*.ts, packages/server/src/adapters/model-files.ts, packages/server/test/intake/documents/pictures-repairs.test.ts (new), new cases in packages/server/test/ai-eval/cases/intake-extract-pictures/, docs/DECISIONS.md

## Do not change

- packages/intake-docs, the texts sent to the model (`PICTURE_OPENING_SYSTEM`, `PICTURE_PIECE_SYSTEM`), any limit, any existing test or case. If an existing line is truly wrong, correct it and name it under `Tests corrected:`; the reviewer confirms or undoes it.

## The findings

Each was reproduced by running the code. Write the test first (title `finding <n>:`, in pictures-repairs.test.ts), see it red, then repair by cause. The repair named is a proposal; a better one is a decision line.

1. MEDIUM, `covers` and `isPart` in join.ts. A dropped reading that is any substring of the kept one goes without a mark, though no edge cut either: `male`/`female`, `paid`/`unpaid`, `Eis`/`Reis`, `vegan`/`not vegan`, `A`/`A, G`, `€12.50`/`-€12.50`, `12.50`/`(€12.50)`, `12.50`/en dash `12.50`, `12.50`/`12.50 -`, `12.50`/`12.50 CR`, `1/2`/`1 1/2`, `½`/`1½`, `12`/`10-12`, `4 kg`/`< 4 kg`, `5 mg`/`5 MG`. Bands 0-896 and 812-1708, both boxes at rows 842-868. Proposal: band edges are horizontal, so they cut whole lines. A shorter dropped value is a cut only when its row's box reaches the edge that cuts its band (a few pixels), and then only as a beginning (dropped from the upper band) or an end (from the lower one) of the kept value, at a space. Otherwise the two must be equal once spaces are joined.
2. LOW to MEDIUM, `isElsewhere` in join.ts. Rows of two different tables: `{Name: Bike, Rent price: 12}` dropped for `{Name: Bike, Sale price: 12}`, and `{Food: Nuts bar, Allergen: nuts}` for `{Dish: Nuts bar}`, without a mark. Two tables for one entry are a different reading: the row is `unsure`.
3. LOW, `NUMBER` in join.ts: marks where a line was plainly cut (`Menu 1` / `Menu 1 200 g beef`, `2 eggs` / `Breakfast - 2 eggs`). The repair of 1 should end it. A row must not be marked needlessly where both bands agree or one value is plainly cut.
4. MEDIUM, `isDamaged` in picture-loop.ts: an entry of `openPictures` whose piece does not name its page (`{}`, a word, `page` missing, `'1'`, 7, `null`), or two entries with the same or no id: ends `done`, `unread` empty, 13 of 30 rows missing.
5. MEDIUM, `repair` in picture-loop.ts looks only at pages asked in this run: `openPictures: null` going on with setting `text` ends `done` and tells nothing, where the undamaged state tells `unread` and `pictures_not_sent`.
6. MEDIUM, `cutAnew` in picture-loop.ts takes turn and layout from `assumed()` as it is now, not as the page was cut. a) Page 1 fails its first drawing, page 2 gives turn 90, page 3 is planned at 90, page 1's later look says 0: with `openPictures: null` page 3 is asked lying on its side, and 77 of 90 dishes are read. b) The same with `cards`: rows are paid again and doubled.
7. LOW, `repair` cuts every planned page: a page read to its end is drawn again, can be told as held back, and can end a run `limit` or `tokens` though nothing is left.
   Proposal for 4 to 7 and for the first line under "Left open" of TIMPU3S06.review.md (an empty list with a piece lost): for every planned page of the state, the height, `turns[page]`, `done` and `unread` already say what must be open. Set the open list to that, keep `tries` of entries that match, give a complete page nothing and do not draw it. Draw only when the height is missing, at the page's own turn and in its own kind (band or whole).
8. MEDIUM, no damage needed, `lookPiece`, `looked`, `isFinished` in picture-loop.ts: of a page higher than 2.5 times its width the look shows only the first band; the answer `none` finishes the whole page. 400 x 1200 with an empty top: one turn, `done`, 0 rows, `unread` empty. `none` may settle only what the look showed; the rest is planned and asked. The turns stay within the estimate and the limits.
9. LOW to MEDIUM, estimate.ts: the openings are counted from all found tables as they are, the run sends them through `foundForOpening` (only of the asked pages, shortened). The estimate must count what is sent, for the text opening and for the look.
10. LOW, `isHiddenOnly` in extract.ts ends before `settle`: hidden text lines and a scan past the page limit under setting `all` end `hidden_only` without `pages_over_limit`. What is not asked for a limit is told. The ending with setting `text` is a stated decision of TIMPU3S04 with a test: it stays.
11. LOW, `cleanMessage` in model-files.ts lets raw picture bytes and hex pairs with spaces through. Replace them; ordinary words, also in Swedish, Arabic or Chinese, stay readable.

## Working on this machine

- **A session may be cut off.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write the source first, then its tests, as soon as thought through.
- `pg_ctlcluster 16 main start && pnpm db:setup` once before any test.
- **Slow commands finish sooner, without running less.** `pnpm typecheck`, `pnpm lint` and `pnpm check` beside each other: one call, a log and an exit code each. Never two `vitest` runs at once, nor one beside a KPI or an evaluation: they share one database. One `vitest` run beside one lane that does typecheck, lint and check in turn is fine. While you work, run only the files you touch.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPU3S06B').checks)console.log(c.cmd||c)"`
- **All tests of the package and of those that use it** (the owner, 31 December 2026, order 1263: no whole verify for this step, TIMPU3S07 runs it), last and once, after your own checks pass; the gate reads the log only:
  `mkdir -p .tmp; nohup sh -c 'pnpm exec vitest run packages/server packages/server-admin apps/client apps/portal apps/worker apps/workspace tools/kpi/test/intake-extract.test.ts; echo "exit $?"' > .tmp/timpu3s06b-packages.log 2>&1 & echo $! > .tmp/timpu3s06b-packages.pid`
  and then **one** background command that waits (`run_in_background`, time limit 2 hours): `until tail -n 1 .tmp/timpu3s06b-packages.log | grep -q "^exit " || ! kill -0 "$(cat .tmp/timpu3s06b-packages.pid)" 2>/dev/null; do sleep 10; done; tail -n 1 .tmp/timpu3s06b-packages.log`. No `exit <code>` as the last line: the run was cut off, start it again. Change nothing meanwhile.
  Only then write `Package tests: exit 0` on a line of its own in the report. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Test notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test. Two known faults of main's tests (order 1278): brand-pictures.test.ts red with `picture_broken`, and a case at its 5 s limit while the database refuses connections beside door-marks.test.ts: name them, do not search for them and do not change them.
- Under `autobuild/` write only `autobuild/reports/TIMPU3S06B.md`. Decisions, also every place where you leave this brief, go at the very end of docs/DECISIONS.md (over 5 MB: never open it whole), under `## Final build, track TIMPU3`, one line each, starting `- TIMPU3S06B:`.
- No live model call, no key, no server started, nothing pushed, no commit.
- Reviewer: do not run the package tests; after a change run this step's checks. Read the repairs of 1, 6 and 8 as somebody who wants to lose a row, and try three attacks that are not in the report. TIMPU3S07's full verify covers what you leave.

## Done when

- every check of this step passes, and the report has `Package tests: exit 0`
- each finding has at least one test `finding <n>:` that was red before its repair; the report names it under `Findings:` with file and line of the repair
- the report has `Findings:`, `Tests corrected:` ("none" if none), `Left open:` and `For TIMPU:`

## Out of scope

- New abilities; pull request 331 (`drawCuts`, `hiddenText` of the real reader): not in main.
