STATUS: DONE

# TOF3S12 · Acceptance, documents and measurements

S01 to S11 are built, reviewed and joined. This report has the clauses and their tests, the searches, the walk, the
documents and the readings of the track's last tree. The required review of the whole diff is
`TOF3S12.review.md`; no must was found in it.

## The clauses and the tests that prove them

Every file named here was opened for this table and the tests were read; of four large page tests (`offer-price.test.tsx`, `tenant-price.test.tsx`, `billing-price.test.tsx`, parts of `trials-running.test.tsx`) the titles and a sample of the cases; of S11's page tests the titles. Short names of the folders: `db/` is
`packages/db/test/platform/`, `server/` is `packages/server/test/`, `staff/` is `packages/server-admin/test/`.

| Clause | Proven by (file: title) |
| --- | --- |
| Running trials with their last day, sorted, 5,000 in pages | `staff/trials/running.test.ts`: "exactly those that billing_state calls trialing, asked one by one"; "by last day, then company, also where a page ends among equal days and among trials without an end"; "a trial extended, bought, ended or closed between two pages neither repeats nor hides another". 5,000: reading `TOF3-KOF4` (`tools/kpi/plans-trials.mjs`) |
| An offer without an end is no running trial | `staff/trials/running.test.ts`: the first case (a case for it was added in this step) |
| Their page | `apps/admin/test/trials-running.test.tsx`: "loading, then one row: ..."; "days left by the calendar: ..."; "\"Show more\" goes on at the first new company, ..."; "both filters are read from it and asked for; ..." |
| Signups, workspaces, paying per offer; the same as the rows | `staff/trials/figures.test.ts`: "the numbers of this history, by version and for the offer"; "equals a count of the rows, one by one" |
| The page says how is counted | `apps/admin/test/trials.test.tsx` asks for the text `figuresHelp` |
| A version names a price of its plan, `price_id`, `4240`; never changed once published | `db/offer-price.test.ts`: "is a finished line of its plan, in use or not"; "never changes on a version that is not a draft: ..." |
| Terms and storing take it before the price in use; `signup_set_price` keeps its rule | `server/signup/offer-price.test.ts`: "with a card, a line %s, a %s offer"; "a client that sends nothing it saw gets the price of the offer too, with and without a card"; `db/plan-prices.test.ts`: "signup_set_price: a price in use of its plan, once; every refusal writes nothing" |
| Whoever comes by the offer is shown, stores and pays it; others do not | `server/signup/offer-price.test.ts`: "whoever comes without the offer is shown and pays the plan's price"; "the company pays the offer's price, though the plan's changed twice and the offer has a new version"; "a company that goes on: ..."; "a version that ends before its price is stored: terms_changed"; "no page at the offer's price; without the offer the visitor goes on at the plan's"; in the browser `e2e/offer-price.spec.ts`: "who comes by an offer pays its price, and everybody else the price of the plan" |
| Staff's save with a price and its refusals | `staff/trials/offer-price.test.ts`: "a line of the plan, never in use, in use or stopped: ..."; "another price is another version, none is one too; ..."; "each refusal at the field, and nothing is written"; "a plan that is still sold by its lookup key: that price is taken over first" |
| Admin `/trials`: an offer's price | `apps/admin/test/offer-price.test.tsx` (the field, the refusals, the list, the keyboard); `e2e/offer-price.spec.ts` |
| A price staff gave comes first | `db/price-for-one.test.ts`: "the one given, then that of its offer, then that of its signup; each says where it comes from" (under "the price a company without a subscription holds") |
| Another price of its plan, from the next period on | `server/billing/price-grant.test.ts`: "told first; the period that runs is not touched; the next one 14 days or more after the mail is billed at it, and every one after"; `server/billing/given-price.test.ts`: "is charged nothing else yet: ..."; reading `TOF3-KOF6` |
| Only a finished line of the present plan; one open per company; a change of plan ends it; taken back | `db/price-for-one.test.ts`: "only a finished line of the company's present plan, ..."; "one is open per company: ..."; "the row ends in that moment, whoever changes the plan, ..."; `staff/tenants/price.test.ts`: "each at its field, and nothing is written"; "the one before ends as replaced; the price it holds already takes the open one back; ..." |
| Over with its subscription, the company buys at the price of now | `server/billing/given-price.test.ts`: "that ends before the change: the price of now is shown and asked, never the one given" |
| The company is told by mail before; no mail, no change | `server/billing/price-grant.test.ts`: "a mail that fails: nothing changes at Stripe, one alert, and the 14 days count from the mail that went out"; "nobody has a mail address: ..."; "without a person responsible for payment each administrator is told, nobody else"; `db/price-for-one-sweep.test.ts`: "never before the company was told, lower or not"; "the first midnight (UTC) 14 days or more after the mail; ..."; `server/email/price-change.test.ts` |
| The log has who and why; the company's log has the change | `staff/tenants/price.test.ts`: "without a subscription: the company holds it from that moment, and the log has who, why and both prices"; `server/billing/price-grant.test.ts`: the first case above (the company's log, never the reason) |
| Who may give one | `staff/tenants/price.test.ts`: "a role with `tenants.read` alone reads and may not give; ..."; "support reads the same answer and may not give" |
| Admin, a customer: the price it holds, "Give another price" | `apps/admin/test/tenant-price.test.tsx` ("giving another price"); `staff/tenants/price.test.ts`: "says the price and where it comes from, in each of the five cases, as priceFor answers it" |
| `/billing` says it from the mail on | `server/billing/given-price.test.ts`: "a lower one: nothing before the mail, then from the next bill, ..."; "a higher one: ..."; `apps/client/test/billing-price.test.tsx` ("a price that is still to come") |
| A customer on an old price wants the new, lower one: staff | `staff/tenants/price.test.ts`: "with a subscription: kept, with the day from which it may count; what it holds stays"; `server/billing/price-grant.test.ts`: "just before a period ends the mail waits for the next one, ..." |
| An offer after a cancelled plan, with `workspace_end` | `db/offer-after-plan.test.ts`: "takes the offer: open, with what the offer gives, without an end and without a deletion"; "every column of both functions is what it was: %s"; "owes for the old one two years later: ..."; "an old one that was left behind is paid after all: ..."; `staff/lifecycle/offer-after-plan.test.ts`: "refuses the offer by name, and goes on"; "never finds a company on the offer, ..."; `server/billing/left-behind.test.ts`: "the end of the old subscription told again, twice: ..." |
| Who may take it, and each refusal | `server/billing/offer-after-plan.test.ts`: "each by its name: it runs, it is not over yet, it owes, another version, one the plan does not name"; "more people than it allows: ..."; "nobody but the billing user, and nobody without the feature" |
| `plans.next_family` | `staff/plans/next-offer.test.ts`: "is none at first; named, answered, read again and logged; taken off again"; "%s is refused: %s"; "left out, as an older page does: it stays; ..." |
| It holds the price the offer names, else the price of now | `db/offer-after-plan.test.ts`: "holds the price that the version names, after one that staff gave; ..."; `server/billing/offer-after-plan.test.ts`: "an offer with a price of its own: it is told that price and charged it, once" |
| The mails about the end name the offer | `server/billing/offer-after-plan.test.ts`: "%s names it, and is otherwise the mail of before"; "an offer that runs out before the day it could be taken from is not named" |
| A choice, never by itself; cancelled later, no falling back by itself | `server/billing/offer-after-plan.test.ts`: "it buys again: what is paid holds, by the price it was told; cancelled again, it is on no offer until it takes one"; `db/offer-after-plan.test.ts`: "buys again: the plan alone; cancels again: ..."; "a payment for an invoice of the old one opens nothing by itself" |
| The last place of an offer | `db/offer-places.test.ts`: "20 at once, with a card: exactly one holds it"; "two versions share their places: ..."; `server/signup/last-place.test.ts`: "one gets the page with the trial, the other is told before any page; ..."; "a plan that is not public, every place held: ..."; "%i places: the page before is ended, one place is held"; "a page that could not be made leaves no place held, ..."; "a place is held for as long as a page can be paid, and 30 minutes more"; reading `TOF3-KOF5` |
| An offer ended or a plan retired while a page is open: it can still be paid as shown | `server/signup/last-place.test.ts`: "%s while a page is open: it can still be paid, with what was shown" (two cases added in this step; the behaviour was there, so they were not red first) |
| Admin `/plans/$planKey`: "After a cancellation" | `apps/admin/test/plan-next-offer.test.tsx`: "nothing at first; those without an end and without a card, by title and code"; "chosen and saved, without a question, since nobody is moved; then the page says it"; "a named offer that cannot be taken now" (its cases); `apps/admin/test/tenant-billing.test.tsx`: "on an offer after its plan: which one and since when; ..." |
| Who cancels reads before confirming that they can go on afterwards | `apps/client/test/billing-after-plan.test.tsx`: "the question names the offer after all it says today, as things stand, with what it holds"; "without such an offer the question is the one of before, word for word"; `db/offer-after-end.test.ts`: "tenant_offer_after_end is what is told once the subscription is cancelled, else nothing" |
| The pages and the browser journey of the offer after a plan; `/billing` while cancelled shows the day | `e2e/offer-after-plan.spec.ts`: "a plan is cancelled, and the company goes on with the offer after it"; `apps/client/test/billing-after-plan.test.tsx`: "the offer and the day it can be taken from, and no button"; "beside buying again: what it holds, that it opens the workspace, and the day of the data" |
| Acceptance | this report |

**Gaps besides S11:** none that a small test did not close. That a payment Stripe tells of more than 30 minutes after
its page ended is honoured stands written (`docs/HUMAN_TODO.md` 1.TUI08-7) and is tried at the database's
functions only.

## Searches

The added lines of `git diff origin/main...HEAD` under `packages/*/src`, `apps/*/src`, `packages/db/migrations`
and `packages/i18n/locales` (91 files), each line with its file.

1. **No price shown or charged past `prices.ts`:** the search for
   `stripePriceId|unit_amount|price_data|line_items|priceObjectOf|updateSubscription\(|createCheckout\(`.
   Found: `server-admin/src/prices/offer-price.ts` (the check of a line, `checkLine`), `procedures/tenant-price.ts`
   (comparisons; what is held is `priceFor` and `shownPrice`) and `server/src/billing/price-grant.ts`, which puts on
   a subscription the line staff named by its id, read from its row; what is paid there is read by `shownPrice`. No
   procedure takes an amount. `billing.status.nextPrice` is the line of the open row (`tenant_price_next`).
2. **No seller, amount or offer's name:** `Vanyre|€|\$[0-9]+[.,][0-9]{2}|EUR|USD|CHF|GBP|start-free|'limited'|"limited"|amountMinor: *[0-9]`.
   Found: one comment in `emails/price-change.tsx` that shows the form of a sentence. `pnpm check` (`offer-names`): ok.
3. **No lookup key set or moved:** `lookup_key|lookupKey|lookup_keys`. Found: nothing. (The reads by lookup key that
   `billing/checkout.ts` and `events.ts` had are unchanged.)
4. **No feature key added:** `git diff origin/main...HEAD -- packages/config`: one file, `features.ts`, the
   description of `billing.offers`; `feature-keys.ts` is unchanged.

## The mail

"You pay nothing now" was not true of a company that still owes an old bill. The sentence is now "This change
charges you nothing. The new price counts from the day you buy."
Red first: packages/server/test/email/price-change.test.ts: "a company without a subscription: ...", the new sentence
was not there. The sentence asked for in `server/billing/price-grant.test.ts` changed with it.

## The walk

A temporary browser file against the stack with the stand-in (`pnpm test:e2e <file>`, exit 0), not kept as a
test. Screenshots in `.tmp/walk/`, at 360 px; nothing was wider than the window on any of them.

- Signup by an offer with a price, by Tab and Enter: 4.70 shown, asked on the payment page, paid (`01`, `02`).
- Staff give that company 3.00 on its billing tab, by the keyboard (`03` to `05`). The sweep had it told; the mail
  said "from your next bill" and `/billing` said the same (`06`). The next sweep changed the subscription; the bill
  at the end of the trial was 3.00.
- The billing user cancels on `/billing` by the keyboard (`08`, `09`). Staff name an offer for the plan with
  `plans.save`. Before the last day `billing.takeOffer` answers `has_subscription`. After it the workspace is shut
  (`10`), the call takes the offer, and `/billing` and the workspace are open (`11`, `12`).
- `07` is blank (taken before the page was drawn); `08` shows the price after the change.

## Documents

`docs/ARCHITECTURE.md` (the track's heading; the parts of S06 to S10 stand under it), `docs/RUNBOOK.md` ("Trials,
an offer's price and a company's price"), `docs/HUMAN_TODO.md` (1.TOF3-1, 5.TOF3-1), `docs/THREAT_MODEL.md` (the
row of TOF3S09), `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`. The SQL of the new runbook parts was run on a local
database; procedure names were used in the walk or read in the contract. The commands of 5.TOF3-1 are for Stripe's
test mode. The places of S11 were filled when it was joined (`97dc2ff80b`).

## What a release needs, and what is owed

Whole run: the closing run on GitHub on the head of pull request 384; its number is in the message to the chain session and in the pull request. Before it: 53243831312 (S06 to S10, one test over its 5 s) and 53256686747 (S01 to S11 at `97dc2ff80b`, every job green).
K4: exit 0, three times. 0 failed of 7,147 and of 6,497 requests; no job lost or run twice; the old browser session went on working. The answers take long on this machine (p50 22.5 s, the second time with nothing beside it), and so they do with `main` (`95b113c9f6`), measured on it right after: 0 failed of 6,438, p50 22.1 s. Once more on the last tree, with `6192`: 0 failed of 5,949, 1,786 events of jobs, 0 lost, 0 run twice, p50 15.2 s.
K5: exit 0. Signup 11.24 s, making the workspace 2.22 s of it, with other tests on the machine.
K6: exit 0. Navigation p95 105.6 ms; the shell 328.39 kB gzip (at most 350). A first try beside other tests (load 15 on 4 processors) ended with a page that had no content after 10 s; nothing was recorded of it.
KPIs: TOF3-KOF4 0.379 of the target, TOF3-KOF5 20 of 20, TOF3-KOF6 200 of 200 (`autobuild/kpi.json`); K4, K5, K6 above; KOF4, KOF5, KOF6, K1, K2: by the gate
Browser suite: GitHub's run on the pull request
Browser time: 37.5 s (S05 18.3 s, S11 16.7 s, S02 2.5 s; at most 50 s)
Deploy: `pnpm db:migrate` before the new servers and pages: the migrations `4240` to `4249`, `6190`, `6191` and `6192` of the platform and `6192` of each tenant database; no variable, no online step. On the hosted main databases `6192` changes nothing (another role owns them): the one statement of `docs/HUMAN_TODO.md` 3.1 as the owner role, per database; until then a statement can rarely take 1 to 3 s. S09 and S10 go out only together. No plan names an offer that follows until the servers and pages of S11 are out; once companies are on one, a step back to a server from before TOF3S09 needs the offers taken off the plans first.
Deleted files: `autobuild/specs/TOF3/SPEC.md` (the final one is in the archive), by the closing; the diff against main also has `autobuild/failed/TOF1S06a.patch` removed, by a commit of TOF1S10 that came with a join.

Not verified: Stripe itself (the stand-in only); a screen reader; right to left in this walk (the steps' own browser runs did it); the mail in a mail program; two servers of different age side by side; a step back (read, not run).

For the chain session: pull request text: "Staff see running trials and the figures of each offer; an offer can have a price of its own; staff can give one company another price, told by mail before anything changes; the last place of an offer goes to one person; after a cancelled plan a company can go on with an offer staff named. Nothing is switched on and no price was changed anywhere." `6190` to `6199` are taken. The column of the links in the list of offers belongs to TIP5, which was not in `main`.

## Closing block

- Changed in this step: `packages/server/src/emails/locales/en.json`; tests `server/email/price-change.test.ts`,
  `server/billing/price-grant.test.ts`, `server/signup/last-place.test.ts`, `staff/trials/running.test.ts`; the
  documents above; this report. No migration, no procedure, no frozen file.
