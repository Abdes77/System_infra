# Plan review of track TIMPVG

Three read-only critics read the plan and its ten briefs on 22 December 2026, all on Opus at high: cost, models and gates (C);
architecture (A); step design (S). Each finding was checked against the code before it was applied. The plan has eleven
steps after it. Step ids below are the new ones; the critics used the old ones (old S06 is now TIMPVGS06 and 07, old S07 to S10 are now 08 to 11).

## Cost, models and gates

| No. | Finding | Result |
| --- | --- | --- |
| C1 MUST | The acceptance step raises the verify limit | Applied: `pnpm verify` is in no gate; the gate reads the copy of its `vitest.json` and the line `Verify: exit 0`. The phases were added; no limit is raised |
| C2 MUST | One kit case is skipped for Contacts | Applied: none is. TIMPV1 adds `fixedFields` to its kit; the Contacts source is the last build step before harden and needs it. The critic's fallback is one paragraph, for the case that it has not come |
| C3 MUST | The K6 row gets the step `S081` | Applied: `K6_STEP=TIMPVGS10`, and the rows are looked for after the command |
| C4 MUST | The reviewer of the documents cannot correct a sentence | Applied: the gate compares with the last commit of TIMPVGS10; a check for files outside the track was added |
| C5 MUST | Corrections of the first step never reach the briefs | Applied: kind `integrate`, heading `Plan changes needed` |
| C6 MUST | No brief says what a reviewer runs | Applied: a paragraph `Reviewer` in every brief |
| C7 MUST | No full run for the two fakes, and no decision | Applied: one run at the end of TIMPVGS03 for both, with the decision line |
| C8 MUST | The second attempt is still sonnet | Applied as a decision line for the orchestrator; `ab.mjs` is not changed |
| C9 SHOULD | The proof of verify is only a sentence | Applied, as C1, in every step with a full run |
| C10 SHOULD | Named tests are not checked | Applied: one JSON run per step, with none failed, skipped or todo, each named describe and each case id. The contacts kit runs once per gate |
| C11 SHOULD | The Sheets source is too big for one step | Applied: TIMPVGS06 (pure part) and TIMPVGS07 (reading and kit) |
| C12 SHOULD | Reading lists | Applied: section 3.8, named types only, line ranges of kit.ts, run.ts and THREAT_MODEL.md |
| C13 SHOULD | Contacts waits for Sheets without need | Applied: TIMPVGS08 depends on TIMPVGS05 only |
| C14 SHOULD | The review of the acceptance step repeats every long command | Applied: it reads the live test, `.env.example` and the log rows, and reruns no suite |

## Architecture

| No. | Finding | Result |
| --- | --- | --- |
| A1 MUST | `fields` and the first page have no smaller size | Applied: 220, 50, 20, 5, 1 rows for `fields`; the first page follows `size`; the search for the header has its own cursor; 20,000 cells a page. Differs in one point: 5 and 1 rows in place of "the header row alone", since the header is not known yet |
| A2 MUST | The first page's check fails on ordinary sheets | Applied: only the saved columns are compared; a new header to the right is the notice `columns_added`. The fake has such a column |
| A3 MUST | The hash of the last row contradicts the kit | Applied: both hashes cover the saved columns; another tab id on a later page is `cursor_expired` |
| A4 MUST | The test of `google_contacts` breaks with TIMPVH | Applied: `check_access` |
| A5 MUST | Tokens are used with another `pageSize` | Applied: the size is in cursor and mark, 200 a page, the fake refuses another size with either token |
| A6 MUST | Shown leading zeros are lost | Applied; the leading `+` only from 7 digits on, so that a number shown as `+5` stays a number |
| A7 MUST | The currency is lost without a notice | Applied as the design says: a currency column after each money column, with a notice where it is not clear. The column is always there, so the set stays fixed and `same-columns` holds |
| A8 SHOULD | Rows added during a read | Applied: the notice `rows_added`; reading on was not chosen, since a sheet that grows all the time would not end |
| A9 SHOULD | Nobody can tell which link failed | Applied: `object` of the notice |
| A10 SHOULD | Other losses | Applied: `rows_above_header`, `loading_cells`, `time_cut`; links and person chips are declared out of scope in docs/DECISIONS.md and go to docs/HUMAN_TODO.md |
| A11 SHOULD | Columns beyond 500 | Applied: `columns_not_looked_at` |
| A12 SHOULD | The replacement of `same-columns` is weak | Applied through C2; own tests for a new group and a new custom key. Not applied: a column per custom key, and a reason in `figures.notes`, which the kit's own case now makes needless |
| A13 SHOULD | One revoke may end every Google connection | Applied: "Not confirmed" in TIMPVGS01, a manual check in docs/HUMAN_TODO.md, known limits |
| A14 SHOULD | Loose ends | Applied: facts and class of the scope of Contacts at the head of `google.ts`; `sheets[]` with `ranges`; tokens to 16,384 characters. TSCH2 is told through docs/DECISIONS.md and docs/HUMAN_TODO.md, not in its spec, which is another track's file |

## Step design

| No. | Finding | Result |
| --- | --- | --- |
| S1 MUST | The guard is off: two protected paths do not exist | Applied: the generator keeps only paths that are there or made by an earlier step. When TIMPV1's Pipedrive source is merged here, `pipedrive.ts` and `pipedrive.test.ts` may be added again |
| S2 MUST | Three masks against four | Applied |
| S3 MUST | 1,800 s is too short for verify | Half: the texts say 20 to 40 minutes, with the advice for a loaded machine. Not applied: a limit of 3,600 s, since no limit is raised; see C1 |
| S4 MUST | K6 step id | Applied, as C3 |
| S5 MUST | The parameter has no label | Applied: made in TIMPVGS04, named and tested in TIMPVGS07 |
| S6 MUST | The hash of the last row | Applied, as A3 |
| S7 SHOULD | `inputs` of the Sheets fake | Applied |
| S8 SHOULD | Section 3.8 | Applied |
| S9 SHOULD | `UI_DEFERRED.md` against rule 11 | Applied: the exception stands in the brief |
| S10 SHOULD | `edit` covers only numbers | Applied |
| S11 SHOULD | autobuild/SPEC.md describes another plan | Applied: ids, patterns, step table |
| S12 SHOULD | Steps that share files may run at once | Applied: a type-check file per step, and `fakes/google.ts` is closed to TIMPVGS04. Not applied: TIMPVGS06 depending on TIMPVGS05. `ab.mjs` runs one step at a time, and Sheets should not wait when Contacts is blocked (the reason of C13) |
| S13 SHOULD | An unknown time zone throws | Applied |
| S14 SHOULD | The first person of the Contacts fake | Applied: one name for the first person of every page |
