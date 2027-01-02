# TOF1S09b · Independent review

Done on 1 January 2027 by an agent that did not see the work, at high effort: the diff from `bf31f46664`, the brief, design part 42, the header of 4201. Points were proved with a small test of its own, which is gone again. A last review of this half is owed (`autobuild/FABLE_OWED.md`).

## First look, at `dd5d38beec`

| | Finding | What was done |
|---|---|---|
| MUST 1 | The feature stands in the plan a company leaves, and the plan it goes on to may lack it. Then the second call answered "not found" in place of "done", and an audit row that was missing stayed missing. The tests gave the feature by override and did not see it | Repaired: the handler asks for the feature, the offer a company is on is answered as done, and the billing user's page writes a missing row. The tests take the feature from the plan |
| SHOULD 1 | A support session in the billing user's name was told the next offer, which it can never take | Repaired, with a test |
| SHOULD 2 | The report said `DONE` with two open places | `IN PROGRESS` until the gate |
| SHOULD 3 | A sentence of `Deploy:` | Replaced |
| NOTE | The mails named the offer to administrators who could not take it | Only the billing user reads it |
| NOTE | The join had lost `TOF2-KOF3` in `autobuild/kpi.json` | Put back |
| NOTE | An accepted invitation is for a moment neither an open invitation nor a member: members never exceed the number, an open invitation that is then too many cannot be accepted | Left: the library's order |
| NOTE | A row written late names who wrote it, and the plan of the offer before | Left, as in the rows of a cancellation |
| NOTE | A mail tried again after the next offer changed has other words under its key, which the mail service refuses | Left: the first one is out |
| NOTE | Without an answer of the payment service a company that once opened a payment page gets an error and nothing is written | Left, as `billing.checkout` |

Found right: nobody gets in beyond the number that holds, by any way in, also where there was none before; no offer is in force beside a subscription; `tenant_next_offer` and `tenant_take_offer` agree line by line; nothing but the version read is taken from the input; what `lockExempt` opens is not in the public API, the portal or the assistant; `markUndone` says "try again" only where nothing stands; the three parents of the join are whole.

## The order of locks, drawn from the code

Numbers are those of the header of `4201_offers.sql`. For TOF1S10.

| Who | In turn |
|---|---|
| Taking an offer | (the payment service is asked before, with nothing held) 3 > 4 > 5 > 7 > 8 `key share` > 10 > 11 > 12 address > 13 > reads only |
| Inviting | 3 > reads on the same connection > the invitation |
| Joining by single sign-on, by the directory, as the owner | 3 > reads > the member > that person's open invitations |
| Accepting an invitation | the invitation, committed by itself; then 3 > reads > the member > the own session |
| Withdrawing, removing | single statements, never 3. Removing holds the lock of the roles in the tenant's database; nobody who holds 3 asks for that one |
| `signup_mark_trial` | 1 > 10 > 11 > 12 > 11 (the other versions, by the trigger) |
| `signup_set_price` | the price line `share` > 1 |
| Provisioning | 1 > 2 > 10 > 11 `for update` (with a card) > the database's place > 8 `key share` > 13 > 11, 12; afterwards, in a transaction of its own, 3 for the owner |
| `trials.extend` | 5 > its new row of overrides > 7 > 13 |
| `overrides.setPlan` | 5 > overrides > 8 `for share` > 13 |
| `trials.offers.save` | 8 `for share` > 9 plan > 9 code > 10 > 11 |
| `trials.offers.reoffer`, `end` | 10 > 11 |
| `plans.save`, `plans.setLimit` | 8 `for update`; `setLimit` > 13 |
| Taking over a price | 8 `no key update` > the price line > 1 |
| `billing_subscription_save` | 4 > 5 > 8 `key share` > 6 > 7 > 13 > the organization |
| `auth_subscription_save` alone | 5 > 6 > 7 > 13 > the organization |
| `billing_clock_save` | 5 > 7 > 13 > 11 `key share` |
| `billing_checkout_store` | 5 `for share` > 7 |

- **No new circle.** 3 comes first for everybody who takes it, and nobody who holds one of 4 to 13 asks for it. Nobody who holds 3 waits for a second connection.
- The takeover of a price (8 before 1) is upside down and harmless: provisioning needs only `key share` on the plan.
- The one circle that is open is the older one of the header (provisioning with a card beside the clock). This step does not touch it.

## Second look, at `9ebb5e69ec`

No MUST. Every repair is right and breaks nothing. Who reaches the handler, what each learns, the write inside `billing.status` in every stage, and what `billing.status.offer` tells a member were gone through one by one.

| | Finding | What was done |
|---|---|---|
| SHOULD 4 | The look for the audit row read the whole log of the company with each status | It reads the log since the change only |
| NOTE | When the row fails the customer got an error although the offer stands | Answered as done; the page writes the row. With a test, and one for the 30 days |
| NOTE | An offer that leaves out `billing.offers` itself does so only while it is in force | Said at `mayGoOn` |
| NOTE | For at most 30 seconds after an offer was taken on another server, `offer` can mix two offers | Left: it puts itself right |
