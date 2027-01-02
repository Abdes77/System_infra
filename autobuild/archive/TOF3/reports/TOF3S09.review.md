# TOF3S09 · Independent review

Done on 1 January 2027 by an agent that did not see the work, at high effort: the diff from `95c1293227`, the brief, design part 42 and the functions as they stand in a database. It ran 400 invented lives of a company against a model of its own and looked for deadlocks with several connections; the rule itself and the order of the locks held. A last review of this step is owed (`autobuild/FABLE_OWED.md`).

## First look, at `94b509daa2`

| | Finding | What was done |
|---|---|---|
| MUST 1 | The trigger's function ran with its owner's rights and stood in `platform`, where no such function may | In `platform_api`, and nobody may run it; `workspace_end_by_plan` has the rights of who asks |
| MUST 2 | The lists of what an export leaves out did not know the new column | Left out by name |
| MUST 3 | `6009` of chain F, run after `6190`, would put the old body back in place of the wrapper | The order is settled on the board and stands in the report, in the file's head and in a case that runs once every migration did |
| SHOULD 1 | Money: an event of Stripe about a subscription that is over | Repaired, with cases through the webhook |
| SHOULD 2 | The token meter and a debt | Repaired: what is used on the offer is free, what was used before stays owed; cases on both sides |
| SHOULD 3 | The server did not know the three new refusals | Answered as `has_subscription` until S10 names them |
| NOTE 1 | The meter was noted only once around the taking | Before and after |
| NOTE 2 | A new purchase whose first payment never came ends the offer as well | Left: the company bought again, and can take the offer its plan names as anybody whose plan is over |
| NOTE 3 | Staff's page on a subscription's end does not say that the company is on the offer | S10 |
| NOTE 4 | Open places of the report | Filled with the gate |
| NOTE 5 | Cases that were missing | Added |

## Second look, at `9b35c80462`

By the same reviewer. No must in the code: the repairs hold. Checked anew with its own cases through the webhook, the meter across a month, eight companies asking at once for three places, a database with `6009` and then `6190`, and ten connections for 40 seconds without a deadlock.

| | Finding | What was done |
|---|---|---|
| SHOULD 1 | That `6009` comes before `6190` is held by words on a live database | `6009` is in `main` since `a87690a442`; the order stands on the board for `main` and for every database; the case in the tests stays |
| SHOULD 2 | The report had open places | Filled with the gate |
| NOTE 3 | Money, small: a case of several events that never arrive | Left, on the reviewer's advice; told to the chain |
| NOTE 4 | Money, small, older than this step | Left; told to the chain |
| NOTE 5 | The file's head said that nothing changes for others, but the count per family does | In the head |
| NOTE 6 | No `4246` is on any branch yet, so the fit with it was not looked at | For the session that writes it |

Not looked at: Stripe itself, a hosted database, browser suites, this branch joined with `main`.
