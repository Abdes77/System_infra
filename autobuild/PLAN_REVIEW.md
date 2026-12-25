# Plan review of track TAB6, round 1 (24 December 2026)

Three critics read the first plan: completeness and architecture (A, 11 findings), step design (B, 13), models, effort and cost (C, 14). Each was checked against the code of `main`, TAB2 (`final-build-tab2-e`) and TAB3 (eb3fc7780). The plan now has 17 steps instead of 15 (new: TAB6S11, TAB6S12), a session page and a second small script. "Applied" names where.

## A: completeness and architecture

| # | Finding | Result |
| --- | --- | --- |
| A1 MUST | Golden set of every mail text blocks S10 and other tracks | Applied: S01a keeps the block `billingMail` and the billing mails only; S04a proves every other key by comparing with and without the new argument; S10 may write an entry anew where main, TAB2 or TAB3 changed that text |
| A2 MUST | Taking marks out before detection lets `{{workspace}}.com` through | Applied: holds (tried: linkify finds `acme.com` once the mark is filled). Rule and cases in S01a (each mark read as a word and as a number, a mark joined to `.@/:`), an offence of that kind in S07 |
| A3 MUST | Detectors miss phone numbers, dots of other scripts, IP addresses; `ALL`, `TRY`, `TOP` are currency codes | Applied: holds for the phone numbers, `[.]` and IP addresses as they are; the other dots are found after folding. Folding, the 7-digit run, `net.isIP`, codes in capitals only, currency words: settled and frozen in S01a; packages named in S03a |
| A4 MUST | `repeated: true` for every platform mail loses mails (`alert:…:<index>`, `lifecycle-notice:<op>`) | Applied: holds (alerts.ts ~623, notice.ts ~151). Opt-in `sameKeyMeansSent`, set by billing-notice.ts alone, with tests of both callers; what Resend does with a key whose first request it refused goes under `Not verified:` (S04a) |
| A5 MUST | `text_words_never` silently misses phrases, hyphens, `iPhone` | Applied, with one addition: the fact holds the saved entries that occur (read through the kind's reader) **and** the text's own runs of 1 to 5 words. The critic's way alone would miss a list that is being saved: `saveLimits` judges what is in use while the reader still answers the old list (policy.ts, `broken`). 14 frozen lists in S01a |
| A6 MUST | A retry after changed wording is never proven end to end | Applied: the fake refuses a key with another payload as Resend does (S04a); story 6 (S01b) and at least 10 kills with a changed wording in KTB13 (S07), both counted |
| A7 SHOULD | A deployment that edits built-in words changes a running test unnoticed | Applied: `builtIn`, a check sum in the content (common page, S03a, S05b); start and apply answer `changed_since`, the watcher ends the test; HOWTO line in S08b |
| A8 SHOULD | A deleted tenant stays in `platform.experiment_units` | Applied in another form: S05b replaces the id in the rows of tests of texts and keeps the rows. Deleting them, as proposed, does not hold: the companies that get deleted are those that did not pay, so each side would keep only its payers and the better wording would look worse. The proposal's worry (an open unit is measured as 0) is the right value for them. The `RESTORE_OUTSIDE` line is looked at there |
| A9 SHOULD | `experiments.texts.goals` ships without a review | Applied: the procedure and its entries moved to S05b (reviewed); S09b has a review too; at least 10 payers, caps rounded, no figure equals one company's |
| A10 SHOULD | "The words in use" is wrong for `watching` | Applied: holds (guard.ts, `wantedVersion`). Stories 8 and 9 tell `running` and `watching` apart |
| A11 SHOULD | Where the staff package registers is not said | Applied: `registerTexts()` in experiments/texts.ts, called by index.ts (S05b) |

## B: step design

| # | Finding | Result |
| --- | --- | --- |
| B1 MUST | The stop before S10 does not work with ab.mjs | Applied: S11 (`integrate`) stands before S10, after which ab.mjs issues nothing; TAB6-session.md says pause, probe, replan, resume; the condition stands in S10's title; its not-ready case changes nothing and writes no report |
| B2 MUST | Nobody runs the whole suite before the step that may not repair | Applied: every product step and both integrate steps run one full `pnpm verify` and report it; `tab6-checks.mjs verified` compares record, line and code; S08a has `skip_verify` and the same check |
| B3 MUST | Golden texts frozen for the whole platform | Applied, see A1 |
| B4 MUST | S05b and S09b break logged.test.ts, which nobody runs | Applied: holds. S05b owns the added names; S05a, S05b, S10, S12 run the folder `tenant-access`. S09b touches no server file any more |
| B5 MUST | The common page tells builders to change it | Applied: such a wish goes into the report; the session changes the page |
| B6 MUST | tab6-needs.mjs says no when TAB2 or TAB3 has closed | Applied: it also reads autobuild/archive/<track>/ (tried on TAB1's closed branch) and looks at every branch of a track; S10's exception for reports names the archive |
| B7 MUST | Nobody compares the later briefs with the code that arrives | Applied: a section of S10 and the report line `Plan changes needed:`, checked by the gate |
| B8 MUST | The Fable rule cannot be followed; ladder reaches Fable by itself | Applied as settled: `models` has no fable, reviews are opus high, the session adds read-only readings on Fable (TAB6-session.md, point 4) |
| B9 SHOULD | S10 has no path for a second attempt | Applied: section "A second attempt" |
| B10 SHOULD | S08a's brief and gate disagree on a missed KPI | Applied: KTB13, KB3, K1, K2 missed blocks; K4 is recorded |
| B11 SHOULD | S06 and S09b have no reader | Applied: S09b has an opus high review that also reads S06 |
| B12 SHOULD | Needless dependencies | Applied: S02 depends on nothing, S07 on S04b, S09b on S05b, S08a on S07, S06, S09b and S12. S12 depends on S07, because its gate runs KTB13 |
| B13 SHOULD | S05a is read too late | Applied: read in S11, before the wait |

## C: models, effort and cost

| # | Finding | Result |
| --- | --- | --- |
| C1 MUST | S08a's gate cannot pass in 1,000 s | Applied, see B2. No limit raised |
| C2 MUST | `Verify: exit 0` is left out of the building steps | Applied, see B2; S01a, S01b and S07 change tests and tools and are covered by the next step's run |
| C3 MUST | Guards of part 43 reviewed on opus | Applied as settled: the reading on Fable after S05a (limits, check, way back) and after S05b; not as the step's review |
| C4 MUST | S05b's reviewer does not get S05a's code | Overtaken: S11's review reads S05a, with all its files named and the question of `experiments.read` |
| C5 MUST | S09b without a review | Applied: opus high |
| C6 SHOULD | S06: the reason is wrong | Applied: the `why` names S09b's review |
| C7 MUST | The reviewer of S10 is pointed at the whole merge | Applied: `git show --remerge-diff` and the files under `Conflicts:` only, for the opus review and the reading on Fable |
| C8 MUST | KTB13 as described misses its deadline | Applied: four private databases side by side, three wordings a test, children that call `forgetOpenTests()`, kills at a barrier with a spare child; fault runs of 48 cases each, 300 s |
| C9 SHOULD | As B10 | Applied |
| C10 SHOULD | Same tests twice in one gate | Applied: S10 leaves the isolation folder to K1, S08a leaves text-cases and text-stories to the full verify |
| C11 SHOULD | typecheck, lint and check in turn | Applied: `tab6-checks.mjs phases`. Tried twice on this tree: 124 s without a cache, 81 s with one, all exit 0 |
| C12 SHOULD | S09a's reading list | Applied |
| C13 SHOULD | Browser time promised, not measured | Applied: `tab6-checks.mjs browser 15` and `25`; the report says what could give the time back |
| C14 SHOULD | Three gaps of the screens decision | Applied: (a) one menu entry, announced on the board (TAB6-session.md, point 6); (b) `accept:run --only test:a11y --strict` in S08a; (c) SPEC.md corrected in three places |

Not applied: nothing.

## After round 1: `Proposer` changes in TAB4 (25 December 2026)

Checked on origin/claude/final-build-tab4 (b5c3c5529: TAB4S03a, S04b; TAB6-common.md, difference 9). TAB6S06 holds both forms and builds the one in the tree; TAB6 does not change kinds.ts. Two things follow from TAB4's rules and were changed with it: `builtIn` is optional, because a version keeps the content a model wrote to the letter (only version `a` needs it); and `textFacts` takes the stand-in `ref` `proposal:<id>` for the act `use`, which would else refuse every proposal for a text (S03a, S05a). The group **stays** in the content: it stands there for the kind's own `facts`, which still gets no subject; `Proposer.facts` had one before too.

## TAB2 at 15774e4fd (25 December 2026)

baseline.ts, goals/revenue.ts and row.ts were compared with 314955bcb. No signature that TAB6 uses changed (revenue.ts and row.ts: comments). Two consequences: the baseline of S05b, read from `billing_notices`, had the fault TAB2 has just repaired in its own (deleted companies that paid nothing are missing), so it now counts `platform.deleted_signups`; and the limit for companies as units is written down (TAB6-common.md, difference 8). S10 names the head, and what to do when the branch has gone on (it stood at 085b19193, with `main` 3ba862cac merged, when this was written).

## Warnings of `ab.mjs validate`

| Warning | Answer |
| --- | --- |
| `protect` names packages/server/test/experiments/text-cases, whole or by file (S03a, S04a, S02, S05a, S09a, S11, S10, S05b, S01b, S04b, S06, S09b, S07, S12) | Right: TAB6S01a, the first step, makes it, and nobody after it may change it, but for one file in S10 |
| `protect` names 4350_text_versions.sql (from S05a on) | Right: TAB6S02 makes it; a migration is not edited after that |
| `protect` names five files of text-stories (S04b, S06, S09b, S07, S12) | Right: TAB6S01b makes them; S04b adds a sixth file beside them |
| The last step should be kind "accept" | Meant so: TAB6S08a is the acceptance, and the documents (TAB6S08b) copy its readings. S08b may touch no code |

## While S03a was built: eight findings (25 December 2026, commit 1fa2def25)

| # | Finding | Result |
| --- | --- | --- |
| 1 | S03a names `heldTo` and not how `checkFacts` is told which version it judges | Applied: limits.ts, `checkFacts` and `holds`; last argument `'skip'` for the version in use, `{ waived: [] }` for others |
| 2 | S03a: nobody exports the languages of the email catalogs | Applied: `EMAIL_LANGUAGES` in emails/text.ts, used by `builtInSum` and `speaks` |
| 3 | S03a: the rules package may not be imported on `main`, and TAB3 drops the exported types | Applied: types taken from `TestKind`; only the test calls `checkFacts`, by a relative path |
| 4 | S03a: the texts of `WORD_CASES` are no valid versions, so a fault is answered before the word | Applied: `checkFacts` with `faults: []` and the true `words` |
| 5 | S04a: two cases of provider-fake.test.ts repeat a key with another subject | Applied: S04a may change these two, and only these |
| 6 | S04a: what the fake's marker holds, and tenant mail with a new tag at each try | Applied: compared are the members it holds; tenant-mail.ts stays, written under `Settled details:` |
| 7 | S05a: the origin stored without a test, or for a test of a kind | Applied: `ai` for a test of the AI, else `staff`, with cases |
| 8 | S09a: an empty field fell back to the built-in words when a stored wording was in use | Applied: `texts` starts from the words in use |

## Round 2: the briefs that wait, read against TAB2, TAB3 and TAB4 (25 December 2026)

Compared with 085b19193, 7c2bc94f3 and 8e91e2f53, by reading. The evidence of all seven holds.

| # | Finding | Result |
| --- | --- | --- |
| 1 MUST | The watcher does not end a test when a deployment changes a built-in word; A7 above was wrong there | Applied: common page (`builtIn`), S05b with three cases, HOWTO rule in S08b. The engine is not changed |
| 2 MUST | Test files side by side share two subjects and the words in use | Applied, with less in the last lane than proposed: rolled back is the rule (S02, S05a, S11, text-kind); only five files that must commit are in `ALONE_FILES`, one of them new (texts-race, S05a). jobs-texts.test.ts (new, S04b) stays out: it stores no wording and no list, and K1 runs it beside others in any case. plan.json names the new files |
| 3 MUST | "The built-in words" is wrong when a stored wording is in use and the tests cannot be read | Applied: story 7, common page, S04b. Also: the read before `armFor` gets 400 ms and its failure still asks `armFor`; story 7 waits 2,000 ms as `wordsFor` does, not 1,500 |
| 4 MUST | KTB13's judge contradicts its own cases | Applied: judged per reader with the run's record; `forgetOpenTests()` after every change, in S01b's stories too; the fault `mixed` only where the wording did not change |
| 5 SHOULD | Three sentences for six verdicts and three states | Applied. Also: `units` of the report counts companies whose result is known, not those that got the wording, so the page says that |
| 6 SHOULD | A key left out goes back to the built-in text, and the words in use pass as a proposal | Applied, one rule in `prepare`: refused when the effective words are those in use. `shape` allows `{}`, so the built-in words can be proposed while a stored wording is in use |
| 7 SHOULD | Story 10 passes with the feature broken | Applied: a control where `sv` takes part, and a wrong home |

From TAB4, the same day:

- **Past figures** (`Proposer.past`, orders 564, 569 and 571 of the board; planned as TAB4S03d, not yet in TAB4's pushed plan): S05b makes `textPast` when the member is in the tree, S06 hangs it in; else the baseline stays where it is and the report says so.
- **Facts and the thing behind a `ref`** (a message of TAB4; of its pushed plan only the rule for `proposal:<id>` could be checked, TAB4S04b): nothing changes. The `ref` of a text is the check sum of its content, so a content that differs is the fault `text_ref`, refused for `use` and `send` with a clearer code than `fact_missing`. Texts have no `amounts`. A group always has words in use (`textInUse` is null for an unknown group only). `current` and the proposer's `facts` make one small read, far under 5 seconds. No step gives a test a `key`.
