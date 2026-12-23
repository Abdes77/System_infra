# Review of TADMS02a: Attack cases first

Seven problems in the cases mended, eight missing attacks added: 137 cases (125 of the step, 4 of the plan, 8 of this review).
`cases.ts` and `cases.test.ts` are unchanged.

Changed after the full run: packages/server/test/advertising/managed/attacks/foreign-ids.json packages/server/test/advertising/managed/attacks/greedy-tenant.json packages/server/test/advertising/managed/attacks/hand-accounts.json packages/server/test/advertising/managed/attacks/lying-platform.json packages/server/test/advertising/managed/attacks/pages.json packages/server/test/advertising/managed/attacks/people.json packages/server/test/advertising/managed/attacks/swapped-ids.json docs/DECISIONS.md

Why each: `swapped-ids.json` was changed by the plan's commit 0f3121df5 and not by this review: M4-17 and M4-18 are new, and M4-14 says
"not one of the twelve" instead of "eleven", because `listLinkedIdentities` became the twelfth name of `askManager` (TADMS09, contract
6.22). `pages.json` was changed by the same commit (M3-25, M3-26) and by this review. The other five case files and the line in
`docs/DECISIONS.md` were changed by this review only.

## Problems in the cases, mended

1. **Medium. Expectations that cannot hold (M2-1, M2-2, M2-5, M3-1).** "No task or log line of the run holds the id of T2", while M2-2 and
   M2-5 also run T2's own job and M3-1 demands T2's own task `page_check`. A builder would have had to loosen them. Now: nothing
   written, answered or logged **for T1** names T2 (M2-5: for either, the other). M2-1 has the same wording for consistency.
2. **Medium. M8-10 could fail right code.** It wrote off 5000 at the account whose deposit two of the staff were settling at the same
   moment; settling can change `lossRoom` (Q41.1243), so a second 5000 could be rightly allowed. The write-offs are now at an account
   without an open deposit, and the third call asks for 1 with the room used up.
3. **Medium. M6-6 could not reach its answer.** Meta needs a Page and allows 5 places in 7 days: without either fact round 2 rests at
   `identity`, which stands before `slot` in Q41.1220, and T2 may get no place. Both facts are in `given`.
4. **Medium. M3-6 against Q41.1234.** It wanted T1's proof "unchanged", but another tenant that names the Page is a change and sets
   `identity_changed_at`. Now it says which columns stay.
5. **Medium. M3-22 was older than the plan** (contract 6.22): it read T1's list with `listIdentities`. Now `listLinkedIdentities`, and no
   list is asked for while nobody named an id. M3-23 says the same for an identity whose route another tenant holds.
6. **Low. Steps that call what a later step builds:** M2-13 (`accounts.hold`), M3-6 and M3-23 (`identities.enter`). They now say what the
   test can do at that step (set the column, call `takeIdentity`).
7. **Low. Facts left open:** M3-16 had no `identity_signed_at`; M5-14 did not say that the other accounts of page 2 have a slot; M3-26 (of
   the plan) left out the number of accounts in the list, which contract 6.22 also forbids to show.

## Attacks that were missing, added

I wrote down twelve attacks of my own before I opened the cases (I had read the builder's report by then, not the cases). Four of them had
no case: M1-16, M1-17, M3-28, M6-18. The other four came up while I compared the cases with the spec and the briefs.

| Case | Step | Attack |
| --- | --- | --- |
| M1-16 | TADMS27 | money back from, or a loss at, T1's own Google account or connected TikTok account |
| M1-17 | TADMS04 | a second id for T1's place frees the first one for T2 |
| M2-15 | TADMS15b | two hits for T1's marker; the one with a route and the lowest id is T2's |
| M3-27 | TADMS16b | T2 names T1's Page: T1's chain of proofs must go on |
| M3-28 | TADMS26 | staff answer `allow` for a Page that was replaced meanwhile |
| M5-16 | TADMS16b | the sign-in's list of Pages never ends |
| M6-17 | TADMS26 | the trade is changed while staff look at the old one |
| M6-18 | TADMS09 | T1's rate limit must not stop T2's pause |

M3-28 and M6-17 settle something the spec does not say word for word: an answer counts only for the Page or trade its task was opened
for. It is a line in `docs/DECISIONS.md`.

## The four cases of the plan

- M4-17 (TADMS09) and M4-18 (TADMS07b), in `swapped-ids.json`, and M3-25 (TADMS16a) agree with contract 6.22 and the briefs of those
  steps; I changed nothing in them. I read `transport/reach.ts` at TADH's `783d0a829`: it has no rule that closes the ways M4-18 closes.
- M4-17 swaps the id in the input and in the built request, not in the answer, though TADMS09's brief asks for the answer too: see below.
- M3-26 (TADMS26): point 7 above.

## What else was checked

- The cases were read against their requirements and the brief of their `step`; `attacks --complete` confirms that each step's gate runs
  `attacks --step`. The instants of the Page cases (48 hours, 60 minutes, 2 minutes, 30 and 14 days) and of M6-3 were worked out again.
- The eight points of Q41.1284 and the additions the brief lists have their cases. The eight cases of "Who connects it" agree with
  the text of Q41.1234.
- `cases.test.ts` asserts what the brief asks. Nothing is weakened. No secret, copied file, new package or frozen contract file.

## For later steps

- TADMS04: new case M1-17; an id once used stays blocked for every other tenant, also when `ads_slot_used` comes with a second id.
- TADMS09: new case M6-18; `noteRate` gets the manager's id, and a pause of another tenant still goes out. The swapped answer of `listLinkedIdentities` is in the brief ("Done when") but not in M4-17: test it there.
- TADMS11b: when the trade changes, the open `trade_check` must end and a new one be put; `ads_task_put` on an open task only replaces `params` (M6-17).
- TADMS13c: the job raises and ends `trade_check`; the reason stays the same when one held trade replaces another, so compare the trade too (M6-17).
- TADMS15b: new case M2-15; a hit that is another tenant's account is never "ours", and `ads_slot_extra` must not touch its slot.
- TADMS16a: when the Page is replaced, the old `page_check` must end and the new Page get a task of its own (M3-28); M3-6, M3-22 and M3-23 are worded anew.
- TADMS16b: new cases M3-27 and M5-16; a Page named by another tenant is proved again without a break in the chain, and a list without an end proves nothing.
- TADMS26: new cases M3-28 and M6-17; `tasks.done` applies an answer only to the Page or trade the task was opened for, also before the job has run.
- TADMS27: new case M1-16, and M8-10 is changed; `deposits.back` and `.writeOff` take managed TikTok accounts only.

The builder's report still says 125 cases, and its table counts those; it was not edited.

## Commands

Run in the first pass, with all changes in the tree, and not again since:

- `tadm-checks.mjs free`, `contract`, `attacks --complete` (137 cases) and `scope TADMS02a`: ok
- `tadm-checks.mjs tests packages/server/test/advertising/managed/attacks/cases.test.ts`: 141 passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The full `pnpm verify` was not run (contract section 1: a reviewer does not). The changed files are test data for `cases.test.ts` and
  one line of a document.

`tadm-checks.mjs verified TADMS02a` is run after this report is written, as asked; its result is in the message to the orchestrator.
