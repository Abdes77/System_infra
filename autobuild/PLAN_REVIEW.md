# Review of the plan of track TIMPU (29 December 2026)

Three readers: architecture (A), step design (S), cost and time (C). Every finding was looked up in the code first. "Common" is
`autobuild/steps/TIMPU-common.md`, "gate" `autobuild/steps/timpu-gate.mjs`, "corr." `autobuild/CORRECTIONS.md`.

| Finding | What became of it |
| --- | --- |
| A1 mapping's turn sends a document's content | Applied: TIMPUS04 (turn of the mapping), TIMPUS07 cases 6 and 12, TIMPUS09, help text in TIMPUS01b, corr. 17 |
| A2, S8 `toBundle` gives no stable table | Applied: TIMPUS05 settles the target of `t1` once in `objects`, places from `ExtractedRow`; tests named; corr. 9 |
| A3 one commit cannot hold a large table | Applied: TIMPUS03a, several commits with `position`; corr. 18. The test has 20,000 rows of 25 columns, not 100,000 rows: D14 (A14) refuses more, and this is `MAX_CELLS` |
| A4 `beginObject` is a commit of its own | Applied: TIMPUS03a, TIMPUS05, TIMPUS07 (KIMP36) |
| A5, S10 time of a job run | Applied: `JobContext.deadline` in TIMPUS03a, passed on in TIMPUS05; a call only as first work of a slice with 18 s left. Added: an end after six such slices, else a server without a worker turns round for ever |
| A6 no estimate of the rest | Applied: `planRest` in TIMPUS04, announced to TIMPU3 in corr. 10 |
| A7 second confirmation wipes the first | Applied: TIMPUS04, `startState` only without a stored state |
| A8, S9 `ready` however it ends | Applied: TIMPUS05 owns `intake-run.ts` and `intake-sweep.ts`, a step in the ending commit, `touched_at` tested |
| A9 `outside` and TIMPUR's files | Applied in the gate: production code only; `tools/reader-*` and a reader's script in `tools/build` are out; TIMPUR's two adapters may import the package once `drawCuts` is there; `host.ts`, `processRunner`, `childRunner` refused everywhere in it |
| A10 picture pages if TIMPU3 lands first | Applied without a conditional step: Common "For the session", corr. 10, closing report of TIMPUS09b |
| A11 second numbering of keys | Applied: `taken` of `beginObject`, TIMPUS03a |
| A12, S6 sources without a document row | Applied: TIMPUS04 (`no_document`; `already_read` is `ready` without a model), TIMPUS06 (`no_page`), TIMPUS03b (`removeSource`) |
| A13 `status` of the first of two runs | Applied: numbers in the run itself (TIMPUS05, TIMPUS06) |
| A14 D14's limits | Applied: TIMPUS03a, corr. 19 |
| A15, S7 where the hint lives | Applied: `intake_sources.read_as` in `4050`, which a restore keeps (TIMPUS01a), tested in TIMPUS01a and TIMPUS03b. S7's place, `intake_documents`, rejected: the restore hook empties it |
| S1 missing test file passes | Applied: gate `tests`, in every such check |
| S2 old or wrong run passes | Applied: gate `verify` compares the content of the code at the start, at the end and now, the hash of the copy, the id and the start against the step's commit; `added` is a check. Content instead of file times: a file written anew with the same content is no change, and the comparison also holds after the commit |
| S3 pages deleted too early | Applied: only `lines` are emptied (TIMPUS01a, TIMPUS03a, TIMPUS04) |
| S4 TIMPUR without its binding | Applied: TIMPUS10 |
| S5 path of TIMPUR's spec | Applied: `autobuild/archive/TIMPUR/` |
| S11 two registration duties | Applied: TIMPUS01a, with `client-role.test.ts` |
| S12 form of the owed line | Applied: Common, "The report" |
| S13 TIMPS's tests, frozen clause | Applied: TIMPUS11; the same sentence in TIMPUS02 |
| S14, C9 steps too big | Applied: TIMPUS01a and b, TIMPUS03a and b. C9's cut and its sonnet for the setting rejected: ruling of the coordinator, the port goes with them |
| S15 erasure has no caller | Applied: TIMPUS01a (finding, `Not verified:`), TIMPUS07, corr. 12 |
| C1 reviewer runs a whole verify | Applied: Common; the session's `wait` makes the run again after repairs |
| C2 builder waits | Applied: gate `start`, `run`, `wait`; the files replace the report's lines |
| C3 the wait is cut off | Applied: timeout 7200000; `wait` ends when the process is gone |
| C4 review of the review | Applied: TIMPUS08 without one, TIMPUS09's reviewer reads its repairs |
| C5 K1 and K2 on a grown database | Applied: gate `prune` directly before them |
| C6 connector tests in TIMPUS08 | Applied; the whole folder still runs in that step's whole verify |
| C7 reviewer repeats the gate | Applied: Common |
| C8 documents apart | Applied: TIMPUS09b |
| C10 TIMPUS12 on sonnet | Applied |
| C11 load measure | Applied: TIMPUS09, 90 s, fails on counted things and 18 s only |
| C12 what is added to verify | Applied: 15 s in TIMPUS07 and TIMPUS09; `added ... all` is a check of TIMPUS09 |
| C13 whole large files in the reading lists | Applied: functions named, Common "Read by name" |

Warning of `ab.mjs validate`, "milestone M1 has 5 steps but no integrate step": M1 is one road through one job, each step tests on the one before; TIMPUS09 joins everything before anything is merged.
