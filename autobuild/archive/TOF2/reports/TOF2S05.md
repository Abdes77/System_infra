STATUS: DONE

# TOF2S05: the section "Prices" on a plan's page

`/plans/<key>` now has a section "Prices" (`apps/admin/src/routes/plans/prices.tsx`). Staff read the plan's prices, and with `plans.write` make one, finish one that was cut short, take over today's, put one in use and stop one. The alert `billing_price_differs` has its words in the staff app and one link to the plan.

## Done when

| Item | Command | Result |
| --- | --- | --- |
| component tests of the section, and of the question | `pnpm test apps/ packages/i18n/` | exit 0, 230 files, 7142 tests passed |
| browser journey | `pnpm test:e2e e2e/admin/plan-prices.spec.ts` | 1 passed; 9.9, 9.8 and 9.5 s on the final file with the machine quiet |
| the present plan pages' browser files | `pnpm test:e2e e2e/admin/plans.spec.ts e2e/admin/plans-billing.spec.ts e2e/admin/plans-offers.spec.ts e2e/a11y/staff-care.spec.ts` | 5 passed, no file changed |
| texts, logical directions, tokens | `node tools/verify.mjs --only check` | exit 0 |
| typecheck, lint, frozen, gate of the browser suite | `node tools/verify.mjs --only typecheck`, `--only lint`, `node tools/checks/frozen.mjs`, `node tools/checks/e2e-gate.mjs` | each exit 0 |

- `apps/admin/test/plan-prices.test.tsx` has: loading and error; empty; today's price and each case without one (no word about tax, 0, not answered, not readable); drafts while today's price holds; each state with its one action; both modes; no key; each check in words; no button without `plans.write`; the question with both amounts and the numbers; `stale` (take over, use, drawer); each refused use; two presses for take over, use and make; finishing; too many decimals in JPY, EUR and KWD; "2,500", 0 and a negative amount; one id per opening of the form; the keyboard.
- `e2e/admin/plan-prices.spec.ts` uses a plan of its own (not public, sort 100000, retired at the end): take over, make, use, stop, by keyboard. The keys begin at the section's title, not at the top of the menu. At 360 px it reads the page, the form and the question. The page is read four times with every rule of axe: both directions, light and dark (`scanTwice` twice; the dark theme is set as the class `dark` on the root element).

Browser time: 9.8 s

The time is close to the limit. On this machine right after the other suites (load about 3 on 4 cores) the same journey took 10.8 to 11.5 s.

NOT FROM BLOCKS: /plans/<key>: the staff pages are hand-coded pages over all companies; this step adds a section made of their existing parts.

Deviations:
- **The amount** is turned into minor units by `majorToMinor` of `@erp/blocks`, which takes the decimals from `@erp/money`; `@erp/money` has no reader of typed text.
- **Currency code** beside an amount whose format shows only a sign ("€10.00 (EUR)"), so that a wrong currency is seen.
- **The stop question** says "This plan can then not be bought" only when no other price of the mode is in use; else "This price can then not be bought".
- **A price of 0 or without word about tax** has words and no "Take over this price".
- **The alert's link** is the alerts page's own link of a rule (`placeOf` in `routes/alerts/page.tsx`, outside "Owns"); the words are in `billing-alert.tsx` and `alerts-view.tsx`.
- **`storePlan`** also reads the prices again, because their `version` changes with the plan's.
- **`plans.test.tsx`** changed in more than the old note: its fake staff API also answers `plans.prices` (without that two of its tests saw the section's error), and one test was renamed.
- **Outside "Owns":** one line in `docs/DECISIONS.md`.
- One try to scan only the new section with `AxeBuilder.include` was refused by `e2e-gate`; it was removed, and no exception was recorded.

Existing code: nothing was searched for outside. Reused: `page-parts`, `useSameStaff`, `formatMoney` and `majorToMinor` of `@erp/blocks`, `CURRENCY_CODES` and `currencyDigits` of `@erp/money`, `newId`. No dependency was added. No new component of the shared packages.

Refused commands: none by the permission system.

Skipped: none.

Deploy: nothing to run. No migration, variable or online step.

Not verified: Stripe itself was not asked; the browser journey ran against the stand-in only. No person looked at the page or a picture of it, and no screen reader was used. The dark theme was read by axe only, through the class on the root element, not through a design pack. The alert's page was not driven in the browser for this rule (component tests only). The whole `pnpm verify` and the whole browser suite were not run.

## Closing block

Verify: not run whole; frozen, typecheck, lint, check and e2e-gate exit 0; `apps/` and `packages/i18n/` green
Browser time added: 9.8 s (`e2e/admin/plan-prices.spec.ts`)
States: loading, empty, error, no payment key, read only without `plans.write`; the page's own no-permission state holds for the section
Keyboard: the whole journey by keyboard in the browser; focus after a dialog in the component tests
Deviations: as above
Plan changes needed: none

This step closes the second plan (TOF2S02 to S05). For the chain session: after the review of this step, start a GitHub run on the draft pull request (verify and the browser suite on that head). S06 to S10 have a plan of their own, to be checked again against `main` first, and one pull request holds them all. S06 to S08 are on this branch already and their reports are in `autobuild/reports/`. S09 and S10 find ready:

- the staff can make, take over, use and stop prices on `/plans/<key>`, so the journey of `e2e/plan-prices.spec.ts` (S09) can be driven by the staff pages or the staff API;
- S09 reads `toPay`, `held` and `price.tax` (S08's report).

No second price is put in use outside tests before S07 is in.
