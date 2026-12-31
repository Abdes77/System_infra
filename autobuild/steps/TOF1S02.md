# TOF1S02 · The terms on the signup page

Depends on: TOF1S01a (its report's closing block gives the final types). Requirements Q42.101 and Q42.102 of `autobuild/SPEC.md` (the page).

## Outcome

Before any button that confirms, whoever signs up reads what they get and what it costs: plan, price and total, days, card or not, what is left out, the limits, and what happens afterwards. If the terms change meanwhile, they see the new ones and decide again.

## NOT FROM BLOCKS

The signup is a hand-coded page that exists already. The reason (design section 5), to be repeated in the report: `NOT FROM BLOCKS: signup: it exists as a hand-coded page because it must work without a workspace; this step adds a section, not a page.` It is made of `offer-terms.tsx`, `@erp/ui` and `formatMoney`; no new block, no new page.

## How this step is worked

- **A "no" of a permission check is final for that action.** Do not try the same change through another tool or wording; report what was refused. Use Edit and Write for source files, never a script that writes source text. (`pnpm i18n:test-language`, which makes `ar-XB.json`, is the repository's own generator and is fine.)
- **Public repository:** no secret, no real address, nothing that explains how a limit could be passed, anywhere, commit messages included.
- **No offer is special.** The page shows what the server answers. No text, condition or number belongs to the 14-day trial or to a free version; those are values staff set and change.
- **No call to Stripe, no purchase, no key.** Component tests fake the API; browser tests use the stand-in.
- **Long runs detached**, output in `.tmp/`, no looking every few minutes. The whole `pnpm verify` is not run in this step, neither by you nor by the reviewer.
- **People are "they"**, in the texts of the page too.
- The checks in `autobuild/plan.json` are not yours to change, nor what they call.

## Read

- `docs/design/part-42.md` 4.1 and 5; the closing block of `autobuild/reports/TOF1S01a.md`
- `apps/client/src/views/signup/`: `signup.tsx` (whole), `offer-terms.tsx`, `trial-code.tsx`, `rules.ts`, `done.tsx:160-205`, `asked.ts`, `restored.ts` (the last, `signed-in-as.tsx` and `who.ts` exist though the spec does not name them)
- `apps/client/src/views/billing/plan-cards.tsx:1-80` (how a plan's price and description are written: `formatMoney` of `@erp/blocks`, currency in upper case, `billing:change.perMonth`), `apps/client/src/views/track-pages.ts`
- `packages/i18n/locales/en.json`, `billing.signup` (from about line 2382)
- `apps/client/test/signup-offer.test.tsx:1-130`, `signup-offer-link.test.tsx:1-80`, `access-problems.ts`
- `e2e/signup.spec.ts:15-110`, `e2e/plan-and-settings.spec.ts:78-110`, `e2e/a11y/client.spec.ts:38-55, 295-310` (what must keep working unchanged)

## Owns

- `apps/client/src/views/signup/**`; new keys under `billing.signup` in `packages/i18n/locales/en.json`, and `ar-XB.json` by `pnpm i18n:test-language`
- `apps/client/test/signup-terms.test.tsx` (new); the existing signup tests of `apps/client/test` and `e2e/pictures/tui08.shots.ts` only where their fake API must now answer `signup.terms` or where they assert a text this step changes on purpose
- Lines at the end of `docs/DECISIONS.md`

## Do not change

- The server, the contract, the browser tests, `@erp/ui`, `@erp/blocks`. A gap in the answer of `signup.terms` is `STATUS: BLOCKED`, not a guess on the page.

## Interfaces

- **The answer of `signup.terms`**, the same members as in the brief of S01a: `plan` `{ key, name, description }`; `offer` null or `{ id, days, cardRequired, featuresOff, limits: { seats, records }, title?, description?, kinds? }`; `seller?`; `price` null or `{ amount, currency, interval, tax }`; `seats`; `total`; `priceUnknown?`; `after` null or `{ kind, title? }`. `seen` is `{ offerId, days, amount, currency, interval, tax }`; the server lets `tax` be absent, this page always sends it.
- **Where:** in the workspace form, between the fields and its button. Asked on entering that form.
- **When asked again:** after the plan, code or seats changed and rested for about 600 ms, or at once when the field is left; never at every key, because a question with a code counts as a try. An answer that comes late for older input is dropped.
- **The button** acts only on terms that belong to what the form says now. While they are read it is not available and says so to a screen reader; with an error, or when a payment is needed and there is no price, it stays unavailable and the text says why.
- **`priceUnknown`** (only without a card): the page says that the price cannot be shown now and that nothing is charged; the button works.
- **A code that gives no offer** (a code in the form, `offer` null): the text `offerGone` stands beside the terms at once, not only after the button.
- **Shown:** plan name and description; for an offer its title and text when they come; days, or that it has no end when `days` is null; card or no card; each thing left out by its name; the limits on users and records; the price per user and period, the total for the seats with their number; the seller when it comes; what follows (`charged`, `read_only`; an unknown `kind` gets a general sentence). Under the total, unless `tax` is `inclusive`: that tax is added where it applies and that the payment page shows the final amount. No tax and no rate is named.
- **Names of what is left out:** catalog names for the eight features of the plan `standard` (`tools/seed/platform.mjs`), and one general text for any other. A key is never shown. The staff's descriptions of `FEATURES` are not loaded.
- **Seen:** `signup.start` gets `seen` from the terms on the screen, nulls included and with `tax` exactly as `terms` answered it in `price.tax` (null without a price), also when a code is sent again. On `terms_changed` the page reads the terms again, says that they changed, moves the focus there and waits for a new decision. It never sends by itself. `ISSUE_PROBLEMS`, which `refusalOfStart` reads, gets `seen:terms_changed`; from the step of the six-digit code (`resend`) the page goes back to the form and does the same.
- **After the answer of `start`:** `nextStepOf` is asked with `wanted !== '' || shown.offer !== null`, `shown` being the terms sent as `seen`. So an offer lost at the last moment, also one without a code, gives `offer-gone` and not the payment page. When `cardRequired` or `days` in the answer differ from the terms shown, the page says so and never leaves by itself. `seen` does not carry the card rule, nor limits and features: one `docs/DECISIONS.md` line says that those changed under the same id are not noticed until S06 gives every change a new id.
- **`/signup/done`** has a second confirming button. `trialRefused` now says that no trial starts, that payment begins today, and that the payment page shows the price before anything is paid.
- **The button's name:** `Continue to payment` when a payment page follows and no code was given (as today: five browser tests press it), `Continue` when a six-digit code follows or a code was given (as today).
- Refusals of `terms` use the texts of the same refusals of `start` (`ISSUE_PROBLEMS`, `issuesOf`).
- The step of the six-digit code keeps its texts `14 days free.` (from the answer, not typed) and "your workspace becomes read-only"; no text stands twice on one screen.
- `start` and `end`, tokens for colours, 360 px without sideways scrolling, 44 px controls, `aria-live` for new terms, a heading for the section.

## Done when

- `signup-terms.test.tsx` proves each: without an offer, with a card, without a card, no end, no price where one is needed, tax included and not, several seats, an unknown feature, an unknown `kind`; loading, error with "Try again", too many tries, `priceUnknown`, a code that gives no offer
- it proves that no confirming request can leave before terms are on the screen and that `seen` equals what is shown, `tax` being the `price.tax` of the answer for each of its three values and null without a price; a late older answer is dropped; no request per key; `terms_changed` shows the new terms, has the focus there and sends nothing, from the form and from the step of the six-digit code
- it proves the answers of `start` that differ: the offer lost with and without a code, another card rule, other days: the browser is never sent on by itself; and the new text of `trialRefused` on `/signup/done`
- it proves the page in the right-to-left test language, with the keyboard, and with `accessProblems` empty in each state
- the five browser files of the checks pass without a change to them, the existing component tests with only the changes named above; each change of an older test has its line in `docs/DECISIONS.md`
- no text stands outside the catalog, and `en.json` and `ar-XB.json` hold the same keys
- the page was looked at, at 360 px and desktop, in both directions; the pictures lie under `.tmp/`, not in the repository, and the report says what was seen
- every short command of this step in `autobuild/plan.json` exits 0; the gate runs the long ones
- the report `autobuild/reports/TOF1S02.md` holds the lines `NOT FROM BLOCKS: ...`, `Deploy: ...` and `## Closing block` with the names and `data-slot`s S04 can look for

## Out of scope

- `/billing`, the staff pages, a page of an offer's own, the walk in the browser (S04), a server change.
