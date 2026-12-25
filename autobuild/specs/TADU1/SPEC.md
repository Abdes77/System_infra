# Spec of track TADU1: Advertising screens for the customer

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16; screens are
built now: section 23 and builder rule 16 of `autobuild/RULES.md`). This track builds the three
tenant screens of `docs/design/part-41.md` section 12 in the client app. Step ids: `TADU1S01` to
`TADU1S17`. Requirements: Q41.2401 to Q41.2413. KPIs: KAD49, KAD50. No migration, no new feature
key, no new permission. Branch: `claude/final-build-tadu1`. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`; `autobuild/COORDINATION.md`
wins over both, and `docs/REQUIREMENTS.md` over every document.

**The tracks TADU1 to TADU5 are the one home of every advertising screen:** TADU1 and TADU2 the
first part for customer and staff, TADU3 (forms, a lead's origin, Business Profile), TADU4 (rules,
planner) and TADU5 (leads, results, tests) what needs later tracks. No other track of part 41 builds
one, and no row goes into `autobuild/UI_DEFERRED.md`. TADM's planned step TADMS34 becomes TADU1S11
here (decided by the chain session, 25 December 2026); the chain session takes it out of TADM's plan
before this track starts, and S05 checks that it is gone.

**Needs:** TADS, TADY, TADM and TUI01 in `main`. Of TUI01 only its part A is used, the shared shell:
the registry, the lock with `/module/<key>`, pages by file and `MainAction`; nothing of its signing
in or account pages. If the shell lands under an archive name of its own, that name replaces TUI01
here and in the catalog. What is asked of the server stands under "Asked of the server". The steps
marked **[free]** need `main` alone.

The owner's words decide what the customer sees: "just setting a budget and advertising be done for
them by us, without even having to decide in which platforms to spend" (section 16), and "A customer
sees one card per automation: on or off, the budget, what was spent and what it brought, and the
stop switch. The list of what the AI did and why, with undo, is for the owner's staff" (section 23).

## Words

- **Card**: the one tile for advertising. **Page**: `/advertising` and the two pages below it.
- **Admin**: a member who holds `config.edit.workflows` **and** is in `tenantAdmins` at the moment
  of the call. **Holder**: a member with the grant only.
- **Need**: one thing we wait for from the customer; `needs` of `advertising.status`.
- **First charge**: what is paid when advertising starts: the days left of this month, with fewer
  than 10 days left also the next month (design 4.11).
- **Spending**: money that went to a platform. **Fee**: our percentage on it. **Tax**: on both.
- **[main]**: in `main` on 25 December 2026. **[plan X]**: only in that track's spec or on its
  branch. **Planned name**: agreed with the owning track, in no code yet; S05 confirms it. The
  merged code is the truth: a name that differs is used as merged and recorded in
  `docs/DECISIONS.md` ("TADU1: names that differ from the specs").

## Where the track starts

| What | Where | State |
| --- | --- | --- |
| `defineBlock`, `BlockRuntime` with optional members (`useMoney?`, `timeline?`), one hook per member | `packages/blocks/src/{contract,hooks}.ts`; filled in `packages/runtime/src/data/` | [main] |
| How a block is made, its gallery page and browser test | `docs/BLOCKS.md`; `docs/HOWTO.md`, "Add a block", "After adding or changing a block type" | [main] |
| Feature keys `advertising.core`, `advertising.managed` and the platforms' | `packages/config/src/features.ts` | [main] |
| `connections.create`, `.list`, `.remove`, `.oauth.start`, `.oauth.status`; page `/settings/connections` | `packages/server/src/procedures/connections.ts` | [main] |
| Money: `currencyDigits`, `convert.ts`; the workspace's money context | `packages/money/src/`; `useMoney` | [main] |
| Scan for accessibility in `en` and `ar-XB`; helpers `signIn`, `call`, `unique`, `withPlan` | `e2e/a11y/scan.ts`, `e2e/helpers.ts`, `e2e/plan.ts` | [main] |
| `registerShellEntries`, `soldApart`, `/module/<key>`, `shell.modules.locked`, `PageHeader`, `MainAction`, a page as one file in `apps/client/src/screens/` | `packages/server/src/shell/`, `packages/runtime/src/nav/` | [plan TUI01], on its branch |
| Tenant procedures `advertising.*` | `packages/api-contract/src/contract/advertising/core.ts` | [plan TADS] Q41.1185, step TADSS25c |
| `advertising.details.*`; the seven needs of managed accounts | `contract/advertising/managed.ts` | [plan TADM] Q41.1265, Q41.1260, Q41.1222 |
| Charges, `paymentUrl`, refunds | `packages/server/src/advertising/funds/` | [plan TADY] |

## Screens and procedures

Every tenant screen row of design section 12 and of the tables "Screens for later" of TADS, TADM,
TADR, TADG2, TADF2, TADT2 and TADL2 stands here; those of TADI and TADQ are in TADU3. "In main" is
25 December 2026. "A1" points to "Asked of the server".

| Screen | Procedure | Owning track | In main |
| --- | --- | --- | --- |
| Card, Advertise | `advertising.budget.get` | TADS Q41.1185 | no |
| Advertise, only while it runs | `advertising.budget.set` (spend, admin) | TADS, over TADY's `setBudget` | no |
| Advertise; newer terms | `advertising.start` (spend, admin) | TADS | no |
| Card, Advertise | `advertising.stop` (feature `core`, lock-exempt; `refundNow` admin) | TADS | no |
| Advertise: what an amount costs | planned `advertising.budget.quote` | TADS, by TADY's port; A1 | no |
| Advertise: the terms as text, the accepted version, the chosen platform | planned, beside `budget.get` and `status` | TADS; A2, A6 | no |
| Card, Results, Needs | `advertising.status` | TADS; provider of needs and states: TADM | no |
| Card, Results | `advertising.results` | TADS Q41.1186; leads TADI, customers TADC | no |
| Needs: pay | planned `openCharge` (admins only) | TADS, by TADY's port; A3 | no |
| Needs: connect an account you have | `connections.create`, `.oauth.start`, `.oauth.status`, `.list` | part of `main` | yes |
| Needs: connect an account you have | `advertising.accounts.discover`, `.connect`, `.identity` | TADS | no |
| Needs: disconnect | `advertising.accounts.disconnect`; planned list of connected accounts with `accountId` | TADS; A4 | no |
| Needs: complete your data | `advertising.details.get`, `.set` | TADM Q41.1265 | no |
| Needs: choose your Page, accept our request, link TikTok, verification, not possible | `advertising.status`, `advertising.accounts.identity`; planned "look again" (feature `advertising.managed`) | TADM, TADS; A5 | no |
| Needs: Google's lead form terms | `advertising.status` | TADG2 | no |
| Needs: something spends that is in no list; a budget cannot be read | `advertising.status` | TADT2, TADS (`budget_unknown`) | no |
| Needs: a campaign of yours stands in our campaign group | `advertising.status` | TADL2 | no |
| Needs: legal name shown in Europe | `advertising.details.get`, `.set` | TADF2, TADM | no |
| Connect: `platform_full` | error of `advertising.accounts.*` | TADR | no |

TADV's screen (the trigger "When something happens") belongs to the workflow editor, not here.

### Asked of the server

The chain session gave points 1 to 6 to TADS (contract types in its step 25a), TADY and TADM on 25
December 2026. They are plans, not code: **S05 confirms each name and shape against `main`**, and a
screen that lacks its answer is not built on a guess. No step of this track asks on the board again.

1. **The quote** (TADS `budget.quote`; the sum by TADY's port `FundsViewPort`): an amount in, the
   cost out, nothing charged or stored; for a start, a raise, a lower amount and a restart, with
   money left over taken off; the lowest amount; which part **we** collect and which the customer
   pays the platform itself (connected accounts); one rule with `budget.set`, equality tested. Until
   the port is filled it answers "not known yet". The tax is known when an invoice is final: until
   then the page says "plus tax, shown at payment". To TADY also: a card we saved is charged with no
   page in between, so that customer would see the tax only afterwards; `main` has a tax calculation
   of Stripe (`packages/server/src/adapters/tax-provider-stripe.ts`), which could answer it in the
   quote.
2. **The terms** (TADS): the paragraphs of the current version as language maps, LinkedIn's two
   texts among them, and the version this workspace accepted, or none.
3. **An open charge** (TADS `openCharge`, admins only; TADY's port): amount, state and `paymentUrl`
   after a reload.
4. **The connected accounts** with `accountId` (TADS), which `accounts.disconnect` needs.
5. **"Look again"** (TADM): a bounded procedure behind "I have done it", feature
   `advertising.managed`.
6. **The platform chosen at the start** (TADS), readable.
7. **The server is the guard, not this screen** (TADS, TADY): while the current terms are not
   accepted, or the state is `off`, nothing is charged, whatever is called. Today a customer who
   stopped and comes back has accepted once, so `budget.set` could charge before `start` answers
   `terms_changed`.
8. **A start that brings its amount** (TADS): `start` with the terms' version **and** the quoted
   amount, in one call: accept, store, collect. `start` answers `no_budget` today when nothing is
   stored, and Q41.2410 never stores before the terms are accepted. **The start of S08 waits for
   it.**
9. **State and stop in a read-only workspace.** In stage `restricted` with a `readonly_features`
   list, `applyReadOnly` (`packages/server/src/middleware/allowance.ts`, lines 63 to 70) takes
   `advertising.core` away, and with it `status`; `stop` is under `core` and stays. TADS: a
   lock-exempt read under `core` (state, campaigns still running). The owner of the read-only policy
   (part 6: that file, and TUI08's billing policies): agree that this read is never taken away.
   **S14's proof "the customer can always stop" is blocked until then, not passed.**
10. **A name and a link in a need** (TADS for the shape; TADM, TADG2, TADT2 fill them): the need is
    `{ code, platform }` today, while `budget_unknown` must name a campaign and other needs lead to
    a page. Optional campaign name and `https` address.

## Requirements

### What holds on every screen

**Q41.2401 One card, one page, nothing about how.** The customer never meets the words campaign, ad
group, bidding, audience or optimisation as a choice. No screen lists what the AI did, or offers to
undo it (section 23). No screen shows a policy, a mode, a guard's sum, an alarm, a staff note or a
word about another customer.

**Q41.2402 Data by one door.** Blocks get data only through the hooks of `@erp/blocks` (`CLAUDE.md`,
"Code"). `BlockRuntime` gets one optional member `advertising?`, with the hook `useAdvertising()`,
null when the runtime has no client for it; `@erp/runtime` fills it. The pages use the same hook, so
no second fetch layer exists. No file of the client calls an advertising platform; a sign-in or
payment opens the address the server gave. A block may import only what
`packages/blocks/test/standard.test.ts` allows; money goes through `useMoney`. No `eval`, no dynamic
import from data.

**Q41.2403 Four states and more.** Every view has loading, empty, error and no-permission states
(rule 16), and offline as the app shows it elsewhere. A figure the server answers as null, or a row
with `known: false`, reads "not known yet", never 0. A refused call shows the sentence of its code
beside the field it concerns; an unknown code shows one general sentence and the request id. A
platform's raw message is never shown.

**Q41.2404 Look.** The design is `autobuild/designs/vanyre/`: `BRIEF.md` first, then the mock-ups
Components, ShellDesktop, BlockOverview (card), BlockForm (Advertise), BlockDetail (Results and
Needs). Only parts of `@erp/ui`, tokens and existing blocks; nothing new is invented for one screen.
Amber (`signal`) marks what the AI made and nothing else. Logical directions; built-in text from the
catalog, namespace `advertising`; block labels as language maps. Money from minor units with its
currency code by the app's formatter; two currencies are never added; times in the user's zone, days
in the zone the row names.

**Q41.2405 Reach.** Phone width of 360 pixels without sideways scrolling, keyboard alone, screen
reader (a change of state is announced once, a dialog returns the focus), `ar-XB`, light and dark.
Each step with a screen adds it to the track's scan file and runs that file.

### Who sees what

**Q41.2406 The entry.** Advertising registers itself in the handler file of the module, as TUI01
says: menu, route `/advertising`, feature `advertising.core`, right `config.edit.workflows`, icon
from the list, `soldApart` with a text that says what it does and that the price is a percentage of
what is spent. No `number`: it is counted on the server at every start of the app, and the needs
come from several providers. The first need stands on the card, and TADS sends the notification. The
shell itself is not changed.

**Q41.2407 Hidden or locked.** `shell.modules.locked` is `show` or `hide`. A workspace without
`advertising.core` sees a lock only with `show` **and** when a public plan contains the key; it then
opens `/module/advertising`. Else nothing is there. Both are tested, because "hidden or locked is a
thing to test" (sections 17 and 23): the test puts the key into a plan that
`platform_api.plans_public()` answers, moves the workspace to another plan with `withPlan`, and
cleans both. The card is absent in both. The server answers every call by itself; what is hidden is
comfort.

**Q41.2408 Three people, and stopping.** Without the grant: no entry, and the no-permission state by
address. A holder sees everything and may stop, and reads "An admin of your workspace can change
this" where an admin acts. An admin does everything. A member who lost the right a second ago gets
the server's refusal as the no-permission state, and what they typed stays.

**The customer can always stop** (section 16, "at any moment"). `/advertising` opens for every
signed-in member (`access: 'member'` of TUI01's pages by file) and decides by itself: with the key,
the page; without it but with ads still running or stopping (point 9), only the state, one sentence
and the stop; without either, the module page when there is a lock, else "Page not found". Tested in
a workspace in `restricted` without a list, with a list, and with the key taken away while ads run.
The other files of `screens/` export `entry` with the key of the entry, else they open for nobody.

### Card

**Q41.2409 The card.** `/advertising` shows it first, whatever the state (`off`, `on`, paused, needs
something), with "Advertise" or "Change" below it: so every customer with the module sees one card,
with nothing placed by anybody. The same card is the block `advertising` for any page. From top to
bottom: name and state (`off`, `starting`, `on`, `stopping`, and "paused" with the reason of
`pausedBecause`); the monthly budget; spent this month with the fee apart; what it brought: leads
and customers; the first need, as one line that opens it; and the switch. On means the page
Advertise, because money needs the terms; off means the stop dialog. "Off" shows one sentence and
the button "Advertise". The frame is `AutomationCard`, which knows nothing of advertising, so that
lead finding (part 39) and other automations use the same card. Its input is texts, amounts, a state
and two actions. The block's settings: a title (language map) and whether the figures are shown; its
feature `advertising.core`.

### Advertise

**Q41.2410 One amount, one button.** In this order: the amount for a month, in the currency of the
quote; what it costs; the terms, every paragraph in order; one button "Advertise". Rules:

- **The cost** is the answer of the quote and nothing else: spending, fee with its percentage, tax,
  total, the months it pays for, a normal month. Tax not known: "plus tax, shown at payment". A cost
  "not known yet": the button is off and says so. It is asked 400 ms after the last key; an older
  answer never replaces a newer one. The browser computes no fee and no tax.
- **Connected accounts.** What the customer pays the platform itself stands apart from what we
  collect. With only a connected account the page says "The platform bills you; we collect nothing
  for it" and shows no first charge.
- Agreeing is the button: the sentence beside it names the terms, and the version sent is the one
  shown. `terms_changed` shows the new text and asks again.
- **The rule of the first cent:** the page calls nothing that can charge before the terms of the
  current version are accepted **and** the quote for exactly this amount was shown. So a start and a
  restart are one call of `start` with version and amount (point 8), and `budget.set` is called only
  while advertising runs under the current terms. A test records the calls of every path: first
  start; stopped and back; stopped, terms changed, and back; a raise with newer terms waiting.
- The page never writes "nothing was paid" from the order of its calls: after a refusal or a lost
  answer it reads the state and `openCharge`, and says what they say. A double click sends once.
- With a `paymentUrl` the page opens it in the same tab and, on return, reads `status` until the
  money arrived; it says "Waiting for your payment", never "Paid" by itself.
- Every code has a sentence: `ceiling` with the amount, `below_minimum` with the lowest amount,
  `fee_not_set`, `terms_not_ready` and `stopped_by_staff` ("We have to finish something first"),
  `currency`, `no_customer` with the way to billing.
- **"Only on one platform"** (for example only on Facebook) is a closed line below the terms.
  Opened, it offers "Wherever it works best" (chosen) and the platforms of `status`, one of them,
  for example Facebook and Instagram. No text anywhere asks for a platform, and the button works
  without opening it.

**Q41.2411 Changing and stopping.** A lower amount holds at once and says that the rest is carried
over. A higher one shows the quote of the additional charge first and holds only when paid. Newer
terms while it runs are shown with their own button, which calls `start` and changes nothing else; a
raise waits until they are accepted. Stop asks once:
what stops, that ads end within minutes and that a few late clicks may still be counted, and what
happens to the rest: it is paid back by itself after 30 days, or now if an admin ticks "Pay it back
now" (settled after 7 days, TADY). After it the card reads "Stopping" with the number of ads still
to pause until the state is `off`; it never reads "off" earlier.

### Results

**Q41.2412 What it cost and what it brought.** Page `/advertising/results`: this month, last month,
or own days (at most 400, and not older than the server keeps; `DAYS_NOT_KEPT` names the first day);
by platform, day or ad. Spending, fee, leads, customers, cost of each. Views and clicks are shown
per platform and never added over platforms. It says where it runs (the five states of
`status.platforms` in words), why it is paused, how far the figures reach (`figuresThrough`) and who
counted the leads (`leadsFrom`). `customersKnown: false` shows "not known yet". The table has a
caption and headers; a chart, if the list block's parts have one, has the table beside it.

### We need something

**Q41.2413 One thing at a time.** Page `/advertising/needs`: the most urgent need first, as
`status.needs` orders them, the others as a count. Taken from TADMS34:

- "Complete your data (already filled in as far as known, each value with its source; the
  five address members are sent together); choose your Page; accept our request; link your TikTok
  account. The last two are steps at the platform: a link, what to press there, and 'I have done
  it', which asks for a look and promises no time."
- "A value that Google can never change (zone, currency) is said so before it is saved.
  `laterOnly` is said in plain words."
- "Only an admin can act; another member with the read right sees the state and who can act. Never a
  trade number, a staff note, or anything about another customer."
- "The names of missing members are those of `members.ts`; every one has a label, tested against the
  list."

Added: pay, with the page of `openCharge`; without that answer the sentence says that the invoice
was sent to the billing address, and no call is made that could charge; connect an account you have:
sign in, choose the account, choose its Page (`account_in_use`, `not_usable`, `currency_unknown`,
`feature_off`, `platform_full` each with a sentence); disconnect with a question that says ads of
ours stop first. One table holds a sentence and a way for **each** code of a need, with `platform`
null too; a test compares it with the codes the merged tracks register, and a code nobody knows
shows the platform and a general sentence. Links that are the same for every customer (the
platforms' own pages) are constants of this table; a link or campaign name of the need itself (point
10) is used when it is there, and the sentence is whole without it. Nothing needed: the page says so
and shows how far each platform is.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KAD49 steps to advertising | an admin with a saved card and complete data: one amount and one press from `/advertising` to `starting`; no platform asked | `pnpm test:e2e e2e/advertising.spec.ts` counts the actions |
| KAD50 nothing unsaid | each code of a need, a state and an error in the merged contracts has a text in the catalog and a case in the tests: 100 % | `pnpm test packages/blocks/test/advertising` |

KAD49 counts one press because the terms stand beside the button. K6 (first load) must not grow by
more than the entry: the views are loaded lazily; `pnpm bundle:report`.

## What changes for people using the app

An admin with the module gets the menu entry "Advertising" and a card for pages. Nobody else sees a
change. The feature key stays off until staff give it to a plan.

## Requests to TUI01 (written on the board, not built here)

1. Part A of its branch in `main`: registry, lock, module page, pages by file with `access` and
   `entry`, `PageHeader`, `MainAction`. This is the need.
2. A wish, not a need: the Today page may hold the card, a place for a block that is absent without
   its feature and leaves no gap (its step S06 is open; the chain session hands this over now).
3. A wish: a way to `/advertising` in the notice of a read-only workspace, while ads still run.

Nothing in the frame, the navigation or the Today page is touched by this track.

## Frozen clauses changed

None expected. `BlockRuntime` stands in `hooks.ts` and grows by an optional member. If a frozen list
must grow, follow `docs/HOWTO.md`, "How to change a frozen contract", with a line in
`docs/DECISIONS.md` and an independent review.

## Files

| File | What | Shared with |
| --- | --- | --- |
| `packages/blocks/src/automation-card/` | `AutomationCard` and its types | part 39 later |
| `packages/blocks/src/blocks/advertising/` | block `advertising` (the card), views `advertise`, `results`, `needs`, pure helpers | none |
| `packages/blocks/src/{standard,index,hooks}.ts` | added lines, both sides kept | every block track; `hooks.ts` also TUI02 |
| `packages/runtime/src/data/advertising.ts` and its line where the runtime is made | the member `advertising` | part 47 |
| `apps/client/src/screens/advertising.tsx`, `advertising.results.tsx`, `advertising.needs.tsx` | thin pages; the first `access: 'member'`, the others `entry` | none |
| `packages/server/src/procedures/advertising/core.ts` | one call of `registerShellEntries`; no other line of the server | TADS |
| `packages/i18n/locales/en.json`, `ar-XB.json` (made by its command) | namespace `advertising` | TADU2 uses `admin` |
| `packages/server/src/ai/block-catalogue.json` | by `pnpm ai:catalogue` | every block track |
| `packages/blocks/test/advertising/`, `packages/runtime/test/`, `apps/client/test/advertising/` | tests | none |
| `e2e/advertising.spec.ts`, `e2e/a11y/advertising.spec.ts`, `e2e/fixtures/gallery/advertising.json`, `e2e/advertising-stand-in.ts` | the one browser file, the one scan file | TADU3 adds its cases |

Every address and file name says `advertising`, never `ads`: ad blockers hide the other
(`autobuild/specs/part-41/NOTES.md` section 6).

## Out of scope

- Every staff screen (TADU2, TADU4, TADU5); forms, a lead's origin, the Business Profile (TADU3).
  Messages to the customer (TADS's notifications).
- Any new procedure, rule or right; the shell; the workflow editor; the public report page (TADV).
- Choosing or changing ads, texts, audiences, days; a chat about advertising.
- The card of lead finding (part 39). A change to `templates/crm`.
- For `docs/HUMAN_TODO.md`: nothing new. The lawyer's check of the terms is 41-11 and holds the
  start in production (`ADVERTISING_TERMS_READY`); this track adds only that the terms can now be
  read on the page, and where.

## Decisions taken by default

1. **One amount for a month,** not a day: the owner says budget, and TADY collects by the month.
2. **No start without the costs shown.** Better a track that waits for the quote than a customer
   whose saved card is charged a sum they never saw.
3. **The switch does not start by itself.** "On" leads to the page with costs and terms.
4. **Every holder can stop, only an admin can start:** TADS decided it; stopping must be easy.
5. **The card is a block and the page is a page.** A company can place the card where it wants, and
   the page stands without any configuration.
6. **Rows of ads show our own ad's first line only,** by the label of `results`; no editing.
7. **A blocked proof stays blocked.** S08's start (points 1, 2, 7, 8) and S14's stop (point 9) are
   not passed by a stand-in. A track with a blocked step is not finished: the chain session is told
   at S05, not at the end.
8. **"Paused" is not a state of its own** but `on` with a reason, as the server answers it.

**Screens for later:** none.

## Rules for the steps

- **Read:** `CLAUDE.md`, this spec, `docs/BLOCKS.md`, rule 16 of `autobuild/RULES.md`,
  `autobuild/designs/vanyre/BRIEF.md` and the mock-ups the step names.
- **Models** (`autobuild/COORDINATION.md` section 13). *Sonnet, medium*: one package, tests named.
  *Opus, high*: across packages, or failed once. *Every review: Opus, high, by an agent that did not
  see the work.* *Fable, high*: only TADU1S15. Above 70 % of the week's use it runs on Opus, gets
  its line in `autobuild/FABLE_OWED.md` and is done again after the reset.
- **Gates.** Its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only
  check`; the report has `Verify: exit 0`. One full `pnpm verify` at acceptance. Database first:
  `pg_ctlcluster 16 main start`. Never `playwright install`; stop every server you start.
- A step has at most about 770 lines of code and tests. The report of a step with a screen has the
  lines `Rule 14:`, `Provides:`, `Pictures:` (each state, desktop and phone, light and dark, looked
  at by the builder) and `For TUI01:`.
- **The stand-in** answers `advertising.*` in the browser (`page.route`) from the fixtures. From
  TADU1S06 on each fixture is parsed with the contract's schemas, so a stand-in cannot drift. The
  flows of TADU1S12 run on the real server with TADS's simulated platforms and a fake of
  Stripe like those in the tests of `packages/server`. No test calls a platform or Stripe.
- A screen that lacks a procedure says so in its report and stops; it never adds server logic.
- **Browser time.** Last readings: `test:e2e` 2,089.5 s of its limit of 2,400 s, `test:a11y` 376.8 s
  of 566 s (`docs/acceptance/suites.json`, 23 December 2026), and no limit is raised
  (`autobuild/CHAIN.md`, "Browser suite at its limit"). `test:e2e` runs the scan files too
  (`playwright.config.ts`), so both count there. So this track has **one** browser file and **one**
  scan file, each step adds its cases there (`-g` runs them alone), states are proven in component
  tests, and the browser sees one flow per screen. Aim: at most 45 s for the flows and 30 s for the
  scans. Each report has `Browser seconds:` before and after. If the whole does not fit the limit,
  the step says "does not fit" with the seconds, and the chain session decides.
- No weaker test or check. A new browser test raises the floor: `node tools/accept/run.mjs --floor
  --raise`.

## Step outline

`B` is `pnpm test packages/blocks/test/advertising packages/blocks/test/standard.test.ts`; `E "x"`
is `pnpm test:e2e e2e/advertising.spec.ts -g "x"`; `A` is
`pnpm test:e2e e2e/a11y/advertising.spec.ts` (`test:a11y` with a file still runs every scan).

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADU1S01 | [free] Cases and texts first | test | Fixtures of 45 answers (each state, need, error, null, two currencies, JPY and KWD; quotes for start, raise, lower, restart, only connected, tax unknown) with what the screen must read; catalog texts. `B` (reader of the cases), `pnpm i18n:test-language`, `node tools/verify.mjs --only check` | Opus high | Opus high | Q41.2403, 2410, 2413; KAD50 |
| TADU1S02 | [free] The card as a block | build | `automation-card/`; block `advertising` whole (settings, definition, `Component`, line in `standard.ts`, catalogue, gallery page), the hook `useAdvertising` with its types, drawn from fixtures; without the member it says "not available here". `B`, `pnpm ai:catalogue`, `node tools/verify.mjs --only check` | Opus high | Opus high | Q41.2401, 2402, 2409 |
| TADU1S03 | [free] Advertise, drawn | build | Form, cost, terms, "only on one platform", stop dialog; every code beside its field; late answers; the recorded order of calls. No data. `B` | Sonnet medium | Opus high | Q41.2410, 2411 |
| TADU1S04 | [free] Results and needs, drawn | build | Table, days, states in words; the frame "one thing at a time" with its code table. `B` | Sonnet medium | Opus high | Q41.2412, 2413 |
| TADU1S05 | Check what was merged | docs | Names, codes and shapes of TADS, TADY, TADM and the shell against this spec; each of the ten points: there, other name, or missing (then the chain session is told the same day); TADMS34 gone from TADM's plan; `docs/DECISIONS.md`. `node tools/verify.mjs --only check` | Sonnet medium | Opus high | Asked of the server |
| TADU1S06 | The data behind the hook | build | `packages/runtime/src/data/advertising.ts`, the stand-in, fixtures parsed by the contract. `B`, `pnpm test packages/runtime`, `E "card"`, `A` | Opus high | Opus high | Q41.2402, 2409 |
| TADU1S07 | Entry, pages, lock | build | The entry, the three pages, the three people, hidden and locked with a public plan, typed addresses. `pnpm test packages/server/test/shell apps/client/test`, `E "access"`, `A` | Opus high | Opus high (who sees what) | Q41.2406 to 2408 |
| TADU1S08 | Advertise, connected | build | Quote, terms, start, payment and return, change, newer terms, stop; stopped, terms changed, starts again. Waits for points 1, 2, 7 and 8. `B`, `E "advertise"`, `A` | Opus high | Opus high (money) | Q41.2410, 2411; KAD49 |
| TADU1S09 | Results, connected | build | The three views against `advertising.results`, days, currencies. `B`, `E "results"`, `A` | Sonnet medium | Opus high (money) | Q41.2412 |
| TADU1S10 | Needs: pay, connect, disconnect | build | `openCharge`, sign-in and return, account, Page, every refusal, leaving. `B`, `E "connect"`, `A` | Opus high | Opus high (money) | Q41.2413 |
| TADU1S11 | Needs of managed accounts (from TADMS34) | build | See below the table. `B`, `pnpm test apps/client/test`, `E "need"`, `A` | Opus high | Opus high (who may act) | Q41.2413; Q41.1265, 1215, 1232 of TADM |
| TADU1S12 | The whole on the real server; reach | test | From off to on, a need, results, stop, on the simulated platforms; every page and dialog in `en` and `ar-XB`; 360 pixels; keyboard alone; the seconds. `E "whole"`, whole `pnpm test:a11y`, `pnpm bundle:report` | Opus high | Opus high | Q41.2404, 2405; KAD49 |
| TADU1S13 | Break it | harden | By an agent that did not see the work: two tabs, back button, double click, lost answer, right taken away meanwhile, newer terms while typing, hostile names and links, a need nobody knows; faults fixed at the cause with a test. `B`, whole `e2e/advertising.spec.ts` | Opus high | Opus high | all |
| TADU1S14 | The customer can always stop | test | The three cases of Q41.2408 on the real server, from the address to `off`. **Blocked until point 9 is in `main`; never passed by a stand-in.** `E "always stop"` | Opus high | Opus high | Q41.2408 |
| TADU1S15 | **Review: who sees what, and the button that spends** | review | Each person of Q41.2408 on each screen and call; locked and hidden; what the page says against what is charged, for a customer who comes back too; nothing of staff or another customer in an answer shown | Fable high | none | Q41.2401, 2406 to 2411 |
| TADU1S16 | Repairs of the review | build | Each finding at its cause, with a test that failed before. `B`, the browser cases touched, `A` | Opus high | Opus high | what the review found |
| TADU1S17 | Documents, licences and acceptance | accept | `docs/ARCHITECTURE.md`, `docs/BLOCKS.md` (the card frame), `docs/HOWTO.md` ("Give an automation its card"), `docs/BUILD_REPORT.md`; `THIRD_PARTY.md` if anything was copied; `pnpm check:licences`; full `pnpm verify`; `pnpm accept:run --only verify,check:selftest --strict`; `pnpm test:e2e`, `pnpm test:a11y`, with the added seconds; KPIs | Opus high | Opus high | all |

**TADU1S11 in full.** Source: TADM's step TADMS34, `autobuild/steps/TADMS34.md` at commit
`7b2c16c14`, taken over word for word where it fits; its shared rules are section 4 of
`autobuild/steps/TADM-contract.md` there.

- *Outcome.* "An admin of a customer sees the one thing we need next for the advertising accounts,
  does it in a minute, and is told what happens after; when nothing is needed, the screen says so
  and shows how far each platform is."
- *Read.* `packages/api-contract/src/contract/advertising/managed.ts` (TADMS11b), the identity
  procedure and `advertising.status` as TADS and TADMS16a left them;
  `packages/server/src/advertising/managed/{tasks,members}.ts`; `apps/client/src/views/settings/` as
  the pattern.
- *Owns.* `packages/blocks/src/blocks/advertising/**`, added texts of `packages/i18n/**`, the added
  section of `docs/BLOCKS.md`, its cases in the track's browser file,
  `packages/blocks/test/advertising/**` and new files of `apps/client/test/**`. Its scan goes into
  `e2e/a11y/advertising.spec.ts`, not into a file of its own.
- *Settled.* The four points quoted in Q41.2413.
- *Done when.* "with the simulated platforms: each of the four needs,
  from the task to its end; nothing needed; a member who may not act; the feature off; a refused
  value next to its field"; the browser test and `pnpm test:a11y` pass; pictures as above.
- *Out of scope.* The overview, budget and stop switch (S06, S08); paying (S10). Sending the
  customer a message.
- *Review.* "Use it as an admin, as a member without the right and as an admin of another tenant, on
  a phone width, with the keyboard only."
- *Changed against the brief.* `verification`, `not_possible` and `platform_not_possible` are shown
  too, as sentences with what happens next; the commands `tadm-checks.mjs` are TADM's and become the
  gates of this spec; the brief's own browser file becomes cases of the one file (browser time); "I
  have done it" calls the planned "look again" (point 5), and without it reads `advertising.status`
  again and says that we look by ourselves.

**Order and needs.** S01, then S02; S03 and S04 after it, side by side. S05 needs TADS, TADY, TADM
and the shell in `main`. S06 after S05, S07 after S06. S09 and S11 run right after S07, so that a
missing quote holds only S08, S10 and what follows; S08 after S07, S10 after S08. S12 after S08 to
S11; S13, S15 and S16 in order; S14 when point 9 is in `main`, and it holds up S17 only. At most two
agents at a time.

**Free steps, with `main` alone:** S01 to S04. **Number of steps:** 17.

**Deploy:** nothing to run, no variable. The screens appear when `advertising.core` is given to a
plan or a tenant; the lock follows `shell.modules.locked`.
