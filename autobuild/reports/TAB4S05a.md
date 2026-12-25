STATUS: DONE

Verify: exit 0 in 3776 s

`bash autobuild/steps/tab4-verify.sh start TAB4S05a`, then `wait`: `Test Files 2645 passed | 34 skipped (2679)`, `Tests 114620 passed | 63 skipped (114683)`, `VERIFY-END exit 0 in 3776 s`. No code changed after that run.

## Done when

- **choose.test.ts, the two rules: holds.** Each code of `mayAsk` and `mayEnter`; each rest one minute before its border, at it and one minute after; a `too_few`, a `written` and a `waits` proposal may be entered itself although `mayAsk` says no; `amount_used` and `not_asked` block nothing; `unavailable` blocks 24 hours and not 7 days; a `due` row alone is `unanswered`, and null with its id as `claimed`.
- **choose.test.ts, the choice: holds.** On the real platform home: six kinds and twenty subjects (five a day in turn, nothing on a second call, the sixth kind on day 2); a kind that throws, a silent one and a subject with nothing in use are passed by; five subjects whose `facts` throw and a sixth that works, with `most` 5 and 1; two kinds of ten with `most` 1 a week apart; an empty name, 201 characters and a double listing; two calls at one moment.
- **`pnpm test packages/server-admin/test/experiments`: holds.** `node autobuild/steps/tab4-checks.mjs tests --count '12:packages/server-admin/test/experiments/propose/choose.test.ts' packages/server-admin/test/experiments`: `395 tests passed, with every story, attack and count asked for`.
- **docs/DECISIONS.md: holds.** Two lines; `tab4-checks.mjs names docs/DECISIONS.md '30 days of rest after a proposal that was too few'` exit 0.
- **The three phases and one full `pnpm verify`: hold.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each; the full run above.
- The gate's `verified` and `report` read this file, so they were not run to the end: `verified` before it existed asked only for the `Verify:` line.

Rule 14: no search. The step is rules and a choice of this product only. Reused: `claimSlot`, `dayOf`, `answerOf`, `reportFailure`, `unstorableText` and the platform home of proposals.

Settled details:
- "A question" is a proposal with `askedAt` whose codes hold neither `amount_used` nor `not_asked`, whatever its state. An `unavailable` one rests its subject 24 hours; it still counts as the last question for the order of the turns.
- The 30 days after `too_few` hold for the state `too_few` and for any row whose codes hold `too_few`, so that a too-few proposal closed later still rests.
- A kind's last question is the newest among the subjects it lists now. Within a kind: never asked first, then the oldest, among equals the kind's own order. The turns are one list, round by round; a subject passed by leaves its place to the next entry of that list.
- Kinds of the other home and of family `automation` count as having no `propose`, also for "nothing and no query" in `chooseToday`.
- A subject's length is counted in characters as `char_length` counts them. Failures are reported as `experiments tick: choose failed for the kind <key> (<code>)`, with the codes `bad_subject`, `bad_answer`, `no_answer` or the error's own; no subject and no message of an error is in them.
- An error of the database while the facts are read is not caught: it ends the choice.

For later steps:
- `@erp/server-admin/src/experiments/index.ts` exports `chooseToday(home, now, { cursorPrefix? }): Promise<number>`, `chooseSubjects(home, kinds, now, most): Promise<ProposalSubject[]>`, `factsOf(home, kind, subject)`, `mayAsk(facts, now, claimed?)`, `mayEnter(facts, proposalId, now)`, and the types `SubjectFacts` and `NotNow`.
- TAB4S04a, TAB4S04b: when a `too_few` proposal is moved on (`declined`, `refused`, `waits`), keep the code `too_few` in its codes, or its 30 days of rest end with the change.
- TAB4S05b: `chooseSubjects` adds no row; the caller does `addDue`. A `due` row has no `askedAt`, so it does not count as a kind's turn until it is asked.
- TAB4S05d: call `chooseToday` once a pass; it does at most one choice per UTC day. A kind that does not answer costs 5 s per call, and so does each silent `current` or `facts` of a subject.
- `@erp/server/experiments` now exports `unstorableText`.

Findings: none

Deviations:
- `dayOf` is in `packages/server-admin/src/fleet/tick.ts`, not in `cursors.ts` as the brief says; it is imported from there.
- Outside "Owns": `packages/server/src/experiments/index.ts` exports `unstorableText` (server-admin needs it and the package did not give it), and the exact list in `packages/server/test/experiments/kinds.test.ts` grew by that one name.
- `ProposalHome` lacked no member; home.ts and store.ts are unchanged.

Skipped: none.
