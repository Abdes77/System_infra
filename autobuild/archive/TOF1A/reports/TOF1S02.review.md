# Review of TOF1S02 · The terms on the signup page

Diff `ecbc4702da..204c103851`. Five problems found and fixed, all in `apps/client/src/views/signup/`.
No frozen contract file and no path of the "Do not change" list was changed by the step or by this review.

## Problems found and changed

1. **Medium: a new code could be asked for with other seats than the terms on the screen.** The seats
   could still be changed while `start` ran. The step of the code then showed the total for the old
   number, and "Send a new code" sent the new one. `seen` holds the price per user and not the total, so
   the server could not notice it. The field is now read-only while `start` runs, as the offer field was.
2. **Medium: back at the form from a later step, the old terms could be agreed to while they were read
   again.** They stayed on the page with the button available, and were exchanged without a word when the
   answer came. They are now dropped when the form is left; until the new answer the page says that it
   reads, and the button is not available. The same change ends a second question: after `terms_changed`
   at the step of the code, `signup.terms` was asked twice, and a question with a code counts as a try.
3. **Medium: an offer lost at the last moment, with no price read before.** The page showed
   "Continue without the offer" and nothing on what follows. It now says, with the existing text
   `trialRefused`, that payment begins today and that the payment page shows the price before anything
   is paid.
4. **Low: the focus was lost** when changed terms could not be read, and after "Try again" (the button
   goes away). Both now put it in the section.
5. **Low: for refused seats the unavailable button named the section**, which holds no reason then. It now
   names the message at the field.

Tests in `signup-terms.test.tsx`: three new ones (back at the form; changed terms that cannot be read; the
offer lost without a price) and added lines in four (read-only seats, one question after `terms_changed`,
the focus after "Try again", the button's reason). No test was loosened.

## What was checked

- **Every sentence and number** against `signup.terms`, `signup.start` and the Checkout session
  (`procedures/signup.ts`, `billing/checkout.ts`, `billing/sale-price.ts`): days, card, limits in force,
  names left out (the eight features of `standard`), price, total, tax, what follows, and the new
  `trialRefused` (the payment page of a refused trial has no free days). They are true to the answer.
- **The confirming request:** it takes the terms and the entries of the same drawing of the page; terms
  of older entries are neither shown nor used; Enter in a field meets the same check as the button. A new
  code is sent with the terms that the step shows.
- **Changed older tests:** the changes are those the brief names, each has its line in `docs/DECISIONS.md`.
- **Rule 7:** nothing was copied from elsewhere, no dependency was added.

## The page, looked at after these changes

56 pictures in `.tmp/pictures/TOF1R/` (not in the repository): 14 states at 360 and 1440 px, `en` and
`ar-XB`. The phone ones were all opened, of the desktop ones eight states. States: the real answer without
an offer; an offer without and with a card, and the step after each; the offer gone, with and without a
price; price unknown; no price; a code that gives nothing; failure; refused seats; loading; changed terms.

- No sideways scrolling, no control under 44 px at 360 px, and the page mirrors. The two faults fixed after
  the builder's pictures are gone: the line above the section is straight, and without a price nothing is
  said of a payment page.
- **The button on a phone** begins at 1,014 px of a window 740 px high with an offer, and at 700 px without
  one: about one and a half screens down, not two. Acceptable: what stands above it is what is agreed to.
- Left as it is: with refused seats the section shows its heading alone; the reason is at the field.

## Commands run on this tree

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | each exit 0 |
| `pnpm test apps/client/` | 126 files, 3,973 tests passed |
| `pnpm test:e2e` with `signup`, `plan-and-settings`, `seats` and `nonpayment` | 9 passed |
| `pnpm test:e2e e2e/a11y/client.spec.ts` | 10 passed |

Not run: the whole `pnpm verify` (board order 1263), the other folders of `apps/` and the packages the
plan names; this review changed nothing in them, and the gate runs them. `tui08.shots.ts` was not run, so
`autobuild/archive/TUI08` was not touched. The picture file of this review was taken out of `e2e/` again.
