# An offer with a card sells the seats it allows (board orders 1398 and 1410, 1 January 2027)

The default until the owner says otherwise: an offer with a card never allows more people than the seats it sells. Offers without a card are not touched. Nobody is put out and nobody pays for more than they agreed to.

- **S09a** (`procedures/signup.ts`): with an offer that needs a card and holds a limit of seats above the seats of this signup, `signup.start` refuses before the first write, with a code of its own at `seats`; `signup.terms` never shows such terms as confirmable. Tests: more, the same, fewer, no limit of seats, no card.
- **S09ab** (`packages/server-admin/src/procedures/trials.ts`): `trials.offers.save` (new, draft that is published, new version) and `reoffer` refuse an offer with a card whose limit of seats is above the smallest number of seats its plan sells, with a code of its own at `limits.seats`. Tests: each of the four ways, and an offer without a card that stays as it is.
- One line in `docs/DECISIONS.md` in each step.
