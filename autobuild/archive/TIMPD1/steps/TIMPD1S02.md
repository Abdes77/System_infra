# TIMPD1S02 · Keys and rows

## Outcome

`matchKey`, `isMatchType` and `keyHash` answer the same for both sides, and `matchRows` says for every row of an object
without a link which record it is, or that a person must decide. Two different people never get one record, and nothing
matches by likeness.

## Read

- autobuild/steps/TIMPD1-CONTRACT.md: C1, C2, C3 (`MatchInput`, `RowMatch`), C4 (`matchKey`, `keyHash`, `matchRows`), C7 points 2 to 5, 9 and 10
- autobuild/SPEC.md, "Corrections of the design review", point 2 (it changes D7 and 4.2)
- docs/design/part-40-changes.md: D2, D3, D4, D7, and 4.2
- packages/server/src/intake/decide/types.ts
- packages/server/test/intake/decide/suites/keys.ts, suites/candidates.ts and their files in cases/
- packages/server/src/inbox/leads-resolve.ts lines 70 to 95

## Owns

- packages/server/src/intake/decide/keys.ts, candidates.ts (new)
- packages/server/test/intake/decide/keys.test.ts, candidates.test.ts (new)
- docs/DECISIONS.md: `- TIMPD1S02:` lines at the end of the section `## Final build, track TIMPD1`, only for a decision of your own

## Do not change

- types.ts and the fixtures/, cases/, suites/, fixtures.test.ts, pure.test.ts of S01 and S01b: they are the specification of this step, for the builder and
  for the reviewer (the gate compares them with the commit that closed S01b). If one
  contradicts the contract or the design, report `STATUS: BLOCKED` with the case.
- packages/server/src/inbox/** (another track changes it) and everything else outside "Owns".

## Interfaces

- Consumes `normalizeEmailKey` and `normalizePhoneKey` by import from `../../inbox/leads-resolve.ts`.
- Provides the signatures of contract C4. TIMPD2 calls them.
- `keys.test.ts` calls `keysSuite` and `candidates.test.ts` calls `candidatesSuite` with the real functions; add tests of your own
  under other titles when you meet a case the suites lack.
- `matchRows` uses maps, no loop of rows over rows: 100,000 rows against 100,000 records in well under half a second.
- Holders are counted before the taken ones are left out: a shared `info@` address held by a linked person and a free colleague never links the row
  to the colleague. A comment in the code says so.
- The doc comment of `matchRows` says: all rows of the object without a link in one call, never slice by slice, or two rows with one
  key could both get the record; `one` is a proposal: a match by the field that names a record is only a suggestion (D4, the caller decides from `by`), and in an
  unseen run the caller holds every `one` as `suggested` (C7.5); all candidate ids are given, cutting them to 20 is the caller's.
- The doc comment of `matchKey` says why a number without a country code has no key (a guess could join two people), and why a web address with a
  query has none (`profile.php?id=1` and `?id=2` are two people; C7.12).

## How to work

Slow commands finish sooner **without dropping any test or check**: independent parts (typecheck, lint, check, this track's tests) run at
the same time in one call, as far as 4 CPUs and 15 GB bear it; a full `pnpm verify` runs alone, in the background, with the
exact commands of contract C1 (waiting in calls under 10 minutes); a script that checks or
measures finishes in about a minute unless a reliable answer needs longer; the speed test (Q40.614) never runs beside other heavy work.
Contract C1, "Time", has the commands. Stop only processes you started.

## Done when

- `pnpm test packages/server/test/intake/decide/keys.test.ts packages/server/test/intake/decide/candidates.test.ts` passes
- the plan's count of passing tests per title holds (S01's titles, none skipped), run without a database
- KIMP50, pure half: every certain pair of the fixtures is found and no wrong one; the report has the numbers on a line that begins `KIMP50:`
- the plan's type check of the test folder passes; nothing outside "Owns" changed
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- last: a full `pnpm verify` that exited 0, run with the commands of contract C1 ("A full verify and its report line"), so that `.tmp/timpd1/verify-TIMPD1S02.json`
  and `.exit` are there and newer than every file of the track; the report has exactly one `Verify:` line, `Verify: exit 0`

## Out of scope

- Reading holders, links and `taken` from the database, holds, `suggested` (TIMPD2). Fields, gate and comparison (S03, S04).
