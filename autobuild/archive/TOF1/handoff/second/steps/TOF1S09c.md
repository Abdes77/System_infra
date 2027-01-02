# TOF1S09c · `/billing` offers to go on

**Waits for `main`** with S09b: the first part of TUI26 and TOF2 up to its S09, which both change this page. Components are named, not lines; **this brief is checked again against the merged code before the step starts**. If the page has no way to cancel or no price beside the button, change nothing and report `STATUS: BLOCKED`.

Depends on: TOF1S09b. Requirements Q42.109, Q42.110 (the page).

## Outcome

A company on an offer without an end reads on `/billing` what it has and that nothing ends. The person who pays sees, before an offer ends and while the workspace is read-only, two ways on: a paid plan, or the next offer by its title, with what it holds and what changes. One press and one question later the workspace works again.

## How this step is worked

- **A command the permission check refuses stays refused.** It is not tried in another form or by another tool; the report names it. Source files are changed with Edit and Write, never by a script that writes source text.
- **The repository is public:** no secret, no person's address, and nowhere (code, tests, comments, report, commit message) an account of how a limit could be passed. Say what the function does and what a customer gains.
- **No offer is special:** no branch, name or number in code comes from the trial or the free version. Tests make their own offers.
- **Only the stand-in for Stripe.** Nothing is bought, no key is asked for.
- **Long commands run detached**, one after another, output in `.tmp/`, and are not looked at every few minutes. Neither the builder nor the reviewer runs a whole `pnpm verify`. The gate runs the tests of the packages this step touches and of those that use them. Your own runs are `pnpm test apps/client/ packages/i18n/`.
- **They/them** for people. The checks in `autobuild/plan.json` stay as they are; no limit is raised, no test weakened. Where a test of today must change because the behaviour asked for here differs, the report names the test and the sentence of the specification.

## Read

- `docs/design/part-42.md` 4.3, 4.5, 5; the closing block of S09b (`nextOffer`, the refusals)
- `apps/client/src/views/billing/{billing-page,trial,subscription,problems,end-state,end-dialog,read-only-banner,billing-alert}.tsx` (or `.ts`), and TOF2S09's `toPay` lines; `apps/client/src/views/signup/offer-terms.tsx` (how what an offer holds is said)
- `apps/client/test/{billing-page,billing-cancel,billing-change}.test.tsx`; `packages/i18n/locales/en.json` (`billing.*`)
- `apps/client/src/router.tsx` (what opens in a locked workspace), `apps/client/src/views/settings/members*`

## Owns

- `apps/client/src/views/billing/next-offer.tsx` (new), and in `billing-page.tsx`, `trial.tsx`, `problems.ts`, `read-only-banner.tsx`, `billing-alert.tsx` what shows it; `packages/i18n/locales/en.json` (`billing.*`), then `pnpm i18n:test-language`
- `apps/client/test/billing-next-offer.test.tsx` (new); in present tests only what the new text changes

## Do not change

- Contracts and server packages; what TUI26 built for cancelling and TOF2 for prices; the signup pages.

## Interfaces

- **`NextOffer`**, drawn when `status.nextOffer` is there: "Go on with <title>", its text, users, records, kinds, what it leaves out compared with now, "No end" or its days, no card, no price. Paying stays the main action; going on is the second.
- **The question** (`ConfirmDialog`) says what stays (everything stored) and what stops (adding above the numbers, changing other kinds), in at most four lines, and that a plan can be bought at any time.
- **`fits` false, or `SEAT_LIMIT`:** both numbers. Whoever may manage members sees the people **and, beside them, the open invitations** from `members.list`, which answers in a read-only workspace, and removes the one or withdraws the other here, by the parts the page of the members is made of; the count goes down as they do. Anyone else reads whom to ask. In a shut or closed workspace there is no next offer to take and nothing of this is drawn.
- **`offer_changed`:** the newest offer is read and shown, nothing is taken by itself. `has_subscription`, `payment_processing`: the page's texts of today. `not_open`, `no_offer`, `already_used`: one plain sentence each, that this offer cannot be taken, and the way to a paid plan.
- **After it:** `me.get`, the status, the plans and the configuration are read anew, the banner goes, the focus goes to the heading, and what happened is said by `role="status"`. The button is pressed once: a second press while it runs sends nothing.
- **On an offer without an end** (`state` `active`, not subscribed, no end): "You are on <title>. It has no end.", what it holds, and the way to a paid plan with its price (`toPay`). Not "paid up", not a trial.
- **Where the company is told that its record limit is reached** (the page of its use, and the alert on `/billing` where it has one): while the limit refuses and the company has an inbox, one sentence more: "New messages wait until there is room. None is lost." (chain E's session, 1 January 2027, from the join of TOF1S07; before the step, look whether the page already knows of the inbox's feature, and take the sentence into "Owns" with its file.)
- An older server without `nextOffer`: the page is as before.
- Report line: `NOT FROM BLOCKS: /billing: it exists as a hand-coded page because it must work in a closed workspace; this step adds a section, no page.`

## Done when

- `billing-next-offer.test.tsx`: running, last day, read-only, and an offer without an end; with and without a next offer; for the person who pays, a member and an administrator
- each refusal, with the focus where the person goes on, and nothing typed or chosen lost
- too many people: the numbers, the way to remove one, and then going on; the same when only an open invitation is too many and is withdrawn
- after taking it the page and the shell show the workspace open, without a reload
- one press, one call; an answer after another person signed in changes nothing for them
- 360 px without sideways scrolling, both directions, keyboard only, `accessProblems` finds nothing
- the present tests and browser files of `/billing` pass
- every text is in the catalogue and plain; only logical directions and design tokens (`pnpm check`)
- every short command of this step in `autobuild/plan.json` exits 0; the report `autobuild/reports/TOF1S09c.md` holds `Whole run: GitHub's run on the draft pull request, owed after the review of TOF1S09c`, `NOT FROM BLOCKS: `, `Deploy:` and `## Closing block`

## For the reviewer

You did not see the work. Read the page as someone whose trial ended yesterday: do they know what each button does, what it costs and what they lose? Is any number on it one the server did not give? Can they be left on a page with no way on?

## Out of scope

- The walk in a browser (S10), staff's view of a company on such an offer (TOF3).
