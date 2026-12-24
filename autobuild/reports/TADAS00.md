STATUS: DONE

TADAS00, "[free] The free half together".

Verify: exit 0 in 1262 s (1566 test files, 62379 tests)

The orchestrator ran `save TADAS00` twice, each time after rebuilding the local databases: after the build (exit 0 in 1268 s, 62377 tests), and again after the review, which changed `free-half.test.ts` and one sentence of `docs/ARCHITECTURE.md`. The line above is the second run; no code changed after it. Every other command below was run by the builder, all of them on the code of that run except the readings marked "while building".

Size: 131 lines of code and word lists added in `packages/server/src/advertising/planner/`, 545 lines of tests (386 of them `free-half.test.ts`).

## Done when

- **`free-half.test.ts` passes, and every other test of the folder.** `node autobuild/steps/tada-checks.mjs tests packages/server/test/advertising/planner`: `Test Files 14 passed (14)`, `Tests 3070 passed (3070)`, `tada-checks tests: ok`. `free-half.test.ts` alone: 27 tests in 5.6 s.
  - 25 tests, one a business, each about 0.1 to 0.3 s: the facts, source, pages and entity are stored, `readBusiness` gives the facts back, the readers give the expected answers, equal to those from the file, and a run goes through three stages with the answers in `work` and ends in one commit with the state row.
  - Two plumbers at once, their facts under the same ids: no word that only one of them has stands in what was read, answered or stored for the other; the run id and lease of one give nothing in the other.
  - One tenant with planted names of "Tightened", points 4 and 5: none comes out of a reader, the run or the state row, and the honest texts beside them do.
  - The inbox trade is taken from the case file, not from the database: the brief names only facts, source, pages and entity.
- **The three rules have their tests, in both directions, in English and Spanish.** 49 sentences and one test over every new word in `trades.test.ts`, 13 rows in `quote.test.ts`. No expected answer of a case changed, and no older expectation either.
- **`pnpm kpi:k1 --gate` passes**: exit 0, "K1: 0 leaks (2520 cases, 0 failed; tenant tables covered 98 of 98; tenant procedures covered 225 of 225; tenant jobs covered 49 of 49)".
- **The gate.** `free`: ok. `scope`: ok. `covered TADAS00 packages/db/test`: ok, covered by the full run. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `clean`: ok, after the orchestrator fetched `origin/main` as a reference (nothing merged); before that it failed because this clone had no such ref. `report` and `verified` need this file, so they were not run on it: `verified`, run before it was written, asked only for the line `Verify:`.

## What changed

- `trades.ts`, `words/restricted.json`: rules 1 and 2. The four entries with "al", and the new lists `payers` and `work`.
- `quote.ts`: rule 3, a sentence with an entry of `serves` is no bare list.
- `state.ts`, a seam mended at its cause: `set_by` was the actor's user id, but staff act with `userId` null, so it would never have said who saved. It is now the staff id, else the user id, with a test.
- Functions that stood twice are one: `setOf`, `entryAs`, `isYear` (`sentences.ts`) and `isId` (`state.ts`).
- `support.ts` in the test folder holds what `knowledge.test.ts` and `free-half.test.ts` share.
- `docs/ARCHITECTURE.md`, section "Advertising: the planner (track TADA)"; four lines in `docs/DECISIONS.md`.

Provides:

- `packages/server/src/advertising/planner/sentences.ts`, for the modules of this folder: `setOf(words: string): ReadonlySet<string>`, `entryAs(text: Text, hit: Hit): string`, `isYear({ text }): boolean`.
- `packages/server/test/advertising/planner/support.ts`: `addSourceRow(db, host): Promise<string>`, `addPages(db, sourceId, [url, state][])`, `addFacts(db, sourceId, facts)`.
- Every function exported before keeps its name, parameters and result; `PlannerState.setBy` is now a staff id when staff saved.
- For TADAS04d: `answersOf` in `free-half.test.ts` calls every reader the way `gather` is to call them.

Rule 14: no search; the step holds only rules and tests of this product and a small tidying. No package was added and no file copied.

Deviations:

- A year (1900 to 2099) directly behind an office does not lean on it, so "Prieto for Mayor 2026" stays `political`; nor does the rest of another entry of `offices` ("city council member"). The brief's list names neither; both are no further noun.
- A hyphen or an apostrophe directly behind an office counts as a word that leans ("mayor-elect", "Mayor's Day"), not as punctuation.
- Entries of the political lists that end in an office themselves ("running for mayor", "for mayor", "para alcalde") follow both points of rule 2. So "Prieto for Mayor: jobs for Tampa", in one sentence, is no longer `political`: the brief keeps only votes in a sentence about work.
- `smallWordsIn` and `smallWordsOf` stay two functions, though they follow one rule. Tried as one (while building), the slowest of the reading tests took 618 ms where it had taken 455 ms, with a limit of 800 ms.
- `state.ts` and `state.test.ts` belong to TADAS10a, `pictures.ts` and `knowledge.test.ts` to TADAS04a; changed as "files of the free steps, to mend a seam at its cause".

Skipped: none.

Plan changes needed:

- **TADAS04d**: "the same facts in another order give the same `hash`" does not hold by itself: `whatOf`, `offerOf`, `customersOf` and `provenIn` follow the order of the facts they get. The brief has to say in which fixed order `gather` reads them for the hash.
- **TADAS10c with TADAS13**: `openRun` takes `causeMark` before its `also` runs, but `addCause` as briefed makes the mark itself, inside `also`. It needs an optional `mark` given by the caller, or `planner.run` cannot open the run and write its cause under one mark in one transaction.
- **TADAS08**: it protects `packages/server/test/ai/ads-text`, which exists neither in this branch nor in main `3dc414200`. A protect list with one missing path protects nothing: check it before the step starts.
- **TADAS14a, TADAS14c**: they protect `packages/server/test/advertising/planner/cases/bad`, which is not there yet; earlier steps make it. Check it in the same way before they start.
- **`autobuild/steps/TADA-brief-rules.md` and `TADA-lists.json`**: they lack the four entries with "al" and the lists `payers` and `work`; the three rules of this step's brief win over "Tightened".
- **Possible still, by the words of rule 2**: "running for mayor or governor", "Candidate for the U.S. Senate from Ohio" and "running for mayor this year" are not `political`, because "or", "from" and "this" are not among the words allowed behind an office; "Paid for by friends of Prieto" is not, because a small letter follows. "Candidate for office? Call us." still is.
- **Possible still, by rule 3**: "We serve Tampa, family from Miami" proves Miami, which stands behind "serve". Lost, and safely so: "Tampa Service Area" proves nothing.
- **Possible still, from the review of TADAS04f** (`autobuild/reports/TADAS04f.review.md`, its findings 3 to 9 and 11 to 15; no word was added for them): campaigns in other words ("Reelija a Prieto"); roles in the plural; surnames that end like a thing ("Oswaldo Manning"); the city as part of a name; a brand with the role behind the name; a person in front of a list of places; "Sunday Brunch" lost as a title; what stands below a place ("(coming soon)"); "We serve Paris in Texas."; missing words in `exclusions`; "33602 Customers" as a postal code; claims with words or signs no list has.
- **Not compared line by line**: TADAS05, TADAS09b, TADAS10d and TADAS12c were read for the names and functions they use of the free half, and nothing else was found. The other waiting briefs were only searched for those names; TADAS01 compares them.

Merge notes:

Read on 24 December 2026 in the branches of the three tracks, by file, without merging:

- `packages/db/test/tenant-tables.test.ts`: we raise "keep in all" from 38 to 40 and the second count from 36 to 38. TADS has 50 and 48; together 52 and 50. TADH and TADW leave both counts.
- `packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json`: added entries only; keep those of every track.
- `packages/db/src/contract.ts`: TADH adds its `ads_*` functions, we `ads_planner_settings`; keep all, and the same in `packages/db/src/platform-api.ts`, which was not compared.
- `packages/server/test/isolation/client-functions.test.ts` and the CF-8 rows of `docs/THREAT_MODEL.md`: TADH adds to CF-8 as we do; keep both sets of functions, each with its check.
- `packages/db/src/schema/tenant.ts`, `packages/db/src/schema/platform.ts`: we add three tables, not compared with the others; keep all.
- `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `autobuild/FINDINGS.md`: added at the end by every track; keep every section and line.

Told by the chain session, not checked here:

- Main `3dc414200` brings a required input `calendarBusy` for tests that call the audit or schedule procedures, and new entries for the lists of limits, restore kinds and connection uses; `packages/server/src/connectors/uses.ts` names every table with a `connection_id`.
- `sql-isolation.test.ts` may pass its 5 s limit when tenant tables are added. The repair is pull request 174; the frozen test is not to be touched.
- TADH is pull request 184. There `feature_off` on a pause means NOT stopped.
