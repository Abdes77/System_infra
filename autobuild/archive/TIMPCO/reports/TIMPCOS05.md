STATUS: DONE

# TIMPCOS05: independent review of the permissions change

Attempt 1 failed at one text check: my `- TIMPCOS05` lines stood at the end of `docs/DECISIONS.md` and not in the section "Final build, track TIMPCO"; attempt 2 moved them there unchanged, touched nothing else, and ran every check of the plan again.

I took no part in TIMPCOS01 to TIMPCOS04 and did not open their reports, briefs or commit bodies. The `TIMPCO`
lines of `docs/DECISIONS.md` were read after the findings were written down. I saw the subject lines of the last
commits (`git log --oneline`) at the start; they say nothing of the content.

**Result: the code of `setRecordOwner` is right and is unchanged (`git diff` of `owner.ts`, `write.ts` and `index.ts` is
empty for this step). Four findings: two in the clauses, two in the tests. All are repaired.**

New tests: `packages/records/test/owner/review.test.ts` (R below), `packages/records/test/owner/callers-review.test.ts`
(C), `packages/server/test/isolation/record-owner-review.test.ts` (I). Line numbers are of
`packages/records/src/store/owner.ts` unless another file is named.

## The eight questions

Question 1: Nobody gains a right on a record they did not make and own by calling the function, but a hand-over does move rights of others than the new owner, and the clause did not say so (finding F1, repaired).
- The guard is line 91: the user is a string, and is `created_by` and `owner_id` of the locked row.
- Every right that asks for the owner follows the new one for everybody. A lead whose role covers `user.colleagues`
  gets the record; the giver gets what their role gives on records of others (`ne` on `ownerId`); rights of the maker
  stay. By a `via` rule the same goes for records of third persons that point at it. Proof: I, the first three tests.
- This does not defeat the guard: the lead who gained the record cannot hand it on, nor can the giver take it back
  (I, same tests). No code repair: P13 wants the owner's rights to move, and the store knows no other person's role.
- Actors: every right, own records only, link rules (`rights.test.ts`, 1,200 cases per storage); read-only preview (case 42);
  support session (compared as its member, `record-owner.test.ts`; its repeat is another session's, R); staff without a user,
  system, run as a role, null maker and owner (refused, mutant G5); run as a person (that person's rights); portal
  user's id (an id like any other, I "a portal user's id is an id like any other: their own records, nobody else's").
- Locked row: `lockRow` (`write.ts`) selects `for update of r` and the guard reads that very result. R "asks the maker and
  owner of the row once it is locked, not of the row it began with" lets another transaction change the owner while the
  hand-over waits, without a new version: refused as forbidden.

Question 2: Yes. Stored row: `step.authorize` (line 86) runs `holdsOn` with the compiled rule, link branches included; new row: line 151, the same condition, after the write and the link rows, in the same transaction.
- R "follows the new owner through a link rule that leads back to the record itself": a record that is its own parent is
  changeable before and not after, so it is refused; under a parent that stays readable the same role succeeds.
- Mutants G6, G7, X12 and X13 (link rules dropped on the new row, both ways) are killed.

Question 3: No leak found. R "refuses in the words of update for the same record, side by side" sends 15 wrong calls to `update` and to `setRecordOwner` and compares name, message and members of the errors: equal each time.
- Order: not found, forbidden, invalid, conflict, rules, new row (lines 86, 91, 94 to 101, 104, 119 and 120, 151).
- "Not there", deleted, malformed id, unreadable record and unreadable type give one and the same error.
- `ConflictError.current` (line 104) and the answer (line 138) go through `step.row`, which drops hidden fields under
  `effectivePolicy` (line 72), so computed values of hidden fields too. Mutants X5, X9 and X10 are killed.
- Rule messages: only `path`, `code`, `ruleId`, with an empty path for a hidden field (`checkRules`), as for `update`. The stored audit
  and history rows do hold a hidden computed value that changed, as for `update` (permissions.md §4.1); `history()` drops it.

Question 4: Only the first caller is answered. The claim compares user, staff id, action and object (`command-log.ts`), and the answer is `readAgain` (line 172), a `get` under the caller's rules now.
- Another person, and a support session of the giver, get `key_reused` (R "answers a repeat to the session that sent it
  only: a support session of the giver is another").
- A record lost or deleted since is `NotFoundError`; a field hidden since is absent (`write.test.ts`; mutant X7 is killed).
- With another `ownerId` it is no error: the answer names the first new owner. The clause says so and tells the caller to compare.

Question 5: Yes to all.
- Totals: line 175 (mutant X6). `save` values and rules: lines 106 to 121 on the row with the new owner (mutant X8). List,
  search, job values of linked records, history, audit and event: `write.test.ts`, run and in part read.
- A later `update` with an older version merges, because the history row is always written (lines 145 to 148).
- The stored history entry has the action `update`; `history()` leaves it out when no visible value changed (records.md §6.13).

Question 6: Nothing calls it today: only `packages/records/src/index.ts` exports it, no store has it, no procedure takes an owner. `callers.test.ts` could be got round in two ways (finding F3, repaired).
- I also searched for a store or the package indexed by a computed name and for loads by a computed path: none in shipped code
  that reaches the record store. SQL that sets `owner_id` is covered by the scan in `callers.test.ts`: only `owner.ts`.

Question 7: Yes. The model in `rights.test.ts` evaluates its own small conditions and shares no code with the store; the K2 oracle uses reaches (`none`, `own`, `all`) and neither policies nor `evaluate`.
- Numbers per storage setting: 250 success, 200 only the maker wrong, 200 only the owner wrong, 125 stored row, 125 new row, 175
  several, 125 unreadable, and at least 100 decided by a link rule. K2: 648 cases per storage setting. The oracle has no link
  rules; `rights.test.ts` does.
- Every mutant is killed. One weakness: the guard on the locked row was proven only beside a changed version (finding F4).

Question 8: records.md §6.8 and §6.12: yes. records.md §6.17 said too little (F1) and permissions.md §4.3 too much (F2); both now say what the code does. Each record line names its clause and a reason; the two hashes are corrected in place.

## Findings

Findings: four, all repaired; none in the code.
- F1, medium, records.md §6.17: it named only the new owner as the one who gains. Lead and giver (`ne`) were missing, as were the
  rights of the maker that stay and the support session. Repair: one bullet new, one reworded, one sentence. Tests: I, tests 1
  to 3; the support session: `record-owner.test.ts` and R.
- F2, low, permissions.md §4.3: "a person whose `update` rule names their own records cannot give one away" is untrue when the
  rule has another branch that holds on the new row. Repair: the sentence says so. Test: I "a person limited to own records
  gives one away only through another branch of their rule".
- F3, low, `callers.test.ts`: it finds the function by name, so a file holding the whole of `@erp/records` could call it under a
  name put together at run time; and it does not read `*.test.*` files or `test` folders inside shipped folders of an app.
  Repair: `callers-review.test.ts` (17 tests). No line of `callers.test.ts` changed.
- F4, low, tests: a guard on a row read before the lock was caught only because the version had changed too (`conflict`
  instead of `forbidden`). Repair: R, first test, where the version stays.

## Mutants

Run in attempt 1 with a script that writes one mutant into `owner.ts`, runs the track's tests and restores the file. The first
run, before my tests existed, had no survivor (1,523 tests each). `owner.ts` has not changed since.

Mutant G1: killed by refuses when only the creator is wrong: an own record somebody else made (from case 1)
Mutant G2: killed by refuses when only the owner is wrong: a record the actor made and no longer owns (from case 1)
Mutant G3: killed by case 72: a person whose role deletes only own records gains that right on no record they did not own
Mutant G4: killed by refuses when only the creator is wrong: an own record somebody else made (from case 1)
Mutant G5: killed by refuses a system and a staff actor on a record nobody made and nobody owns: no user is not a user
Mutant G6: killed by refuses when only the row with the new owner fails the update rule (from case 1)
Mutant G7: killed by refuses when only the stored row fails the update rule (from case 1)
Mutant X1: killed by a support session has the rights of the member it is signed in as, no more
Mutant X2: killed by refuses when only the owner is wrong: a record the actor made and no longer owns (from case 1)
Mutant X3: killed by asks the maker and owner of the row once it is locked, not of the row it began with
Mutant X4: killed by refuses a person under the system policy what is not theirs in both ways: no policy opens the owner rule
Mutant X5: killed by shows in a conflict no hidden field and no computed field that reads one
Mutant X6: killed by forgets the tenant's kept totals once it is written, not when it is refused
Mutant X7: killed by does not find the record on a repeat once the giver may no longer read it
Mutant X8: killed by refuses a new owner a rule of the type does not allow and keeps nothing
Mutant X9: killed by shows in a conflict no hidden field and no computed field that reads one
Mutant X10: killed by hands the record over when its maker and owner may change it before and after (from case 1)
Mutant X11: killed by refuses every version but the stored one with a conflict that names no fields
Mutant X12: killed by follows the new owner through a link rule that leads back to the record itself
Mutant X13: killed by follows the new owner through a link rule that leads back to the record itself

What they are: X1 no guard for an actor with a staff id; X2 the maker may take the record back; X3 the guard reads the row before
the lock; X4 no guard under a policy with `all`; X5 without `effectivePolicy`; X6 totals not forgotten; X7 a repeat read under
an open policy; X8 `save` values and rules with the old owner; X9 and X10 hidden fields in the conflict and in the answer; X11
an older version accepted; X12 new row not tested when the rule has `via`; X13 new row tested without the `via` branches.

## Done when

All commands below ran again in attempt 2, after the move in `docs/DECISIONS.md`; only the full verify is of attempt 1.
All 23 checks of TIMPCOS05 in `autobuild/plan.json` exit 0. Those that read this report read a draft with the same text.

- Report lines: `Question 1:` to `Question 8:`, `Findings:`, `Mutant G1:` to `Mutant G7:`, `Mutant X1:` to `Mutant X3:` are above.
- Findings repaired with tests; no test of TIMPCOS02 changed (the plan's check of these files; the step only added three test files).
- `pnpm test packages/records/test/owner packages/permissions/test/matrix
  packages/server/test/isolation/record-owner.test.ts`: 17 files, 6,771 tests passed. The new isolation file ran in the
  plan's first check with the other tests of the track, and in K1.
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate`: exit 0. `pnpm test:legacy`: exit 0, 6,456 passed, 4 skipped.
- `node tools/checks/frozen.mjs`: exit 0. `CALLERS` is `[]` and `callers.test.ts` lost no line. Against `main` only
  `index.ts`, `store/owner.ts` and `store/write.ts` of `packages/records/src` differ.
- `autobuild/FABLE_OWED.md` has the line with TIMPCOS05.
- `--only typecheck`, `--only lint`, `--only check`: exit 0. In attempt 1 the first `check` failed at `no-eval` on a comment in
  my new `callers-review.test.ts` that read like a dynamic import; I reworded the comment, before the full verify.

Verify: exit 0
1,576 s; 1,451 test files passed and 26 skipped; 53,572 tests passed, 48 skipped, 0 failed. Run in attempt 1; its copy
`.tmp/timpco-verify-TIMPCOS05.json` is newer than every file the plan's check compares it with, and that check passes.

Frozen files changed: `docs/contracts/records.md` (§6.17) and `docs/contracts/permissions.md` (§4.3).

Deviations: none from the brief. The two CONTRACT lines keep their place in `docs/DECISIONS.md` with a new hash, as the brief
asks; the one for `docs/contracts/records.md` stands in the section of T14E, where it is the last record of that file.
`autobuild/kpi.json` was rewritten by the K1 and K2 runs.

Skipped: none by me. The skipped tests in the counts above are skipped by the suites themselves; I did not go through them.

Existing code (rule 14): not searched; nothing generic was built.

For the chain session: nothing new. The open point already in `docs/DECISIONS.md` stands: a workflow on `updated` starts on a
hand-over, and TIMPCP must settle that before it calls the function.
