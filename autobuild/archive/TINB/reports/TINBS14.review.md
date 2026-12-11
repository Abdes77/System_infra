# TINBS14 review

Scope: what the step repaired (diff ae0bbb58..565fa402): the `unreadOnly` page of
`inbox.leads.list` in `packages/server/src/inbox/leads.ts` (F-19), the setup and new attack case 14 in
`packages/server/test/isolation/inbox.test.ts` (F-19, F-20), the finding entries, the BUILD_REPORT
table, the DECISIONS line and the FABLE_OWED row.

## Problems found

1. **Missing test for the scan bound and multi-chunk paging (low; test gap, no code defect).**
   The F-19 repair reads state rows in chunks up to `UNREAD_SCAN_MAX` (1000) per call and ends the
   list when that many rows hold no readable lead (recorded in docs/DECISIONS.md). No test covered
   this: attack 14 and the procedure test only run a few state rows, so a single chunk. Nothing
   proved that one call stays within the bound, that walking pages over many interleaved hidden and
   readable leads returns each readable lead once and in order (with and without a channel filter),
   or that the list really ends after 1000 hidden rows as recorded.
   **Change:** added `packages/server/test/inbox/leads-unread.test.ts`, which calls `listLeads` with
   an in-memory tenant database (it answers the two `inbox_lead_state` queries) and an in-memory
   store, over 1,200 and 1,500 state rows. It checks: the exact sequence of readable leads that meet
   the filter (limits 2, 50 and 3), that every cursor names a readable lead, that no call reads more
   than `UNREAD_SCAN_MAX` rows, and that 1,000 hidden rows end the list. Both cases fail against the
   code from before the step and pass now. I made no code change: the repair is correct.

## What I checked and found right

- **F-19 logic.** `position` moves over every state row it reads, but the cursor names only `anchor`,
  the last row `store.getMany` returned. When the page fills, the rows after the break are not
  consumed, and `more` reads them (`rest > 0 || states.length === count`). A short chunk ends the
  list. Every page moves past the cursor it was given, so the walk always ends. A row the caller can
  read but the filter excludes may be the anchor. It belongs to that caller, so nothing leaks. The
  cursor format and its strict decoder did not change.
- **Attack 14 fails without the repair.** With `leads.ts` from before the step, case 14 fails (the
  cursor names the hidden lead) and the other 13 cases pass. With the repair, all 14 pass.
- **F-20.** I changed `leadTimeline` so it adds the conversation ids of the lead's threads (through
  `inbox_identities.lead_id`). Attack 11 then fails on the closed conversation's message, as the
  finding says, and it passes on the current code. The setup's added thread row breaks no other
  case. No existing attack case was loosened: the test diff only adds lines.
- **Findings.** F-19 (medium) and F-20 (low) say accurately what was wrong and what was changed, and
  `closedBy` names a file that holds their ids. The lock entries match. BUILD_REPORT shows 20
  findings with 17 closed. `node tools/checks/findings.mjs --schema`, `--report` and
  `--closed TINBS14` exit 0.
- The DECISIONS line is appended at the end. The FABLE_OWED row matches the brief exactly. The step
  changed no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`). No file was
  copied from elsewhere, so THIRD_PARTY.md needs no new row.

## Commands run

- `pnpm verify`: exit 0, ending with `verify: ok`: 688 test files passed, 15 skipped.
- `pnpm test packages/server/test/isolation/inbox.test.ts`: 14 passed. The inbox tests also ran
  within verify.
- `pnpm kpi:k1 --gate`: exit 0 (`K1: 0 leaks (1246 cases, 0 failed …)`).
- findings checks: all three exit 0.
