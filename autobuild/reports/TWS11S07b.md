STATUS: DONE

# TWS11S07b · People only as the website shows them

Verify: exit 0 in 3498 s

That is run 7, on the merged tree (commit 975e2a4a8): 112,970 passed, 63 skipped, 0 failed; database rebuilt before it; 4 CPUs; tenants 0 before and 4,345 after; log `.tmp/TWS11S07b-verify-7.log`. The coordinator ran it; I read the end of its log, and `people.test.ts` (428), `extract-people.test.ts` (8), `kpi.test.ts`, `isolation-probe`, `request-path` and `definer-temp-types` are green in it.

After run 7 only files of `autobuild/handoff/TWS11/` and `packages/server/test/knowledge/profile.test.ts` changed (TWS5's own repair of the `555` case, 54f9f67c7, that one file; the coordinator ran it alone three times, 64 of 64 green). The full verify was not repeated after it. `people.ts` and `people.test.ts` have the checksums they had in run 3.

## What was built

- `packages/knowledge/src/profile/people.ts`: `personalFact(fact, from)` answers `personal_number`, `team_elsewhere`, `private_details`, `sensitive` or null. Pure; the lists stand in the file with a comment for each group. `withoutPersonal` applies it to the checked facts of one answer and counts the reasons.
- `packages/server/src/knowledge/extract.ts`: one call between `verifyFacts` and `storeWebsiteFacts`, for website, public and file. Refused facts count in `dropped`; the audit row gets `people: { <reason>: <count> }`, the log the same counts; never a text.
- An existing fact is not touched: only what a reading makes from now on is judged.
- `docs/DECISIONS.md` (four lines, the first: a prompt is a wish and not a rule), `docs/RUNBOOK.md` ("Knowledge: a fact about a person is missing").

## Done when

- (a) The `Verify:` line stands alone above.
- (b) `pnpm test packages/knowledge packages/server/test/knowledge`: 42 files, 2,101 passed (before the merge, on the final code of this step). `people.test.ts` has 428 cases, Swedish and English: every word of the lists, each writing of a number, and the facts that must stay (a clinic's services, a church's opening hours, "certified by the union", a founder's name and role, the business's own number). Not counted: whether exactly half of the cases are facts that stay; most cases beyond the 30 asked for are words, writings and bounds.
- (c) `extract-people.test.ts`, through the job with the scripted model, 8 of 8: each reason once with 0 facts stored, the counts in the audit row and no text, a good fact of the same answer stored, an existing fact unchanged. Run again on the merged tree with `people.test.ts` before this report: 2 files, 436 passed.
- (d) `git diff --numstat` for `extract.ts`: 10 added, 2 removed (limit 12).
- `typecheck`, `lint`, `check`: ok on the final code before the merge, and part of run 7. The isolation folders ran green before the first full run and in runs 2, 3 and 7; not separately after the later change of `people.ts`.

## The full verifies

| Run | Result | Red |
|---|---|---|
| 1 | exit 1 in 2433 s | the step's own 5 ms test (5.96 ms); `definer-temp-types` (55P03, S07b-1); `runSuite` of `tools/kpi` (10 s hook limit) |
| 2 | exit 1 in 2475 s | the step's own 5 ms test, two inputs (6.72 and 5.69 ms); `request-path` "a locked tenant answers 402" (5 s limit); `runSuite` |
| 3 | exit 1 in 2353 s, 79,355 passed | `runSuite` only |
| 4 | exit 1 in 2324 s, 79,359 passed | clean-up of `packages/db/test/isolation-probe.test.ts` (S07b-6) |
| 5 | stopped by the coordinator for the merge | no result |
| 6, merged tree | exit 1 in 3418 s, 112,969 passed | `profile.test.ts` line 153: `555` inside a random tenant id (S07b-7) |
| 7, merged tree | exit 0 in 3498 s, 112,970 passed | none |

Runs 4 to 7 and the merges were the coordinator's. `runSuite` was repaired by main's 43b7ef9c6, cherry-picked by the coordinator.

**The 5 ms test.** Its limit and its way to measure were not changed; the code was. Causes: every label made slices and ran three backtracking patterns; long lists were tried word by word at every place; the whole proof ran at every start of a number; mail and street patterns looked from every place. Now a loop walks a number once, only the words with the same first two letters are tried, the month is part of the pattern, and mail and streets start at the `@` or the digit. On a machine loaded with four busy processes, 4,000 + 4,000 characters, patterns uncompiled: at most 1.6 ms for the inputs of my timing script (at most 2.7 ms with all code unoptimised). A random search for the worst input found mostly 1.5 to 2.7 ms and one shape of 4.4 ms (a label between the parts of a wrong number); its cost was cut after that and it is a test case now, but the search was not repeated, so 2.5 ms is not proved for every input.

The faster code was compared with the version before it on over a million random texts a round. That found three mistakes, all repaired. What still differs is mostly mail addresses glued together, which are now found.

**Planted faults.** Last round on `people.ts`: 360 faults, 36 green. Ten cases were added and those that showed a gap repeated: red. The others change no result (cheap checks before the real one, windows that are only wide enough), but for two on where the next look for a number starts: no text was found that shows a difference. An earlier round had to be thrown away, because a case was red before the faults were planted. The 7 faults in `extract.ts` were all red.

## Refused although harmless

- In a `team` fact: "Member of the plumbers' union since 1990.", "Founded by the Berg brothers after 20 years in the union trades.", "Erik Lund makes union suits".
- "Anna Berg is a cancer survivor and founded the salon.", which a founder may say of herself; "Anna Berg is a politician turned baker."
- A bare list after a profession: "Anna Berg, dietitian: diabetes, allergies and eating disorders."

## Not found

- "Anna is Christian." (Christian is a name too; "is a Christian" is found).
- "He has diabetes." as a sentence of its own outside `team`: it names nobody.
- A bare ten-digit Danish number, or a bare Swedish one that starts with 0, without its label: it looks like a telephone number.
- Facts kept before this step (out of scope).

## For the reviewer

1. A personal number in another writing: century, blanks, single digits, odd groups, full-width and Arabic digits, the label before or behind, a longer number around it. Is a writing missing?
2. Is the exemption for the work and for others ("Dr Berg treats diabetes", "helps people with dementia") too wide? Look for a sentence that says it of the person and still passes.
3. Does a rule throw away what a business of these trades must be able to say, beyond the list above?

## Findings

In `autobuild/FINDINGS.md`: TWS11-S07b-1 (`definer-temp-types`: a `pg_dump` of a restore test holds a feed part that another test left filled; no wrong row), -2 and -5 (`runSuite`), -3 (`node --regexp-interpret-all` shows in a second what a pattern costs in a full run), -4 (`request-path`), -6 (`isolation-probe`), -7 (`555` in a random id; the same as TWS11-S05a-6).

Reused: `personalNumber`, `personalVatNumber`, `clean`, `ROLES`. No search for a package: a rule of this platform, no generic piece.

Deviations:
- A word of the sensitive lists does not count when the sentence says it of the work or of others; the brief says only that a sentence holds the word.
- Danish numbers and Swedish ones that start with 0 need a label or the writing with the last four apart.
- `withoutPersonal` is exported beside `personalFact`, so that `extract.ts` stays under its 12 lines.
- `ROLES` in `packages/knowledge/src/profile/details.ts` is exported (one line outside "Owns").
- The audit row is extended by wrapping the change, as `storeWebsiteFacts` is not to be changed.
- A section in `docs/RUNBOOK.md` and rows in `autobuild/FINDINGS.md`.

Skipped: none

Screens owed: none

## Attempts 2 and 3 (written by the coordinator)

- Attempt 1's gate was red, twice, in one case of `packages/server/test/knowledge/profile.test.ts` ("the logo first"): nothing of this step. The coordinator had taken TWS5's whole newer file (fc146968a) instead of only the change of commit 54f9f67c7, and that file has a case for code this branch does not hold yet. Now (0eca94393) the file is the one run 7 was green with, plus exactly that change; alone it is green three times (64 of 64).
- Attempt 2 had no report: the coordinator ran the gate before this file was back. The text above is the builder's, unchanged.
- No code changed. The full verify was not repeated; it is run 7's.
