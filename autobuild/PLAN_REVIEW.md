# Plan review, track TADQ

Written by the planning agent on 25 December 2026. Three critics (Opus, high) read the first plan of 15 steps: A completeness and architecture, B step design, C model and cost. The orchestrator settled the open choices. Each finding was
looked up in the code before it was worked in. The plan has 16 steps now: 7 free (TADQS01, 02, 03a, 03b, 04, 05, 06), 9 waiting for TADS. "Common" is `autobuild/steps/TADQ-common.md`.

`node autobuild/ab.mjs validate`: 0 errors, 15 warnings, all the same: `protect` names the folder of the cases, which does not exist until TADQS01 has made it; TADQS01 is the first step, so the path is right.

## A. Completeness and architecture

- A1 applied: `billing_advance` (0644) does close a tenant without `tenants.close`. TADQS06: the two calls stay, an hourly part in `LIFECYCLE_HOURLY` with a cursor and 200 tenants an hour; cases for both ways and for a second call that throws; a decision.
- A2 applied: Common, lines T4 and T5, any state; cases in TADQS01; day 29 in TADQS06 looks at `ready`, `failed`, `choose`, `listing`. Facts in `listing` cannot occur any more (`refresh` leaves `failed` as it is) and a check of the table refuses them.
- A3 applied: `tried_at` in 4195 (TADQS04); "When a try is due" and T2 in Common; cases at 59 and 61 minutes after a success, a final failure and a 429; who goes back to listing stands there too.
- A4 applied: TADQS04 owns `client-role.extras.json` (with the sentence tenancy.md 1.2 asks for), `tenant-tables.test.ts` (65 and 63) and `src/schema/tenant.ts`.
- A5 applied: line C5, `signedInAgain`; TADQS05, `readFresh` in TADQS06, `choose` in TADQS08; a case for 05 and one for 08.
- A6 applied: "Time of a run" in Common: 2 + 10 + 5 + 2 seconds, added up by a test; every write refuses after an abort; a renewal in front of the second request.
- A7 applied: `created_at::text`, and a test on a row made by the column default.
- A8 applied: line C4 with the three reasons Google documents; `readError` in TADQS03b; fixtures in TADQS01; a decision. Every other 403 as the spec says.
- A9 applied: TADQS09: the port writes the read time beside `last` and `claims`; a fresh entry survives the daily job; TADQS07 looks up who writes them.
- A10 applied: `copies.test.ts` reads every `tenant.ads_*` table; `COPY_EXCEPTIONS` with reasons, filled by TADQS07 for TADS's tables. New with it: the planner's two may be exceptions only while the port does not exist, so no step is red on purpose.
- A11 applied: day 29 scans the other schemas and the captured output, also after a write that a check refused; TADQS05 throws such errors anew with their code alone.
- A12 applied: tenant B with the same `location_id` in every closing test, and a case in TADQS01.
- A13 applied: "Text" in Common; a case for the line break, the joiners and the marks.

## B. Step design

- B1 applied: the report line of TADQS06 orders the pause word for word and the gate asks for `Plan changes needed: PAUSE`; TADQS07 says what a wrong start costs; a note in `plan.json`.
- B2 applied with A2.
- B3 applied: `tests` leaves the folder of the cases out when it looks for ids; TADQS01 may not write an id in brackets. Tried with a stand-in for vitest: red with ids in `cases.test.ts` only, green when the job's test has them.
- B4 applied: the check compares with the merge base of `origin/main`. Tried: a corrected line of ours passes in the review, a removed line of `main` fails.
- B5 applied: the table "Fact, Google's member, Rule", the units, "Lists" and the numbered states in Common, read again on Google's pages; TADQS01 writes what it still misses under `Doubts:` and does not freeze it.
- B6 applied: members per file, `line` for each state case and a case for every line of the table, `needs` only in TADQS09 and not in all of its cases. Tried with eight wrong inputs and a right one.
- B7 applied: Common, rule 9.
- B8 applied with C3: TADQS03a and TADQS03b; no other split.
- B9 applied: lint, typecheck and one full run on the merged code are part of TADQS07 itself.
- B10 applied with A4.
- B11 applied: `Base red:` in Common, rule 4; the orchestrator runs the untouched branch before TADQS01.
- B12 applied: the script holds the two blob hashes; Common names the `git fetch`. Tried: right content with the decision line passes, without the line or with one more line it fails.

## C. Model and cost

- C1 applied: Common, rule 3: `run_in_background` with `timeout: 7200000`.
- C2 applied: Common, rule 11; `readBusinessProfile(ctx, clock)`; the clean job the same; the HOWTO section under "Read" of 03b, 05 and 06.
- C3 applied: TADQS03a on Sonnet, medium; profile cases carry its id.
- C4 applied: TADQS06's reviewer runs `full` again after a change of code; typecheck in TADQS07.
- C5 applied: every gate has the cheap checks first, none removed.
- C6 applied: the fake holds an answer by a promise; no test waits for a time-out.
- C7 applied as settled by the orchestrator: decided before TADQS01 by the run of the untouched branch; Common, rule 4, holds either way.
- C8 applied: 900 s for the KPIs, 1,800 s for `tests`, 3,600 s only for KAD47.
- C9 applied: TADQS02 names the parts of the two long tests; section 3 only where a brief names it; the cutting loop is `fitName` in `ads-wire-linkedin`; `cat >>` for `docs/DECISIONS.md`.
- C10 applied: TADQS15 runs each KPI once itself.
- C11 applied: with `Findings: none` the orchestrator takes TADQS13 out.
- C12 applied: TADQS10: children on a signal, tenants made once, planted faults on a small set.

## Refused

Nothing. Applied otherwise than proposed: A2 (facts in `listing` made impossible instead of allowed), A10 (exceptions for the planner's tables tied to the port), B9 (the full run is the step's own, not the orchestrator's).
