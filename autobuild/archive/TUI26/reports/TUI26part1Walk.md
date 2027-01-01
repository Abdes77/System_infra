STATUS: DONE

Acceptance of the first pull request of TUI26 in the running app, on dc1d3a6d59. A customer cancels, takes it back, cancels again, works on the last day, is shut with everybody else, buys again and finds the company he made. One fault of this track was repaired (two mails). One thing outside this track is open and needs a decision: the button of the cancellation mail does not lead to `/billing` when the reader is signed out (see "Links").

NOT PROVEN HERE: walk 2 (the 90 days and the deletion), a trial, a debt beside the end, lost answers, and the real Stripe. The whole `pnpm verify` was not run.

## What was walked

In the first journey of `e2e/nonpayment.spec.ts`, after its last payment, with a second member:

1. Cancelled through the dialog, which names the last day, the loss of access and until when the data is kept.
2. The shell's banner names the day. The member who does not pay is not told yet: more than 7 days are left.
3. Taken back by one press in the banner: subscribed, nothing due, the same last day as before.
4. Cancelled again. An hour before the end both are open and both read the banner; a company is made.
5. The stand-in ends the period: `me.get` says locked for both at once, `config.resolved` answers 402, and `/` leads to `/billing`. Only the payer has "Add payment".
6. Bought again: open for both at once, the company is there, no banner.

- No stored time is moved, so `e2e/db.ts` is unchanged. The stand-in got `POST /mock/subscriptions/:id/last-day {seconds}`: it moves the whole period back and sends the event. Two tests in `tools/stripe-mock/test/cancel-dates.test.ts`.
- The journey now buys two seats at signup, one for the second member.

## Browser time (Playwright's own, one run each, back to back)

| `e2e/nonpayment.spec.ts` | before | after |
|---|---|---|
| the journey with the walk | 76.8 s | 84.5 s |
| the three tests together | 84.9 s | 94.4 s |

9.5 s more; 45 s were allowed. No limit was changed.

## Axe, width, keyboard

Measured once in the real shell at 1280 and 360 px, in English and `ar-XB`: `/billing` running, the dialog, cancelled, shut (payer and member), the form to buy again, and the shell with the banner (payer and member).

- **No serious or critical finding.** Two moderate ones, `region` (side menu, 1280 px) and `heading-order` (page Today), are also there on Today without the banner.
- Axe could not decide `aria-hidden-focus` and, at 1280 px, `color-contrast` in the dialog, nor `color-contrast` on Today with and without the banner. I saw nothing wrong in the pictures I opened.
- No sideways scrolling, nothing outside the window. At 360 px each button of the page, the dialog and the banner is at least 44 px high. "Sign out" of a locked workspace is 32 px; that layout is older than this track and was not changed.
- **Dialog by keyboard, same result in all four combinations:** the focus goes to "Cancel", stays inside in both directions, Escape closes and gives it back to "End subscription". Enter twice, Space twice and Enter held down asked the server for nothing. To end it takes a Tab to the red button and Enter.
- After confirming and after taking back on `/billing` the focus is on the heading; after taking back in the shell, on the banner.
- Pictures: 28 files in `.tmp/shots`, twice the pixels. I opened nine, with each of the four main states among them. Dates look torn in `ar-XB`: an Arabic date inside Latin test text. Not judged with real Arabic.
- Kept in the suite: `endedByKeyboard` in `e2e/a11y/client.spec.ts`, inside the test of the read-only workspace, so without another signup: the dialog by keyboard and its scan, the cancelled page and the banner at 360 px.

## Links

| From | Leads to |
|---|---|
| cancellation mail, signed in | `/billing`, with "Keep the subscription" |
| cancellation mail, **signed out** | sign-in, then **Today**, not `/billing` |
| "ended" mail | `/billing`, with "Add payment"; from there bought again |
| banner, "Go to billing" | `/billing` |
| dialog: "Cancel", Escape, a press beside it | back on `/billing`, nothing asked for |

- The mail's button and its written link are the same address. Over the whole life two mails came: cancelled, ended. The billing sweep was started by hand, because it runs every ten minutes; the stack's own worker sent the mails.
- **Open, not repaired:** after a sign-in only `/shared/<id>` is returned to (`sharedNext`, `apps/client/src/next-path.ts`, step TAS5S18). So "Open the billing page" is not true for a signed-out reader while the workspace is open. The harm is small: Today shows the banner with the same button. It is sign-in code of another track and needs its own review. The change would be to let `sharedNext` also answer `/billing`.
- An open page of a shut workspace went to `/billing` by itself after 30 s; the server refuses at once.

## Sentences that say something the app does not do today

1. "Open the billing page" (mail), signed out: above.
2. "Write to us and we send you your data." (`/billing`), "contact support" (mail), "To change the plan, write to us.": no address is named. The export is made by staff by hand.
3. The same sentence about the data is shown to **every member** of a shut workspace, not only to the payer. Whether any member may ask for all data is not decided in the texts.
4. "Payment received. This page follows within a minute.": it still stands there when the page has already followed. Older than this track.
5. "After that day nobody can use the workspace." and "Access stops on that day.": access stops at the hour the period ends, so during that day. The page shows the day in the reader's time zone, the mail in UTC, so the two can differ by a day.
6. "Nothing is charged after that.": not proven for a workspace with metered AI use, for which a last invoice may follow. The walked one had none.
7. Mail about a trial that ends: "choose a plan". The page has no choice without `billing.self_service`. Older than this track, not changed.

**Longer than "at least 90 days":** no sentence of the end promises more; each names the server's day, exactly 90 days on in this walk (30 January to 30 April, 31 December to 31 March). Three older or dayless ones have no end:
- signup by an offer: "your workspace becomes read-only and later closes; your data is not deleted by that";
- mail "shut" for a debt: "Your data is kept.";
- `/billing` and the dialog when no day is known: "The data is kept and can be deleted later." Not seen in the walk.

## Fault repaired

The mails "ended" and "the subscription is over" told the reader to **choose** a new plan on the billing page. By default that page has no choice, only "Add payment"; page and shell already say "buy". Both mails now say "buy" / "bought" (`packages/server/src/emails/locales/en.json`).
- Test: `packages/server/test/billing/ended-notices.test.ts`, which quoted the old words. With the new words in the test and the old mail: 1 failed. With the repair: passes.
- Two lines at the end of `docs/DECISIONS.md`. No SQL changed, and none needs to.

No failure of the walk came from the app: the earlier red runs were wrong expectations or selectors of the new test and too few seats, each corrected in the test.

## Commands

| Command | Exit | Result |
|---|---|---|
| `pnpm test:e2e e2e/nonpayment.spec.ts e2e/plan-and-settings.spec.ts` | 0 | 4 passed, 130 s in all |
| `pnpm test:a11y` | 0 | 77 passed, 6 min 35 s in all |
| `pnpm test apps/client/test/billing-cancel.test.tsx apps/client/test/shell-ending.test.tsx` | 0 | 47 passed, 6 s |
| `pnpm test` of `ended-notices`, `ended-debt` and `cancel-dates` | 0 | 54 passed, 19 s |
| `node tools/verify.mjs --only typecheck` | 0 | ok in 60.4 s |
| `node tools/verify.mjs --only lint` | 0 | ok in 21.1 s |
| `node tools/verify.mjs --only check` | 0 | ok in 116.4 s |

The first command ran with `--reporter=list,json` added, for the times. Every server is stopped. Nothing was committed or pushed.
