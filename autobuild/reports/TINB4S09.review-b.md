# TINB4S09: independent review, part B (what the AI reads, decides and writes, and who may see it)

Two problems found, both repaired, each with a test that was red on the reviewed code. None of medium or
higher severity, so nothing was added to `docs/security/findings.json`. My findings were written down
before any report of `autobuild/reports/` was opened; no blind area was read with its report in view.

## Found and repaired

1. **Low, correctness (S07a): an assessment passed over a lead that was won, lost or merged meanwhile when its
   stored status is no option of the field any more** (`leads/write.ts`). A publish can take an unbound option
   away. The store refused the carried status (`unknown_option`), the write was made again without it, and the
   store then merged score, qualified and reasons over a lead closed between the read and the write. The status
   now always goes along: `InboxRecords.keeping` (`inbox/records.ts`) is the same restricted system store with
   the record's own option still known, used only for a status that is unchanged. A status refused twice ends the
   write as `refused`. Test: `leads/stale-status.test.ts` (won, lost, merged; red on the old code).
2. **Low, lost work (S07b): the event of the mail that proves who a lead is could be dropped** (`leads/job.ts`).
   Stored between the run's look at whose words count and its claim, the mail is older than the claim. The run
   gave up (`verified` changed) and yet marked the request as answered, so the mail's own event ended without a
   run and the lead stayed unassessed until the next message. The request stays open now. Test:
   `leads/late-proof.test.ts` (red on the old code).

## The points of the brief

- **3, reply commit:** the queue lines look the lead up by the conversation's identity in the reply's own
  transaction and tenant; `notAFit` is a category of a fixed list, and the job drops it for a verified lead with
  unproven mail. Read, no defect.
- **5, binding and rules:** the binding is resolved and re-read against the inbox's lead type; budgets are whole
  minor units; a fact without a quote found in one customer message does not count. No defect.
- **6, duplicates:** none found. Binding (`by-keys.ts`), settings parts, model turn, quote check, money parser,
  ZIP, state list and daily counter are main's. `guard/money.ts` has a `moneyAmounts` of its own, which main has too.
  I read the opening of the `reuse existing` lines and checked those of S02, S05, S06 and S08 against the code.
- **7, reply half:** `job.ts` read whole; `generate.ts` as its added lines; of `handoff.ts` the caps and the held-back
  notice. The month's quota is asked once per turn (`refuseAiCall` in `inboxModelTurn`) for both tasks. No defect.
- **Storage (S08g):** `storage.ts` read whole, the other three files as diffs. No defect.
- **Procedures (S08, S08j):** `leads/api.ts` whole, the settings and binding procedures, `hidesText`, `leadItems`. No defect.
- **Order 449:** no procedure of this track answers about a draft; `bindLeads` reads the published schema.
- **Orders 448, 450:** no list of this track sorts by `createdAt` or `updatedAt` through the record store.
  `suggestions.list` pages by `created_at` in SQL of its own, with microseconds and the id. `inbox.conversations.list`
  (track TINB) passes the caller's sort on, so it is affected when a caller asks for one of the two.

## Attack cases, by mutation (each line restored)

| Case | Line changed | Result |
| --- | --- | --- |
| 3 | `leads/api.ts`, `if (!lead \|\| !other) continue` | red, right reason |
| 5 | `leads/fields.ts`, `leadHistory` given the record's values | red, right reason |
| 7 | `leads/job.ts`, `if (!row \|\| !scope) return null` made to throw | red, by failed runs, not by a leak |
| 12 | `reply/handoff.ts`, the cap | red, right reason |
| 13 | `leads/job.ts`, `people.proven && typedOnly` | red, right reason |
| 14 | `lead-scope.ts`, `m.automated is not null` | red, right reason |
| 15 | `leads/job.ts`, `unproven:` | red, right reason |
| 17 | `reply/handoff.ts`, one cap for both channels | red, right reason |

- Case 4 stays green without the type comparison in `readLeadBinding`: the hand-edited binding is stale by its
  field ids already. `leads/binding.test.ts` is red without that line (4 tests).
- Case 8 is not proven by mutation: the line I changed is not on the job's path. I read the case only.
- Case 13 does not notice `among` missing in `leadHistory`; `leads/lead-fields.test.ts` does (2 tests).
- Case 17 stayed green under a first, weaker mutation (counting both channels in one cap's sum).

## Checks run after the repairs

`pnpm typecheck`, `pnpm lint` and `pnpm check` exit 0. `packages/server/test/inbox/leads`,
`procedures/inbox-leads.test.ts` and `isolation/inbox.test.ts`: 23 files, 554 tests passed.

## Not reviewed

`reply/claim.ts`, `reply/meeting.ts`, `reply/unsent.ts` and most of `reply/commit.ts`; the rest of
`procedures/inbox.ts` and of `leads.ts` (`assertMaySendAs`, `retryMessage`, `scanReturned`); no full `pnpm verify`. Of the earlier reviews
I read only the openings of S02, S05, S07a and S08.

SHARED WITH TEVL2: none (`extractLeadFacts`, `assessLead`, the lead settings, `decideTurn` and `ReplyContext` are unchanged).

FINDINGS: none
