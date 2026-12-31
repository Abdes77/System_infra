# Review of the merge of TINB2 into TINB4 (45f5d8f45)

Independent review: my own findings were formed before I read `TINB4mergeTINB2.md`.

**Verdict: the merge may ship**, with the changes below in the working tree. No way was found for a key a
visitor only typed, or a key found in a conversation, to count as proof. No MUST was found in the merged code.

Verify: exit 0 in 1437 s

## Findings

| # | Severity | What | Settled |
| --- | --- | --- | --- |
| 1 | medium, in the plan (nothing reads suggestions yet) | A visitor on A's lead who types B's phone pairs A and B, both proven, with the same reason as a harmless pair (a visitor alone, then the owner). As S04 and S08 were written, a member could accept it unwarned, and S04 would then let the AI use A's messages for B and B's for A. | Closed by default in the briefs: `betweenStrangers` in the list; `startMerge`, `accept` and `merge` refuse with `inbox_leads_strangers` until `strangersConfirmed`. The suggestion itself stays: design 13 L5 lets it wait for a member, and TINB2's F-1 decision relies on it to find one person's email and WhatsApp leads. Read when needed, never stored. |
| 2 | low, in the code (from TINB4S03, not from the merge) | `recordConversationKeys` wrote its suggestions in the order of key strength, all with one reason. Two changes for the same lead could insert the same two pairs in opposite orders and deadlock (one is retried). Found by reading; not provoked. | Written in the order of the lead ids, as the ingest does within one reason. Test added; it fails without the fix. |
| 3 | low, missing test | Taking "a lead that proved the key comes first" (`order by h.proven desc`) out of `leadsHolding` left `match.test.ts` and `lead-scope.test.ts` green (the other files were not tried). | Case added: the next visitor with B's number is on B's lead although A wrote last. It fails without the line. |
| 4 | low, in the plan | S04's confirmations table is kept by a restore while the suggestion is restored, so an old decision's rows could remain beside an open suggestion. | S04: `startMerge` first deletes the suggestion's rows, and a repeat on a pair already `merging` writes nothing. S08: a dismissal deletes them. |

## Changed

- `packages/server/src/inbox/leads/match.ts`: the order (2), and the comment on `unverified_channel_key` (1).
- `packages/server/test/inbox/leads/match.test.ts`: two cases added, none changed. One is the pair of two proven
  people in both orders, through the ingest: only `unverified_channel_key`, nothing handed to the automatic merge,
  and told apart from a visitor alone by `leadPeople`.
- `autobuild/steps/TINB4-common.md` (section 5, 4), `TINB4S04.md`, `TINB4S08.md`, `TINB4S09.md` (attack 11);
  three lines at the end of `docs/DECISIONS.md`. `plan.json` needed no change; `ab.mjs validate`: valid, no errors.
- No frozen contract file changed.

## Checked, by the points of the task

1. **A typed key against a proven person.** Besides reading, a throwaway random test through the real ingest
   (removed afterwards): 40 runs of 12 rounds with two people on email, WhatsApp and the test channel, three visitors
   typing any of their keys, batches of three ingests at once, removed channels, 54 deleted leads, conversation keys.
   After each round: no lead held two proven people; no scope crossed between a visitor and anyone else (3,298 scopes);
   a proven person's record held only their own name, email and phone and never the channel `widget`. No ingest failed.
2. **`source = 'conversation'`.** Product code reads the table in `leads-resolve.ts`, `lead-scope.ts`, `ingest.ts` and
   `match.ts` only. Joining, `verified`, both sides of the scope, the keys of `leadScope` and `ensureLead` all ask for
   `channel`. `detachGone` clears both kinds, rightly.
3. **`shared_channel_key`** needs a key from a channel on both sides, a proving identity there and a kind this channel
   verifies. In the random test it never paired two different people.
4. **Nothing lost.** Every line of both parents is in `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `THIRD_PARTY.md`,
   `findings.json` and `UI_DEFERRED.md`. Against TINB2 only two test files lose lines (the title in `contract.test.ts`,
   the counts in `tenant-tables.test.ts`), both joined correctly. Against TINB4 the only test this merge itself
   rewrote is the removed-channel case of `match.test.ts`: `verified` went from false to true for a proven key. That is
   a recorded decision, since the kind is now stored, and the typed case is asserted beside it. The other lines
   changed against TINB4 are TINB2's own, identical to b9abb275c; I did not review those again.
5. **Tenants, locks, replay.** Every statement of the merged files names the tenant. The ingest takes its advisory
   locks sorted, before it reads. A repeated run suggests nothing twice.
6. **The open point:** finding 1.
7. **Briefs S04 to S11 and `plan.json`.** No other contradiction. S04 confirms only the proven people of a side, or a
   visitor alone on their lead, so a visitor beside a proven person gains no scope. A visitor who was alone and whom a
   member confirmed does gain it: that is the member's decision, and S08's screen note says so.

The merge report's claims that I checked hold: the three `source` conditions each break the new test when removed,
and the table, K1 and test counts match. I did not measure KINB1, KINB13, K2 or K4 again.

## Results

- `packages/server/test/inbox`, `packages/server/test/isolation`, the table tests, `part-36.test.ts` and
  `contract.test.ts`: 112 files, 3,873 tests passed.
- `pnpm kpi:k1 --gate`: exit 0; 0 leaks, 2,574 cases, tables 100 of 100, procedures 229 of 229, jobs 51 of 51.
- Full `pnpm verify`, once, nothing beside it: 1,530 files and 58,243 tests passed, 27 files and 50 tests skipped (as
  before the review). `match.test.ts` took 8.4 s, `lead-scope.test.ts` 7.3 s.
- KINB1 not measured: the ingest's path is unchanged by this review.
