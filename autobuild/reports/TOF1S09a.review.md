# TOF1S09a · Independent review

Done on 1 January 2027 by an agent that did not see the work, at high effort. Read: the diff from `aa184cb60e`, the brief, `seats.md`, the design. It ran no tests; it proved points with statements that were rolled back. A last review of this half is owed (`autobuild/FABLE_OWED.md`).

## First look

| | Finding | What was done |
|---|---|---|
| MUST 1 | `provision.ts`: a run again over a workspace on an offer without an end recorded a payment in the funnel, because such a workspace was known only by a closing date | Repaired: it is known by its offer as well. A case in `signup/no-end.test.ts` |
| MUST 2 | `signup.terms` named a next offer that nobody could go on with: out of time, used up, or with a card | Repaired in 5998 (`offer_get`), its retired plan too. Four cases in `signup/no-end.test.ts` |
| MUST 3 | The report had two open places | Filled after the gate, which passed |
| SHOULD 1 | Offers with a card that exist already and allow more users than a signup buys are refused from the release on, and `Deploy:` did not say so | In `Deploy:`, with the statement that lists them |
| SHOULD 2 | `/signup/done` said "try again later" and "it cannot go on" in one place | One sentence, and the way back |
| SHOULD 3 | Three gaps in the tests | A dead code beside an offer with too few seats is tested; an argument that could never matter is taken out again |
| NOTE | An older page shows the name of a text in place of the days | The report says so now |
| NOTE | What is said of a price "later" is the price of today | Left: the sentence names it as that of a later choice, and a signup without a payment holds no price before TOF2S06 |

Two further points went to the chain session by message, as the rules for a public repository ask; what was decided about them is in `docs/DECISIONS.md`.

Found right: the two functions differ from their bodies of before only where the brief says; every reader of `billing_state` copes, but the one of MUST 1; the meter; no rule for trials closes such a company; a code that gives nothing gets the same bytes and the same work; the offer shown is the one given; texts and directions; no existing test weakened; nothing in the diff that does not belong into a public repository.

## Second look

Every repair is right, and nothing was found that it breaks. `billing_state`, `meter_note` and `tenant_offer_kinds` were compared in 84 combinations and agree in all.

- **Release condition (MUST 2, the rest):** the sentence on the next offer is true only with S09b. Written into the report's `Deploy:`, the hand-over and `docs/DECISIONS.md`.
- **NOTE:** the line of `docs/DECISIONS.md` on `offer_get` said too much. Put right.
- **NOTE:** "Try again" stays under "it cannot go on": a price may be there a moment later.

## Third look

At what was changed after the second look, `git diff cfbb567d4 a3b0b812c`: the new export in the list of `packages/db/test/write-path/exports.test.ts`, which the first gate had found missing, and the condition of the release in the documents. The reason given for the export is true of its code and of its four callers, no check is weaker, and the query of `docs/HUMAN_TODO.md` was run and is right. No MUST.

- **SHOULD, three, all put right:** the condition stood the old way in two files of the hand-over; `HANDOVER.md` still called S09a not begun; item 7.TOF1-2 did not say that an offer for more users than the plan sells at most needs a new version in any case.
- **NOTE, put right:** the new entry stood between another entry and its comment.

## The frozen contract

At `docs/contracts/tenancy.md` (section 3, the rows `billing_state` and `meter_open`), read in full beside 5998 and the bodies of before in 5990 and 0670. The earlier looks had read these rows only in part. No MUST, no SHOULD.

- `billing_state`: what the row says of a running trial, and of an offer without an end before a first subscription, with one, after a cancelled one, with a debt, closed or shut, is what 5998 does. "Never null for an offer in force" holds: both columns are `not null` (0640).
- `meter_open`: "nor the tenant on an offer without an end" is exact, and the list of triggers rightly stays.
- Only these two rows differ, each for a cause in the code, and no other row needed a change. The CONTRACT line in `docs/DECISIONS.md` names both and nothing else, its reason is true, and its hash is that of the file.
- **NOTE:** `offer_get`, which 5998 replaces too, has had no row there since migration 4200; its change stands in `docs/DECISIONS.md`.
- **NOTE:** two sentences of `docs/ARCHITECTURE.md` are behind (`applyTrial` "in `trialing`", and `offer_get` as 4200 made it). They are put right with TOF1S09b, so that this step changes only reports after its gate.
