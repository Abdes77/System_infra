# Plan review, track TADT2

Written by the planning agent on 23 December 2026. Three critics read the first plan (25 steps, `00ee47997`): A architecture, B step
design, C model and cost. Their findings, with the track session's decisions, and TADS's new briefs (`c96fa22df`) are worked in. The plan
has 26 steps now: 4 free, 22 waiting. `node autobuild/ab.mjs validate`: no errors, no warnings. "Contract" is
`autobuild/steps/TADT2-contract.md`.

## A. Architecture

- A1 applied. `packages/ads/src/guard.ts` (TADK) does call it lowering. `tiktokAds.readFixedBudget` in S02; first read `check_budget` and `refuse('budget_raises_itself')` in S09; contract 5.4, 5.9, 5.20 and section 6; `raising.ts` (S08); cases in S01 for S09 and S11a, 0 `setBudget` requests. For a change the guard calls lowering the core then pauses the campaign (TADSS10c): taken as right.
- A2 applied. S02 and contract 5.1, campaigns and ad groups. One fixture value that is in `main` is wrong by this and is corrected: `listObjects/answer-campaigns-manual.json`, "Older Smart+", 3000 becomes null. `lifetimeMinor` is null there too.
- A3 applied. S06 and contract section 4, isolation 3; two videos as control, two centres, a repeated member, another place in S01.
- A4 applied. Contract isolation 1, S06 (`transport/{index,discovery}.ts` when the merged door lacks it; `managerOf` is asked for this one path only), S12, both Fable reading lists; cases through both doors.
- A5 applied. S11a, contract 5.12, one function `campaignDaily` for the guard's input and for TADS's `budgetNeeds`, so that the two cannot disagree.
- A6 applied. 13 stands before 12; 12 and 14 depend on 13; "13 beside 12" is gone.
- A7 applied, wider: `needs tads` looks for `waitWhen`, `readBack`, `onError`, `namedAs`, `identityRefusal`, `refuse`, and also `pauseAfterFailedCheck`, `pauseCampaign`, `budgetNeeds`. S05 ends BLOCKED when one of the behaviours is missing; the exception fell away (see "TADS's new briefs"). A gap in the door is no block: S06 closes it.
- A8 applied. S11b, contract 5.14. It needs a place that outlives a reading: `tenant.ads_accounts.unlisted`, added by our 4198 in S07, unless S05 finds one. New against the spec, which has 4198 for a word only.
- A9 applied. `errors/unknown-money.json`, for S11a and S11b.
- A10 applied. S11a depends on 09 and 10; no pair with 11; "with the real wire and the speaker" in both.

## B. Step design

- B1 applied, both ways. Tried in a small repository with this `ab.mjs`: a step of kind `integrate` issues nothing after its gate; `pause` before the gate of any other step lets the gate run and then prints `paused`; `replan` while paused commits the state. S04, 02, 05, 14, 20 and 21 are `integrate`; the commands in their order stand in contract section 1.
- B2 applied. S05 is `integrate`.
- B3 applied. `autobuild/FABLE_OWED.md` in `ONLY_ADDED`; tried.
- B4 applied. Whole lines `Ran on: fable|opus` and `Fable usage: <n> %|unreadable`; tried with 41, 70, unreadable, a missing owed line.
- B5 applied. S16 plants it; contract 5.21.
- B6 applied. S11b owns `start.ts`; a test after `startAdsBindings()`; S08 says "until TADT2S11b"; contract 5.22.
- B7 applied. `req TADS:Q41.1104` is new in the script; provisional keys `find_place:<n>`, `find_target:<n>`, `create`, marked in the file.
- B8 applied.
- B9 applied. S08 has no `cases` check; zero cases fails but for S19, S20r, S21r; comments and `cases.test.ts` do not count; tried.
- B10 applied. S11a and S11b; S01 stays one step.
- B11 applied. 02 stands in `depends_on` of 05 and 06, and of 07 and 08.
- B12 applied. Contract section 3 and the four free briefs.
- B13 applied. The log of `save` now ends with its line `Verify: exit 0 …`.
- B14 applied, with TADS's Part A and section 7 of its contract beside it.

## C. Model and cost

- C1 applied. C2 applied: S08 names the place (TADR's entry in `platforms/index.ts`) or ends BLOCKED with the exact member; S05 looks first; a line for readiness in "Done when".
- C3 applied, contract section 1.
- C4 applied. A failed gate deletes the report, so the orchestrator copies it before each gate of 20 and 21; attempt 2 mends only what the gate named and keeps the findings.
- C5 applied. S22 is part of S23: proofs, documents, then the full run.
- C6 applied. S03a (frame, check, 8 operations that read) and S03b (10 that change, media). A part brings its own paths, members and `unheard`, so later steps add files and one line; the one `unheard.json` of Q41.1504 is written in S05 (contract 5.19).
- C7 applied. Contract section 8 holds the prompt; the file is committed before S05 is issued.
- C8 applied. KAD2 and KAD3 only in S11b, S21r and S23; KAD30 and the capacity row in S21r before its other proofs; K1, K2, K4, K6 are proofs; K6 is out of S15.
- C9 as B9. C10: both repair steps stay; contract section 1 says how one is taken out when its review finds nothing. Then S23 measures KAD30 and sets the capacity row.

## TADS's new briefs (`c96fa22df`)

- The pause after a failed check is TADSS16b's: S10 sets `pauseAfterFailedCheck: true` and edits nothing in `changes/`. The edit in `changes/record.ts` and its mark "may fall away" are gone.
- `unknown_budget` waits (TADSS15c), need `budget_unknown` and alarm `budget_unreadable` (TADSS14b): S11a no longer edits `changes/claim.ts` or `sync/structure.ts`. What remains for it: the budget that stands on ad groups, `near` only for known money, and the proof with the real wire.
- For S11b remain: the item `account:<id>` that becomes active, the need `unseen_spending`, the stop of a managed account (`stopIn`, as TADS does for one account; `pauseCampaign` is for one campaign).
- `namedAs`, `identityRefusal`, `setIdentity`: S12 uses TADSS11c, which already leaves out identities under our own Business Center.
- `tieConversion` is not TikTok's: nothing planned.
- TADHS16d has both door points: S06 checks first. At `783d0a829` the TADH branch has no such brief yet.

## Refused

Nothing. Applied otherwise: A7 (the exception), A8 (a column in 4198), A2 (one existing fixture value changes).
