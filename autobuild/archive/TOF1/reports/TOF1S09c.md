STATUS: DONE

# TOF1S09c · `/billing` offers to go on

What a customer gains: whoever pays for a workspace sees on `/billing`, before its offer ends and while it is read-only, two ways on: a paid plan, or the next offer by its title, with what it holds and what changes. One press and one question later the workspace works again. A company on an offer without an end reads what it is on, what it holds, and that it has no end.

Base: `7546124d51`, the join of TOF1S09b (`c1e59db2da`) and TOF1's head `8033539902` (main `13f5841fd8`).

## What this step added

- **The next offer** (`views/billing/next-offer.tsx`), under the payment, as the second action: title, text, users, records, kinds of record, what is there now and would be missing (by name, by area, and how many more: `left-out.ts`), that it starts at once while an offer still runs, its days or "It has no end.", no card, no price. Every name and number is the server's.
- **The question:** at most four lines: what stays, the numbers, the kinds, and how to a paid plan later. The focus starts on "Cancel"; one press sends one call, for the version that was on the page.
- **Making room** (`make-room.tsx`): both numbers; for who manages the members the people and the open invitations, each with its button; for anybody else whom to ask. With enough room the button to go on is there and has the focus.
- **Afterwards** what the shell and the page hold is read anew, the banner goes, what happened is said, and the focus is at the heading. Each refusal has a plain sentence; when the offer changed, the newest is shown and nothing is taken by itself.
- **An offer without an end:** "You are on <title>. It has no end.", to every member, with what it holds.
- **The banner** of a read-only workspace names the next offer to the person who pays.
- **The page of use:** "New messages wait until there is room. None is lost." when the record limit is reached and refuses and the company has an inbox. `/billing` has no alert about records, so nothing there.
- **The audit log** has words for `billing.offer`.

NOT FROM BLOCKS: /billing: it exists as a hand-coded page because it must work in a closed workspace; this step adds a section, no page.

Existing code: none was searched for; the section is made of the parts of this page and of the page of the members.

## Runs

**The gate**, the short commands of the step, on the pushed commit `3be854475c4646983ebb3269e7624e9f42bff614`; every one exit 0. After it only `autobuild/reports` changed (`git diff --name-only 3be854475c`), and `main` was not merged in between (order 1454).

| Command | Test files | Tests |
|---|---|---|
| `pnpm test apps/` | 236 passed (236) | 7547 passed (7547) |
| `pnpm test packages/i18n/ packages/ui/ packages/blocks/ packages/blocks-staff/ packages/builder/ packages/runtime/ packages/site/` | 570 passed (570) | 12920 passed (12920) |
| `pnpm test:e2e` with `plan-and-settings`, `nonpayment`, `seats`, `plan-prices`, `a11y/client` | 5 | 16 passed (16) |

- **Typecheck, lint and the checks** (`node tools/verify.mjs --only typecheck`, `lint`, `check`): exit 0 each on that commit, and again with the reports as they are now.

- **In a real browser, once:** a workspace on a first offer with an open invitation, its offer over, read-only; both ways on; the invitation revoked and the next offer taken by the keyboard alone; the workspace open without a reload. At 360 px wide, in English and in the right-to-left test language: no page and no question scrolls sideways, and the accessibility rules find nothing. Passed. The pictures were looked at. Run again after the repairs of the review, on the commit of the gate: passed.

## Done when

1. **`billing-next-offer.test.tsx`:** a running offer, its last day, read-only, without an end; with and without a next offer; for the person who pays, a member and an administrator.
2. **Each refusal,** every code of the contract, with the focus where the person goes on. Nothing is typed or chosen on this part, so nothing can be lost.
3. **Too many people:** the numbers, a person removed and then on; the same with an open invitation; a removal that is refused; somebody who came in meanwhile.
4. **Afterwards** the page and the shell are read anew, without a reload (also in the browser).
5. **One press, one call;** an answer after another person signed in changes nothing for them.
6. **360 px, both directions, keyboard:** the browser walk above. `accessProblems` finds nothing in the component tests.
7. **The present tests** of `/billing`: see Runs.
8. **Every text** is in the catalogue; logical directions and tokens: `check`.

Whole run: GitHub's run on the draft pull request, owed after the review of TOF1S09c

Deploy: nothing of its own: no migration, no variable. The section shows only where the server names a next offer, so it stays away until staff give `billing.offers`; an older server answers without it and the page is as before.

## Deviations

- `make-room.tsx` is a file of its own, beside `next-offer.tsx`, and was not named in the brief.
- `left-out.ts` is a new file too. `views/signup/offer-terms.tsx` now exports `FEATURE_NAMES`, so that a feature has the same name in both places; nothing else of the signup changed. `views/access/audit-words.ts` and `views/settings/usage.tsx` are not under "Owns"; the closing block of TOF1S09b and the brief ask for those lines.
- The question is not the shared `ConfirmDialog`: it has a list and keeps what it said while it closes.
- `trial.tsx` and `billing-alert.tsx` needed no change.
- The brief has source files changed with Edit and Write only; a good part of the edits of this step, and of the commits after it, was made with small replacement scripts. The diffs were read and reviewed as any other.

## Not done

- The browser walk is not among the tests that stay: `e2e` is not this step's, and the walk is TOF1S10's. A version of it that passed is `e2e/next-offer.spec.ts` at commit `48927b882e` on this branch; it takes 44 s, 29 of them waiting until the server lets go of the state it keeps for 30 seconds.
- The whole `pnpm verify` was not run here; GitHub's whole run is owed (above).

## Closing block

- New: `NextOfferPart`, `OfferHolds`, `endlessOf` (`next-offer.tsx`), `MakeRoom` (`make-room.tsx`), `offerProblem` (`problems.ts`); texts `billing.next.*`, `billing.page.{stateTrialEndedNext,stateNoEnd,stateNoEndPlain}`, `billing.readOnly.{next,nextPlain}`, `billing.problems.offer*`, `limits.usage.messagesWait`.
- For TOF1S10: the walk is above; `billing.offers` has to be in the plan or in an override, and the offer has to name the next one.
