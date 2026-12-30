# The merge of `main` 37dc321c4c (TADY, prepaid advertising money) into TADM

Seventeen files had conflicts; fourteen of them were lists and texts both sides had extended, and hold both sides now. What was decided:

- **A deletion waits for two kinds of money.** Money at an advertising platform (TADM, `ads_money`) is asked first, prepaid money (TADY, `holdForFunds`)
  after it and before the subscriptions: settling the prepaid money cannot be taken back, and a deletion of staff that fails with `ads_money` must not
  have ended the customer's advertising before. In the transaction that ends the writes both are asked, ours first.
- **Alerts.** `deletion_due` and `deletion_stuck` leave out a deletion that waits for refunds or for prepaid money (each has its own alert) and go on naming
  one that waits for `ads_money`, which has none. git had joined both queries without a conflict and with TADY's part lost.
- In the phase `retain` git had joined our condition with TADY's body, so that TADY's branch was dead; TADY's condition stands now.
- Counts: 84 tables `keep`, 21 rules of the fleet, 32 of the lifecycle.

Found by the full run of TADMS25b (5,125 s, 3,697 files, two red), mended here:

- `export-secrets.test.ts`: the lists of columns that look like a secret and of those left out lacked three of ours (since the merge of 5656e4d24a).
- `ads-pace.test.ts` (a test of main): the case that counts removed windows also counted old rows other files had left in the shared table; it takes those
  away first, inside its own transaction that is rolled back.

Lines for docs/DECISIONS.md:
- TADM merge of TADY: a deletion asks for money at an advertising platform before it settles prepaid advertising money, because settling cannot be taken back.
- TADM merge of TADY: `deletion_due` and `deletion_stuck` leave out what waits for refunds or prepaid money, and name what waits for `ads_money`.
