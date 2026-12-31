STATUS: DONE

# TOF2S01: a change of seats keeps the company's price

A company that stays on its own plan keeps the price on its subscription, in the preview, in the charge and at Stripe. Another plan costs its price in use, as before. Code: `packages/server/src/billing/change.ts` (`checkPlanChange`, `keepsPrice`, `termsOf`, `keep`, `planAfter`) and `changeParams` with its two input types in `stripe.ts`.

## Done when

Commands and results:

| Command | Result |
| --- | --- |
| `pnpm test packages/server/test/billing/ packages/server/test/signup/ packages/server/test/billing-stage/ packages/server/test/isolation/billing.test.ts packages/server/test/isolation/rollouts.test.ts` | exit 0, 59 files, 1224 tests passed |
| `pnpm test packages/server/test/billing/seats-keep-price.test.ts` | 24 passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `node tools/checks/frozen.mjs` | exit 0, 54 frozen files match |

The items, all in `packages/server/test/billing/seats-keep-price.test.ts`. A company pays 10.00 a seat and half of its period is over:

- **Dearer and cheaper new price, a price that never had a key and is archived, a price archived with its key and no active one, a plan not public, a retired plan:** six cases, each with a user added and a user removed. Added: due now 5.00, next 30.00, one invoice of 5.00 on the held price, renewal 30.00. Removed: due now 0, credit 5.00, next and renewal 15.00. In each case the subscription keeps its price, the plan stays after the events delivered twice, and the audit row has the right plan and seats.
- **Another plan, alone and with seats, and going back:** 20.00 now and 60.00 next for 2 seats; 35.00 and 90.00 for 3. The plan that was left then costs its price of now.
- **Platform's plan and the held price's plan differ:** set by SQL (asked by either plan's key), changed at Stripe with the event held and then delivered, and a lookup key no plan has. Charged as shown; answer and audit name the plan the company is on.
- **Overlap of a change of plan and of seats, new price without a key:** two orders. Both end on the plan whose price is paid.
- **Price changed at Stripe after the last look:** `changed_meanwhile`, asked once, the platform ends as Stripe has it.
- **The requests:** no `price` for seats only, `price` for a change of plan, preview and change in the same words.
- **`tenant_own_plan` failing:** before the change 500, and Stripe is asked for neither preview nor change. After the change was made: logged, answered and audited.
- **The first of these fails on the code before this step:** I put `change.ts` and `stripe.ts` of HEAD in place for one run and restored mine. 21 of the 24 failed. The first said `expected { amount: 1100 } to deeply equal { amount: 500 }`; the archived price gave `no_price`.
- **The save that names no plan:** with `bought` always passed (a one-run change, restored), "seats decided on the plan before, saved after the new one" fails, because the older plan is written back.
- **Documents:** `docs/HUMAN_TODO.md` 5.3 item 2, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` (the rule, and the neutral line on S07) and `docs/BUILD_REPORT.md` have their parts.

## Existing test changed

`change-race.test.ts`, "and the seats changed at Stripe since: the used key answers the old state, which is not believed", as the brief says: it now changes seats only (2 to 3 on `standard`).

- Old expectation: `active`, 2, `dear`, twice. New: `active`, 2, `standard`, because the plan no longer changes.
- All other assertions are kept. One is added: Stripe's second answer still says 3 seats, so the repeated answer is really what is tested.

No other existing test expected the price of now for a change of seats.

## For the reviewer

- "The price stays" is decided by the price id. If a company asks for another plan and `priceObjectOf` still remembers, within its five minutes, the very price the company already holds and that has since lost its key, then nothing is bought: the plan stays as the platform has it, and the answer says that plan. This needs a change of plan stopped between Stripe and the save, the remainder S07 closes. It has no test.
- With the shortcut the answer is `planKey` without a second read, as the brief says. If the held price loses its key between the check and the save while the platform is on a different plan, the answer could name the plan asked for although the platform kept its own. The charge is right in that case too. It has no test.
- Another plan now also asks `tenant_own_plan`, so before migration 5988 a change to another plan is an error; a change of seats on a public plan still works through the shortcut.

Deviations: the documents were edited partly by a small script; the finished source and tests were written with the Edit and Write tools. For the two trial runs above the source files were swapped or altered by shell and restored from a copy; the second restore was compared byte for byte, and the full test run came after both. The local variable `stays` of the metered check is now `metered`.

Existing code: no search made; the step is platform-specific.

Refused commands: none.

Skipped: none. The eight test shards and `pnpm verify` were not run, as the brief says; the gate runs them.

Deploy: nothing (no migration, variable or online step).

Not verified: that Stripe itself takes a change of quantity on an archived price; only the stand-in was asked. The two sentences of Stripe's reference quoted in `stripe.ts` are taken from the brief; its pages were not opened in this step.

## Closing block

Verify: not run whole (the gate and GitHub run it); typecheck, lint, check and frozen exit 0; 1224 billing, signup and isolation tests passed
Browser time added: none
States: no screen in this step
Keyboard: no screen in this step
Deviations: documents partly by script; source altered by shell for two trial runs and restored
Plan changes needed: none
For the chain session: the one independent review of money before the merge is still owed; S02 to S10 are not built
