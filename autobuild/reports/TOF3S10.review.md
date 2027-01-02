# TOF3S10 · Independent review

Done on 2 January 2027 by an agent that did not see the work, at high effort: the diff from `4f455e4cd7`, the brief, design part 42, and tests of its own against PostgreSQL and the stand-in of Stripe, which are gone again. A last review of this step is owed (`autobuild/FABLE_OWED.md`).

## First look, at `55939d923b`

Nobody who may not reached a shut workspace, and no paying company lost its plan or kept too much.

| | Finding | What was done |
|---|---|---|
| MUST 1 | The mail before the end could name two days on which access stops, when staff had given a date | The offer is told with the day the mail names; with a case |
| MUST 2 | An offer that runs out before the day it could be taken from was told all the same | `tenant_next_offer` (`6190`) asks for that day; cases in the database, the status and the mail |
| SHOULD 1 | "Once it is paid, you can take this offer" is not so: paying opens the workspace for a while first | In other words |
| SHOULD 2 | After the opening of a closed company on such an offer staff read that it has to buy a plan | Nothing is said of an end, closed or opened; with a case |
| SHOULD 3 | A plan could name an offer that had run out | `offer_not_offered`. One whose places are all taken can be named, since staff can add some; so can one made for a prospect, as an offer's own `nextFamily` can (`docs/DECISIONS.md`) |
| SHOULD 4 | Cases that were missing or asked too little | Added: the number of records, a price of its own, charged exactly once, a real older version, a payment at the same moment through the payment page, the mail of a workspace kept open to a day, the status with a debt |
| NOTE 1 | Who was the billing user a moment ago | Read anew inside `billing.takeOffer`; with a case |
| NOTE 2 | Two saves that make the same plan at once could lose what one of them named | Left out stays left out; with a case |
| NOTE 3, 4 | Staff cannot see that a company is on such an offer; the customer's page does not know `from` yet | S11. Until then no plan names an offer (`Deploy:`) |
| NOTE 5 | Texts that were out of date | The contract, the feature's description, two lines of design part 42 |
| NOTE 6 | The portal and the websites of the same process may say "shut" for up to 30 seconds longer | Left, as after a payment |
| NOTE 7 | Open places of the report | Filled with the gate |
