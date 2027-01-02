# Review of the plan of TOF1's second half

An independent review read `plan.json`, the briefs and the code, without running tests: 14 findings, 6 of them "must". All were accepted. Each was checked against the code of this branch, `main` at `76bcacd23a` and TUI26 at `75f01f5a0f` before it was worked in.

| No. | Weight | Finding | Decision | Where |
| --- | --- | --- | --- | --- |
| 1 | must | A trigger alone gives provisioning no order of locks over two versions of one offer | Accepted. A lock per family, taken by `offer_family_lock` in one transaction before `provision_tenant`. Different from the proposal: the signup row stays the first lock, as in the functions of today, so the offer of a signup cannot change between finding its family and locking it; the hostname is locked before the family | S06a |
| 2 | must | Taking an offer and a payment have to use the same locks | Accepted. The payment's lock and the company's row first, the token meter last. TUI26's later bodies keep that order. The whole order stands once, in S06a, for S06b and S09b too | S06a, S06b, S09b |
| 3 | must | The exception for the repair of 5984 was described wrongly | Accepted: exactly the value the repair writes, tested with the real repair | S06b |
| 4 | must | The expected result for offers with a card was wrong | Accepted: a paid signup is always provisioned; the next signup is refused; only signups without a card are held to the room left | S06a |
| 5 | must | It was not said in which states an offer may be taken | Accepted: while an offer runs and in the read-only time after it. Added: an offer without an end counts as running, and a paid signup whose subscription has not arrived is not open. "Ever had a subscription" is the rule of `billing_state` | S06a, S09b |
| 6 | must | An open invitation counts, but could not be withdrawn in a read-only workspace | Accepted: `members.revokeInvitation` is `lockExempt` together with `members.remove`; `/billing` shows invitations beside the people | S09b, S09c, S10, `plan.json` |
| 7 | should | The check on the exact count would refuse correct code | Accepted: red for `records.count`, a constant that is it, and a key not known from the source; other quotas pass | S07b |
| 8 | should | The explanation of access cannot name the offer as the reason | Accepted in the first form: the sentence is dropped, the narrowed rights are shown | S07a |
| 9 | should | Open pages do not learn that the kinds changed | Accepted: `me.get` carries `kindsKey`, and the shell follows it. The list of members of `me.get` is in `docs/ARCHITECTURE.md`, section 10, so S09a changes that row too | S09a, `plan.json` |
| 10 | should | AI use before a first subscription must not be charged | Accepted: 5998 also replaces `platform.meter_note`, whose only body is 0670. One condition more, with a test | S09a, `plan.json` |
| 11 | should | The row of a use when an offer is taken was not specified | Accepted: the hash comes from the company's own earlier use, and the rule per person holds with its own refusal. Added: an offer with days is taken by one company once | S06a |
| 12 | should | The locks of staff's save have to move, not stay | Accepted: plan, code, family, offer rows, for save, publish, end and reoffer | S06b, S08b |
| 13 | should | Repairs after the last review were only partly tested | Accepted: the six parts and the other packages run again; the merge needs a green run of GitHub on the final head | S10, `plan.json` |
| 14 | should | Landing the first steps early could not be done from the plan | Accepted: a brief TOF1S08c outside `plan.json`, its plan entry in `early-landing.json`, and the steps to put it in | `NOTES.md`, `steps/TOF1S08c.md` |

Also changed: the reviewers of S06a, S06b and S09b draw the order of locks from the code, and the last reviewer starts from the closing blocks. The Fable reviews of S07a, S07b, S09a and S09b are joined into the one of S10, as confirmed. S09b gets a read for what the next offer holds (`tenant_next_offer`), which no step had.
