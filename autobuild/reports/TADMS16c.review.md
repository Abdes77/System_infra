# TADMS16c · Review

The rules were right for answers that arrive in the order of their instants. For answers that overlap they could prove more than the right
order. That is repaired in the rules themselves: whatever the order, they now prove the same or less. No leak is left to TADMS16b's lease, but
TADMS16b must apply each answer to the locked row (see "What TADMS16b must hold").

Changed: packages/server/src/advertising/managed/page-proof-rules.ts, packages/server/test/advertising/managed/page-proof-rules.test.ts. No frozen contract file changed, nothing was copied, no package was added.

## The three exceptions (Deviations 1 of the builder's report)

- **(a) A later list without the Page, then a proof from before it. High, repaired.** Reachable with two lists in flight. The later list left no
  trace, so the Page was proven for up to 48 hours although the newest list did not have it. Worse, the next sign-in proof joined the
  chain, so the time in which the Page was seen gone counted as the tenant's for as long as that chain lasted. Now a later list of a run
  without the Page is kept in `identity_changed_at`. `identity_missing_at` still keeps the first one, for the 60 minutes. Both orders now
  give the same answer.
- **(b) A second answer of staff overtakes a list. High, repaired.** Reachable when staff answer twice while a list is under way. The chain ran on
  over the time in which only staff vouched, for as long as that chain lasted. Q41.1234 says "or when `identity_missing_at` or
  `identity_staff_at` is later than `identity_signed_at`"; the rules had added "and not later than this proof". The rule is now the
  spec's. Price: one answer of staff that overtakes a list begins the chain at that list (less). The next sign-in proof would have begun
  it anew anyway.
- **(c) Two lists on both sides of 48 hours.** Only a later `signedFrom`, so less. Left as it is.

## Found besides and mended

1. **High: three overlapping answers had more such holes.** A newer list without the Page hid an older one from the proof between them, and a
   late list moved the start of the chain back over an answer of staff that a newer answer had replaced. Both are closed.
2. **Medium: an answer of staff from before a change was dropped,** so the chain went on over it. It now ends the chain of the hold that
   stands and proves nothing. One from before that chain still changes nothing.
3. **Medium: a proof dated by a clock that ran ahead counted until that date plus 48 hours or 180 days,** and no list without the Page could end it.
   A proof more than 1 hour ahead of `now` no longer counts. A test of the builder expected the opposite; corrected for this reason.
4. **Medium: a Page could be lost for lack of a proof while an answer of staff still counted** (`canSignIn` true, lists that break off, day 44 of
   the 180). It is now lost that way only when nothing proves it. `page_check` still comes on day 30.
5. **Low: `proofOf` passed `from`, `signedFrom` and `until` on as they stood, and any text in `refusedAt` meant lost.** All are now read as instants;
   any other text throws.

## The tests

- New: a model that works out the right answer from all events without the columns. In order, the rules equal it. In any order of arrival
  (20,000 histories of up to 8 events, changes included) they never prove more.
- The property about two answers excluded three cases; it now excludes two, both only toward less. "The order does not change `proofOf`" cannot
  hold fully with seven columns. What holds is: never more.
- The final tests against the builder's rules: 17 of 75 red. Against the repaired rules: 75 green.

## Checked and right

- Borders of 48 hours, 180 days, 60 minutes, 30 and 14 days: exactly at the limit and a minute on both sides.
- Staff-only Pages (`canSignIn` false) are never lost for lack of a proof. They are lost only by `refuse` or by two complete lists at least 60
  minutes apart. A list that broke off counts for nothing.
- With a sign-in there is a third way, which the spec names: 14 days after `page_check`, for a Page without a proof for 30 days.
- A new hold reads nothing of the one before. `identity_signed_from` and `identity_signed_at` are always set together, as the table demands.
- A Page sold and back in six ways: as a person would say. The case "nobody looked" is below.

## What TADMS16b must hold

1. Read the row, apply one `after…` function and write, all under the row's lock, never on columns read before the list was sent. Without
   this the rules cannot help. Test: a list with the Page and a later one without it end at once on two connections, in both orders:
   `pageProof` is null.
2. `askedAt` is taken before the first request of the list leaves. Test: the Page is sold while a slow list is read; the proof has the
   instant of asking.
3. One list at a time (the lease), and `lost` decided under the same lock. This is no longer for safety: a proof still under way when the
   second list without the Page arrives comes too late, and the Page is given up. Test: two callers at once send one list.
4. `refusedAt` only for the hold that stands. A refusal of an earlier hold would lose a Page named anew at once. Test: refused, named
   anew, proved: not lost.
5. `identity_changed_at` also moves with a second list without the Page inside the 60 minutes. When to ask comes from `nextProof`, never
   from that column alone. It can put off `page_check` and the 30 days for such a Page; nothing is proven meanwhile.

## The text of Q41.1234

- A Page sold and back within 48 hours, with no list and no staff answer in between, counts as never gone. The spec accepts this. With a list
  every 20 hours the window is normally under 20 hours; when lists break off it is up to 48.
- The text does not say what a later list of the same run leaves behind. That was the root of (a).

Lines for docs/DECISIONS.md:

These replace the builder's second line ("the order of two overlapping answers can change `proofOf`"); its other lines stand.

- TADMS16c (review): answers that overlap prove the same or less than in their right order, never more. A sign-in proof begins a new chain whenever a list without the Page or an answer of staff is later than the last sign-in proof, also when it is later than the new one (the words of Q41.1234); a later list of a run without the Page is kept in `identity_changed_at`.
- TADMS16c (review): an answer of staff from before a change ends the chain it lies in and proves nothing; a proof more than 1 hour ahead of now does not count.
- TADMS16c (review): a Page is not lost for lack of a proof while an answer of staff still counts (180 days).

## Already in main

- Area: the shared reading of instants of managed advertising. Severity: low. Not repaired here.

## Planted faults

33 single faults, each in a throwaway copy (removed), at least one per rule. The first run missed two (a change dated by a clock that went
back; a proof after both lists without the Page). Both got a test, and then all 33 were caught.

Ran: in lane 7: `tadm-checks.mjs tests` on the step's test file (75 passed, exit 0); typecheck, lint and check, each exit 0 (lint was killed once for lack of memory beside the tests, then passed alone); `needs tadh`, `apart`, `contract` and `scope TADMS16c`, all ok; the 33 planted faults; the builder's rules against the final tests (17 red); three more seeds with 150,000 arrival orders each (green). No full verify, as told.
Read: the brief, the builder's report, TADM-contract.md sections 3, 6 (points 10, 18, 29), 7 (`page-proof-rules`, `identity-rules`) and 8; TADM SPEC Q41.1231 to Q41.1234; TADI SPEC Q41.1615; TADMS16b.md; `look-times.ts`; the identity parts of `request.ts`; the table's checks in `packages/db/src/schema/tenant.ts`; `attacks/pages.json` M3-1 to M3-10. Callers of the rules: none yet, only the test imports them.
