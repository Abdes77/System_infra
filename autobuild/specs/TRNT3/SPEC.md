# Spec of track TRNT3: state at handover and return, damage, final bill

Part 55, rental and storage (`docs/design/part-55.md`; read D15 to D19, sections 3.4, 4 (E4 to E6), 5.4, 6, 7, 9, 11, D9a). The state of a unit is recorded with photos at handover and return, by staff and by the customer's phone; damage gets a decision;
the final bill is calculated from the signed terms and settles rent, usage, delay, damage and deposit. Needs: TRNT1 (which brings TRNT2), TPREP1, TPREP4, TFIN6, and of part 48 TIP2, TIP4 and TIP8. Migrations 5540 to 5554. Step ids `TRNT3S01` and on. Branch `claude/final-build-trnt3`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from `packages/i18n/locales` in every language file
there and use neutral words; a word of one trade stands only in a pack or a test's example. New feature keys start off. Tenant data only through `getTenantDb`, writes only through `commitChange`,
ids from `newId()`. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence `CLAUDE.md` allows; the report says what was looked at.
Where a merged neighbour differs from this text, its code is right: map the name in the port file and write one `docs/DECISIONS.md` line.

**Hold.** No track of parts 49 to 57 starts before TIP2 and TIP8 (part 48) are in `main` or in the lane as code.

## Where the track starts

- TRNT1: `rt_rental`, `rt_rental_unit` with readings and `handover_checklist_id`, `return_checklist_id`; signed terms; `rental.return` releases the unit once.
- TRNT2: `settleBilling`, `makeBill { settle }` (closing invoice and credit notes in one change, with the used part we give), `voidSettlement`, `settlementState`, `addCharge`, `charges.confirmTax`.
- T15I: a refund is a negative payment on an invoice whose open amount is negative; a credit note settles on the invoice it credits; an invoice below zero is refused.
- TPREP1 makes condition reports from checklists; TPREP4 makes links for outsiders; TFIN6 holds deposits. Their functions are in `docs/design/part-53.md` 10.2 and in part 50's section 5.1 (`claude/part-50-design`, not reviewed when this was written): `rental/ports/{condition,evidence,advances}.ts` say what we need, S01 compares.
- `files.*`: at most 25 MB, PNG, JPEG, WebP and others, virus scan before a file can be read.

## Reuse

Checklists, links, uploads, scan, deposit and invoices are called. New: the comparison, the damage decision, the calculation of the final bill in `@erp/rental`.

## Requirements

- **Q55.60 Condition.** `condition.start` calls `startChecklist` with the stay as subject and the points for the moment from the pack's section `rental`, by the class of the unit, read with the real `packSection` (a test: a company with the pack `vehicles` active and `boats` offered; a car gets the values of its pack, a boat those of `boats`, here the neutral ones) (TRNT1 wrote it; neutral: "All sides", "Inside", "Papers and keys", one photo each and a remark); `.complete` ties it to the stay and takes the reading. A setting says whether a rental may start without one (default yes, with a warning in the answer). `condition.leaveOut { rentalUnitId, moment, reason }` takes an unfinished one off the stay; it is kept, its link is ended.
- **Q55.61 Side by side.** `condition.compare` pairs handover and return by section and item key of the same `templateVersionId` and lists the rest as "only at handover" and "only at return"; each photo with time, who (`staff` or `link`), state of the scan and whether it was set aside.
- **Q55.62 The customer's link** (D16). The action `rental.evidence` (`feature: 'rental.evidence_link'`, 40 pictures, at most 90 days) with subject = the checklist; `evidence.linkCreate` calls `createActionLink` with `replaces: true`; `.linkRevoke` calls `revokeActionLinks`. It ends 24 hours after the handover, or 24 hours after the real return (setting, 1 to 168 hours): the link itself gets the planned end plus the setting, and `view` and `run` answer "closed" from the real times. More than 90 days ahead: `too_early`. The address is shown once, also as a square code.
- **Q55.63 Own rental only.** Everything the link reaches is found from its token: no id from the request is trusted. Design cases 7 to 9 are tests, among them two rentals of the same unit after each other and a link used after the final bill (refused: `closed`).
- **Q55.64 Evidence stays.** `run` calls `addChecklistPhotos`. A test shows that no procedure, page or role removes or replaces a picture from a link, and that staff can set one aside with a reason, seen by all; `finalBill.make` locks both checklists, afterwards nothing is added. Only the platform's erasure of a person removes one, with an audit row (asked of TPREP1; without it a line for the runbook).
- **Q55.65 The customer's page** is TPREP4's page `/a`; our component `apps/portal/src/action/views/rental.evidence.tsx` is registered under the action's key. It shows the photo names of the checklist in the pack's words, takes a picture by the camera or from the phone, shows what was sent and whether it passed the scan, the end of the link, and "closed"; in the browser's language, at 360 pixels, with a slow connection. No price, name, remark or other picture: the strict `output` schema has no field for them.
- **Q55.66 Damage.** `5540`, record type `rental_damage` in the module `rental` (its rules in the three roles, `rental_settlements` under `tables` of `module.json`), with the trigger that keeps cost, incident and unit once decided (`damage_decided`; `decide` with `open` frees them, also after a final bill whose closing invoice is gone); found by a person from the comparison; `damage.decide` with the named action `bill`: `charge`, `waive`, `outside` (settled by an insurer or someone else); with `incident` numbers. `damageCharge(damages, ownRisk)` in `@erp/rental` by D19: per covered incident the lower of the sum of costs and own risk; not covered: the cost; a lower amount can be given with a reason, never a higher one than the cost. Tax for damage, own risk and delay by D9a: the closed section `rental` of the country pack (`packages/country-packs/src/format.ts`, `validate.ts`) is filled only with what this step confirms at an official source; else the charge is `tax_open`.
- **Q55.67 Usage.** `usageCharge` by E4: use of all units added, included amount per day, period or whole, prorated as the rent and rounded up, extra in started steps; a missing reading: `usage_missing`; a lower one needs a reason.
- **Q55.68 Delay.** `lateCharge` by E5, on the local clock of the branch: noon to noon is 24 hours in both nights of the clock change.
- **Q55.69 Preview.** `finalBill.preview`: lines, credits, what is unpaid, the deposit, and one figure "still due" or "to pay back"; the same function as `make`.
- **Q55.70 Made once** (D17). `correctReturn` that makes the day earlier or the reading lower needs the action `bill` (test: 20 May to 14 May and 2,100 km to 1,200 km by a clerk without it: refused; later day or higher reading: allowed). `finalBill.make`, one change: lock the rental and the billing agreement; refuse as design 5.4 lists, `checklist_incomplete` with the open points among them (part 50 answers `not_complete`); charges for usage, delay and damage by `addCharge`; `setBillingEnd`; `makeBill { settle }` with the settlement's id, and for a price by cover with `used` from `spreadCover`; settlement row with input and result; `lockChecklist`; rental `settled`. **Called again** while a paper is gone it makes only that one (D17): usage, delay and damage from the readings and decisions of now, the day of return unchanged; `settled` when nothing is gone. `correctReturn` corrects reading (until a closing invoice lives; the unit gets the corrected one by `addUnitReading` as a new reading, the first stays in its history) and day (only without a settlement). Tests: credit note posted, closing invoice deleted, reading corrected: 70.00 on the new one, one credit note, the deposit used after it (N1); March credited by hand before, 220.00 and 300.00, and in full: 200.00 on the closing invoice, no credit note, named by the preview (E6); the prices, pack and setting changed after signing change nothing (Q55.34); a deleted draft of the running period (E6: 582.50 net); a month billed ahead and never begun is credited in full, is not "to decide", and the rental closes. The numbers of E6, both endings and the discounted draft, are tests on the database, posted through T15I with the Swedish pack.
- **Q55.71 Early return.** Credit only for days after the return, by the signed `earlyReturn` (`credit`, `none`, `noticeDays`); rents by cover as E3 (80.00; after an extension 40.00 and 80.00); never more than what stands above the used part, credits by hand counted (D6).
- **Q55.72 Deposit.** At `rental.start` the setting `rental.depositAtStart` (default on) calls `requestAdvance` (`security`, `payer` = the renter, company or contact, `source` = the rental) for what the terms say, or records "not taken" with who said so. Job `rental.deposit.use` as design D18 and 5.4: only when every document of the settlement is posted, at once when it has none (a test: March unpaid, 500.00 used, 275.00 due); first the closing invoice, then other open invoices of the rental, oldest first; never more than is open or left; amount and a `newId()` per invoice are written to `deposit_uses` before the call; `none` only when nothing is open or no deposit was taken; every call from the job passes `source` = the rental, so a renter who is a contact works the same; a paper that is gone is waited for; five tries; `failed` with a notification. Both endings of E6 are tests: 403.13 used and 96.87 left; and 403.13 plus 96.87 used on March, 153.13 still due.
- **Q55.73 Undoing.** `finalBill.void` as design D17 and 5.4: the settlement's charges are waived, periods and damages are free again, the billing agreement is active; a corrected reading and damage are then on the new bill with the new amounts. `credit_posted` when a credit note is posted; `document_open` when a paper is a draft or a posted closing invoice.
- **Q55.74 Closing.** `rental.close` when no invoice of the rental has an open amount, the deposit's balance is 0, nothing is "to decide" (`to_decide`) and no paper of the settlement is a draft (`document_open`). With a reason, by a holder of `bill`, also with open money, with `credit_left`, and with a paper that is gone (`document_gone`): its charges are waived with that reason and nothing more is billed.
- **Q55.75 Hidden money** as TRNT1's Q55.43, for damage, settlement and preview too.
- **Q55.76 Isolation**: inputs, cases 1, 4, 7, 8, 9; matrix (`bill`, also for `recurring.periods.skip`, `.link` and `recurring.charges.waive` on a rental: a clerk without `bill` who links a month of 6,200.00 or waives a damage of 4,000.00 is refused); the draft source `rental` without `moved`, so the closing invoice cannot be combined; `docs/THREAT_MODEL.md` section on the link.
- **Q55.77 Documents**: `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` (a deposit that failed), `docs/HUMAN_TODO.md` (accountant and lawyer lines of design section 8; a try on an iPhone and an Android telephone), `docs/DECISIONS.md`.

Screens: Q55.78, Q55.79 and Q55.65.
- **An account that does not pay** (the one rule of TBUY6's Q49.99; design 49, 4.6). `rental.deposit.use` is `records`: a deposit is used on the posted documents of a settlement also while the account is not open; the reminders of a late return wait. Test: the account goes `restricted`, then `shut`, then open again; a settlement posted just before `restricted` has its deposit used once.
- **Restore kinds** (design 3): `rental_settlements` and `deposit_uses` are `guard`, `rt_rental_damage` `restore`. Test: a restore to a point before a deposit was used is refused by the guard; with the kind set to `restore` in the test's own copy the deposit of 500.00 is used twice, which the test shows.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KRS5 | 0 differences in 10,000 generated final bills | `pnpm test packages/rental/test` |
| KRS8 | 1 settlement, 1 use of the deposit, 1 release for each of 100, sent three times and killed in between | `pnpm test packages/server/test/rental/final-bill.test.ts` |
| Link cases | 100 % refused as design section 6, cases 7 to 9 | `pnpm test packages/server/test/rental/evidence-link.test.ts` |
| KRS6, KRS9, K1, K2, K4 | their gates | `pnpm kpi:k5`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing at release: `rental.returns` and `rental.evidence_link` are off.

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (two tables); the country pack's format, one optional closed section.

## Independent review

S15 on Fable, high, two subjects: the link (isolation, sign-in) and the final bill with the deposit (money).

## Out of scope

Video; finding damage in pictures by AI; claims at an insurer; paying back (TFIN6, by a person); charging extra usage before the end.

## Decisions taken by default

- The link is TPREP4's and not the portal (design D16).
- Unused rent is a credit note on its own invoice.
- The running period's draft must be deleted or posted by a person before the final bill.
- No tax is assumed for damage, own risk or a late return: without a confirmed rule in the pack a person chooses before posting.

## What this track uses of part 48

`addUnitReading` (TIP2), through `rental/ports/units.ts`; a new version of the layer `rental` with one more type and two nodes (TIP8). The section `rental` is read through TRNT1's `rental/pack.ts`. This is the last track of the module, so S05 makes that file call `packSection` (TIP4) if TRNT1 could not, and proves it.

## Assumptions about other parts

TPREP1, TPREP4, TFIN6 as design section 11. If TFIN6 is late: the port's stand-in stays, `rental.returns` stays off.

## For the planner of the track

- A wrong day of return found after a credit note was posted is put right by hand (a credit note, or `recurring.charges.add`). If it happens often: a second settlement over the first, which D6 allows.
- A closing invoice credited in full after the deposit paid it: the deposit has to come back first (`unapplyAdvances` of TFIN6). It undoes a `security` on a posted invoice too, also when that month is locked (a counter-payment, `docs/design/part-53.md` 4.0); S01 checks the merged code, and if it differs, `make` refuses with the way there.
- S01 asks part 50 whether "not applicable" completes a required point with a photo. If not, `leaveOut` is the only way past such a checklist, and the message says so.

## Screens

Rules for all screens: design section 7 (states, phone, words, hidden amounts). Each block follows `docs/BLOCKS.md` (settings, lazy component, registered in `standard.ts`), reads only through its hook, uses `start/end` and tokens, and has component tests for every state, right to left and 390 pixels of width. One browser path per track; `pnpm test:a11y` covers its pages.

- **Q55.78 Handover and return**: block `rental.condition`, a node with its feature key on the page `rental_page` of our module, as `rental.final_bill` below: start or go on with a checklist (TPREP1's own block fills it in), the two moments side by side with "only at return" first, set a picture aside, the link as a square code with its end, new link, end it. On a phone one pair at a time.
- **Q55.79 Damage and final bill**: block `rental.final_bill`: damages with photo, cost, incident, covered or not, decision; preview line by line with one figure "still due" or "to pay back"; what stands in the way with a way to it (draft to post, reading missing); make, undo, make again a paper that is gone, correct the reading, earlier credits by hand and periods billed again named, tax to confirm, deposit's state, close. Who lacks `bill` reads only.
- Browser paths: `e2e/rental.spec.ts` goes on to the final bill; `e2e/rental-evidence.spec.ts` sends one picture through the link and sees it beside the rental.

## Step outline

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TRNT3S01 | Neighbours compared | check | merged names of TPREP1, TPREP4, TFIN6 against the ports | opus, high | opus, high | Q55.62 |
| TRNT3S02 | Ports, tables, type | build | `5540`, `5541`, the type and rules in the module's layer, stand-ins; `pnpm check`. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q55.60, Q55.66 |
| TRNT3S03 | Usage, delay, damage | build | `packages/rental`, E4, E5, D19 | sonnet, medium | opus, high | Q55.66 to Q55.68 |
| TRNT3S04 | The statement | build | `settle` in `packages/rental`, E6; KRS5 with a reference written by the reviewer | opus, high | opus, high | Q55.69, Q55.71 |
| TRNT3S05 | Condition and comparison; the real pack section | build | `…/condition.test.ts`, `…/rental/pack.test.ts` | sonnet, medium | opus, high | Q55.60, Q55.61 |
| TRNT3S06 | The link | build | `…/evidence-link.test.ts` | opus, high | opus, high | Q55.62 to Q55.64 |
| TRNT3S07 | Damage decisions, the pack's tax section | build | `…/damage.test.ts`, `pnpm test packages/country-packs` | opus, high | opus, high | Q55.66 |
| TRNT3S08a | Final bill made | build | `finalBill.make`, own rental only, evidence. `…/final-bill.test.ts` | opus, high | opus, high | Q55.34 (of TRNT1), Q55.63, Q55.64, Q55.70 |
| TRNT3S08b | Made again, corrected, undone | build | Called again, `correctReturn` (with the action `bill` when it lowers the bill), early return, undoing; the link after the final bill. `…/final-bill-again.test.ts` | opus, high | opus, high | Q55.70, Q55.71, Q55.73 |
| TRNT3S09 | Deposit, closing | build | `…/deposit.test.ts`, `…/close.test.ts`; the account rule; restore kinds | opus, high | opus, high | Q55.72, Q55.74 |
| TRNT3S10 | Killed and repeated; a whole rental | test | KRS8; two periods and an early return end to end | opus, high | opus, high | Q55.70, Q55.72 |
| TRNT3S11 | Screen: handover and return | build | block `rental.condition`. `pnpm test packages/blocks/test/rental.condition`, `pnpm test:a11y` | opus, high | opus, high | Q55.61, Q55.78 |
| TRNT3S12 | The customer's page | build | the component in `apps/portal`; `pnpm test:e2e e2e/rental-evidence.spec.ts`, `pnpm test:a11y` | opus, high | opus, high | Q55.65 |
| TRNT3S13 | Screen: damage and final bill | build | block `rental.final_bill`; `pnpm test:e2e e2e/rental.spec.ts`, `pnpm test:a11y` | opus, high | opus, high | Q55.79 |
| TRNT3S14 | Isolation, rights, hooks | test | cases, matrix, threat model, assistant's rows | opus, high | opus, high | Q55.75, Q55.76 |
| TRNT3S15 | Independent review | review | findings repaired. `node tools/checks/findings.mjs --closed TRNT3S15` | opus, high | **fable, high** | all |
| TRNT3S16 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q55.77 |

Order: S01, S02; S03 and S05 beside each other; S04 after S03; S06, S07 after S05; S08 after S04, S07; S09; S10; S11, S12, S13; S14; S15; S16. A step with letters (S09a, S09b, S09c) is built in that order wherever the step without the letter is named.
