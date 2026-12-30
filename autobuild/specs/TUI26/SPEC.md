# Spec of track TUI26: a cancelled workspace ends on its last paid day and is kept 90 days

Part 59, after TUI08 (pull request 232). It builds two answers of the owner of 26 December 2026 that TUI08 left out:

- **C6-1** (board order 974), the customer cancels properly: "B but we might offer a version of the app that is very
  limited for free". B was: "close at period end: access stops completely on the last paid day, no read-only time".
- **Order 976**: how long the data of a cancelled and closed workspace is kept: "90 days". The older rule of 30 days for a
  closed account (`docs/REQUIREMENTS.md`, section 9) gives way for it; invoices keep their legal period.

Branch `claude/final-build-tui26`, started from TUI08's head before it is in `main`; the track itself lands after 232.
This is money and access to a workspace: the required independent review (`autobuild/COORDINATION.md`, section 13) reads
the whole change before the merge; the chain session starts it. This spec was written from TUI08's hand-over and is not
checked against the code: the planner does that first and names every line that is wrong.

## What is so today (TUI08's hand-over, "The owner's answers of 26 December")

- The last rule of `platform_api.billing_state` (migrations 0641, 0645) answers `active` with stage `ok` when a
  subscription has ended and nothing is owed: a customer who cancelled keeps the whole app for ever.
- Its readers: `packages/server/src/middleware/{tenant-state,runtime,context}.ts`, `billing/events.ts`,
  `procedures/billing.ts`, `jobs/billing-notice.ts`; `packages/server-admin/src/procedures/{tenants,overrides,trials,reopen}.ts`.
- 30 days: `DEFAULT_CLOSED_KEEP_DAYS` in `packages/server-admin/src/lifecycle/operations.ts`, the notice before the
  deletion, and texts.
- A cancellation to a day other than the period's end reads as paid (known limit of TUI08).

## Requirements

- **R1 The end.** A workspace whose own subscription ended because it was cancelled is shut from the end of what was paid: no
  read-only time, for the app, the API, the portal, jobs and the assistant alike, by the one stored state that all of them read. The day
  comes from Stripe's own end of the subscription, never from our clock's guess.
- **R2 Who it is not.** It touches no workspace that never had a subscription (staff's own, a trial), none that runs on
  another subscription that is paid, none with a date that staff set by hand (that date wins), and none that owes: a debt
  keeps the stages of non-payment. Each of these is a test.
- **R3 Before.** Who cancels reads the last day, and what happens then and 90 days later, before confirming; the page and the shell
  say it until that day. Taking the cancellation back before that day is one press and changes nothing else.
- **R4 After.** The billing user of a shut workspace still signs in and reaches `/billing` and the export of the data that a closed
  account has today; everybody else reads plain words. Buying again opens the workspace at once with everything in it, until the deletion.
- **R5 90 days.** The data of a workspace that was a paying customer and was closed or cancelled is kept 90 days from the
  last paid day or the closing, whichever is later, then deleted by the lifecycle that exists. A trial that ended without payment keeps its 30 days
  (REQUIREMENTS, section 7). The number is one value in one place, and a longer time that a tenant or staff chose stays. Nobody who
  waits for a deletion today is deleted earlier than they were told. The notice before the deletion names the right day.
- **R6 Staff.** The tenant page says "cancelled, open until <day>", "ended on <day>" and "deleted on <day>"; staff can give a later end
  through what exists (`overrides`), with its right and its audit row.
- **R7 Existing data.** Workspaces whose subscription ended before this lands are not shut by surprise: the release lists them (a query
  in `docs/RUNBOOK.md`) and they get their notice first. Say in the plan how, and let the default be the safe one.
- **R8 The free version** (orders 974, 975, 977) is NOT built here. One place decides what an ended workspace falls to, so that a free
  plan can take the place of shutting later. No feature key, plan or page for it now.
- **R9 Documents.** `docs/REQUIREMENTS.md` section 9 gets the owner's words with the date; DECISIONS, ARCHITECTURE, RUNBOOK and the
  texts that say 30 days follow. The owner's words are quoted, not rephrased.

## Rules

- Migrations are additive, platform numbers 5990 to 5999 (TUI08 has 5980 to 5989); look at every branch for a second change of
  `billing_state` before writing it, and start from the newest body.
- Events of Stripe keep every rule of the closed money review of TUI08: an end told late, twice or out of order never shuts a workspace
  that runs on another subscription. The model test `clock-model.test.ts` learns the new state; its table stays whole.
- No new settings table, no new block; existing pages and texts are extended. Nothing is charged for real and no live key is used.
- Acceptance: the walk of a customer who cancels, uses the last day, is shut the next, buys again and finds everything, and one who does
  not and is deleted after 90 days with one notice; in the browser and at the database, with the clock moved by the tests' own means.

## Size

About 5 steps: the state and its readers; the customer's pages and notices; the 90 days; staff's page and the list for the release;
acceptance and documents.
