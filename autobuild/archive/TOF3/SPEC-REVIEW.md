# Independent review of the plan of TOF3

31 December 2026, by an agent that did not write the plan. Read: the spec, the plan, twelve briefs and the gate; design part 42 and its review; the specs of TOF1, TOF2 and TUI26; code and migrations at `claude/final-build-tof1-f` `30f73f70c9`, `-tof2-f` `4636fc74e5`, `-tui26-f` `d92b137a27`. Reading and git only: nothing was run against a database. What TOF1S06 to S10, TOF2S02 to S10 and TUI26S04b, S04c and S06 will build is known from their specs and briefs only.

**Verdict: sound, to be built with the corrections below, which are in the briefs.** No clause of the design is left out. What the plan adds (Q42.305, Q42.306, the 14 days, the mail) comes from `docs/HUMAN_TODO.md` or is named as taken.

## Must, corrected

| # | Finding | Correction |
| --- | --- | --- |
| M1 | S02 works on the page of TOF1S08 but waited for TOF1S06 only; S03 changes `signup.start`, whose order TOF2S06 decides, and did not wait for it | Spec, table of what steps wait for; S02, S03 |
| M2 | S03: a place lost after the comparison with `seen` leads today to a payment page without the trial, so to a charge at once in place of the trial that was shown | `terms_changed`, no page; a test |
| M3 | S03: `plan_by_offer` (5986) does not know held places and cannot be replaced by a 42xx file. A plan that is not public would be shown without the offer that opens it | `soldTo` sells such a plan only with that offer; a test |
| M4 | S03: spec and brief differed on a person who starts again: the brief took over their place only when none was left. A page being made during the taking over, or one that could not be made, was not covered | One place per person and family, decided under the lock; the stored session's version is raised and the hold is looked at right before a page is made; the place is given back when there is no page; tests with hooks |
| M5 | S03: a paid signup lost its place when its company was made late | It holds until it is `provisioned` |
| M6 | S04: whoever is refused a trial of an offer with a price gets no page, and a new start finds the same offer again: they could never buy | `withoutOffer` for `signup.terms` and `signup.start`; the way on in S05, whose gate now runs the client's tests |
| M7 | S04: `tenant_held_price` fell back to the signup's price also when that was the price of an offer the company had left | Then none: the plan's price in use |
| M8 | S06: a price given for a subscription would have been answered after that subscription ended, before the note was written; one given without a subscription stayed open for ever when the company bought on an older page | Never answered for a former subscription; bound once to the new one |
| M9 | S07: a key of its own for the change at Stripe let our change write an older number of users over seats just bought | The key and token of `applyPlanChange`: of two changes of one state only the first is made; a test in both orders |
| M10 | S09: "nothing is owed" was not defined. `subscription_end.owes` is false for a debt that began on or after the last paid day: `billing_state` would shut such a company for a debt while `workspace_end` calls it gone since the old end, with a day of deletion | A debt is `past_due_since` in all functions of 6190; while it runs there is no day of deletion; tests. `keep_days` keeps what somebody chose |
| M11 | S09: an old subscription that is paid after all and cancelled later would put the company back on the offer by itself, against Q42.306 | A trigger clears `left_subscriptions`; the order of locks is that of 5990 |

## The claim about `signup_set_price`

Right. It stores the price before the offer is stored (TOF2S06) and is told of no offer, so widened it could only ask whether any version names the line, and would then store a line out of use for a signup without that offer. A function that gets signup, offer and price can compare them. It is the server that calls it, so this is a second fence and not the only one; it departs from the wording of design section 9, and `docs/DECISIONS.md` says so.

## Migrations

After a fetch, over every branch of the remote: `4200_offer_get.sql` (TOF1) is the only 42xx file, 5996 the highest number in the platform schema, no 6xxx file. `4240` to `4259` and `6190` to `6199` are free; no track, design or board text on this branch names 6190 to 6199. The order holds: 4240 to 4244 replace only functions of 42xx, 0642 and 0643, and 6190 runs after 5990, 5996, 5997 (planned) and 5998. The check in S09 finds a later body.

## Should, left

- **S07 is more than three hours** (claim, job, mail, two alerts, the change at Stripe, KOF6). Split it before the start: told (a), applied with KOF6 (b). S03, S04 and S09 are at the limit (`ab.mjs validate` warns of S03, S04 and S07). TOF1S01 had to be split after a failed attempt.
- A lower price is on the subscription at once, up to a year before the period ends: users added follow it, and a user removed after a higher price is on it is credited at that price. The spec says the first; S08 should say it to staff, and the list for Stripe's test mode (S12) should have the second.
- S01: "no debt, not closed" holds for trials with a card too. The comparison with `billing_state` would show it.
- After a company on a plan that is not public takes an offer of another plan it cannot buy the old one again. S11 should say so before the press.
- `autobuild/tracks/part-42.json` does not say that S09 to S11 wait for the second part of TUI26.
- S12: six migrations, seven when S07 needs `4245`.

## Can S01 and S02 start before TOF1 is in `main`?

Not today: of TOF1 only S01a is built; there is no `family` and no version. **S01 could start on TOF1's branch once TOF1S06 is built and reviewed there**: it reads only, and its migration makes indexes only. S02 needs TOF1S08 as well. Both need the branch merged into this one, and the comparison with `billing_state` run again after TUI26's 5990 and TOF1's 5998 are in. Nothing of this track goes into `main` before TOF1.
