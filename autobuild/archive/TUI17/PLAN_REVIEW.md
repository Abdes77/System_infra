# TUI17: review of the plan

Round 1, 23 December 2026: three read-only critics. Their findings came to the planner in one message (22 points, and one later change to the browser budget). Each was applied to
`autobuild/plan.json` and `autobuild/steps/`; the spec had been corrected before. Where the code asked for something else than the finding said, the line says so.

| # | Finding | What was done |
| --- | --- | --- |
| 0a | An old text of rule 16 ("no new UI") may still be built into the agents | Every brief starts with the sentence that rule 16 as it stands in `RULES.md` holds |
| 0b | Builders and reviewers would run the full verify, 1,000 s and more each time | Steps without a full run say so in their head and name the next one (S02b, S16, S19); in S01, S02b, S16 and S19 the reviewer repeats it only after changing code outside tests and texts |
| 1 | S02, S03, S15 and S17 were too large | S02a and S02b, S03a and S03b, S15a and S15b, S17a and S17b. S04 depends on S03a and uses its helpers in `packages/runtime/src/data/live/`; 25 steps |
| 2 | Models did not fit the work | S07 and S12 opus high; S04, S09, S13, S15a sonnet high; S20 sonnet medium without a review and with all code protected; S18 without a review and without a full verify, S19 covers its repairs; S01 reviewed on fable high. S02a is set to sonnet high (the finding named no model) |
| 3 | The gate's own verify would run into the 1,000 s limit; readings could be old | S20 has `skip_verify`; the full verify is a check with 2,400 s, then `.tmp/verify/vitest.json` must show 0 failed; first check: not a shallow clone; readings must be younger than the last code commit; a review report or a line "Not reviewed: <id>" |
| 4 | `report.mjs --extras` is red on `main` for a row that is not ours; exceptions to rule 11 were not named | The check is gone from S21, which writes it as a finding; S17b, S20 and S21 name their exceptions |
| 5 | "cp, generate, cmp" proves nothing; new tests could be missing without a red check | Those checks are gone; `packages/i18n` is in the test line of every step that may add a text; every new test file a brief names has a `test -s` |
| 6 | The size and browser budgets were not measured | S02b, S18 and S19 read `shellKb` of the bundle report and fail above 325.26 (321.26 before the track). KE2E: the gate adds up the durations of Playwright's JSON report and fails above 3 tests or 40 s (later change: 3 and 40 instead of 4 and 80). One way through above 40 s: a line "KE2E over: <s> s, because <reason>" in the report, since the same message says that the step then reports the seconds and why; S20 records it as missed |
| 7 | Which answers are a refusal was left open | The list of fact 13 is in S03a (`live/attempts.ts`), used by S03b and S04; everything else is "not known"; both stand-ins have the lever "500 after the effect" |
| 8 | Merging pages could lose or keep the wrong rows | Rules and tests are in S03a; the pages live in the query cache |
| 9 | Marking read could call too often or never | `unread: boolean \| null` in S03a, the rule and its cases in S08 |
| 10 | Every query polls by the client's default | S03a and S04 switch it off on all but two queries; `useLead` replaces `useRecord` in S09; S18 counts the calls of the whole mounted page |
| 11 | Nothing bound the event `conversation` to a page variable | S16: variable, action and a test with a block in the slot; covers QU17.16 |
| 12 | The drawer page "Meeting" with `detail` would offer "Edit" | Setting `bookingId` (S02b), the one-booking form (S14), `useBooking` (S04), the page (S16); `detail`, `form` and `calendar` are protected in S16 |
| 13 | "Now plus 31 days" loses the morning of day 32 | Each following span starts at local midnight in the business's zone, with `@erp/formula/dates`; tests in S04. The import rule refuses that entry to browser code today: S02b adds the word `dates` to its list of entries without the parser, with the proof by the bundle report |
| 14 | Sales would press buttons that are always refused | `useChangeRight` in `packages/blocks/src/inbox/rights.tsx` (S05), used by S09, S12, S14 |
| 15 | `maySend` mixed up "no right" and "channel gone" | S08: the type-level right decides box, read marks and, without loaded options, retry; "Answer on" stays when a conversation can no longer be answered |
| 16 | Return types were open | Fixed in S03a. `release` has no `pausedUntil` in the contract: null, and the options are read again |
| 17 | The store hung on a function nobody calls | A `WeakMap` on the `QueryClient`, emptied by the cache listener too; the `beforeunload` listener goes with the provider; tests in S03a and S03b |
| 18 | `keyed-type` not exported, key `lead` missing, filters over hidden fields | S02a and S06 |
| 19 | No texts for the general API codes | S05, both namespaces |
| 20 | Object ids could meet those of TUI09 | The ranges of spec section 11 in S16, checked by its gate against the merge base with `main` |
| 21 | The seed's records of 2030 would stand above every real lead | S17a leaves the four types out for acme and tests it; a lead with 60 messages; S17b assumes no first row |
| 22 | Reading lists named whole large files | Line ranges, a command that prints one namespace, and one that prints only "Deviations" and "Open" of the reports |
| 23 | Found while applying: steps that can run side by side protected each other's files, and the gate puts protected files back | S01, S17a and S16 protect only what no neighbour builds |
