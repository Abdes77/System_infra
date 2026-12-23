# Spec of track TRNT3: state at handover and return, damage, final bill

Part 55, rental and storage (`docs/design/part-55.md`; read D15 to D19, sections 3.4, 4 (E4 to E6), 5.4, 6, 9, 11). The state of a unit is recorded with photos at handover and return, by staff and by the customer's phone; damage gets a decision;
the final bill is calculated from the signed terms and settles rent, usage, delay, damage and deposit. Needs: TRNT1 (which brings TRNT2), TPREP1, TPREP4, TFIN6. Migrations 5540 to 5554. Step ids `TRNT3S01` and on. Branch `claude/final-build-trnt3`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from `packages/i18n/locales` in every language file
there and use neutral words; a word of one trade stands only in a pack or a test's example. New feature keys start off. Tenant data only through `getTenantDb`, writes only through `commitChange`,
ids from `newId()`. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence `CLAUDE.md` allows; the report says what was looked at.
Where a merged neighbour differs from this text, its code is right: map the name in the port file and write one `docs/DECISIONS.md` line.

**Hold.** The track is held by the owner's order 61 until the unit record's interface (part 48: TIP1, TIP2) is in `main` or in the lane.

## Where the track starts

- TRNT1: `rt_rental`, `rt_rental_unit` with readings and `handover_report_id`, `return_report_id`; signed terms; `rental.return` releases the unit once.
- TRNT2: `settleBilling`, `makeBill` (closing invoice and credit notes in one change), `addCharge`.
- T15I: a refund is a negative payment on an invoice whose open amount is negative; a credit note settles on the invoice it credits; an invoice below zero is refused.
- TPREP1 makes condition reports from checklists; TPREP4 makes links for outsiders; TFIN6 holds deposits. TFIN6's functions are in `docs/design/part-53.md` 10.2; the designs of the other two did not exist when this was written: `rental/ports/{condition,evidence,advances}.ts` say what we need, S01 compares.
- `files.*`: at most 25 MB, PNG, JPEG, WebP and others, virus scan before a file can be read.

## Reuse

Checklists, links, uploads, scan, deposit and invoices are called. New: the comparison, the damage decision, the calculation of the final bill in `@erp/rental`.

## Requirements

- **Q55.60 Condition.** `condition.start` makes a TPREP1 report for the unit from the pack's checklist for the moment (neutral default: "All sides", "Inside", "Papers and keys", one photo each and a remark); `.complete` ties it to the stay and takes the reading. A setting says whether a rental may start without one (default yes, with a warning in the answer).
- **Q55.61 Side by side.** `condition.compare` pairs handover and return by section and photo key of the same checklist version and lists the rest as "only at handover" and "only at return"; each photo with time, who (staff or customer) and state of the scan.
- **Q55.62 The customer's link** (D16). `evidence.linkCreate` for one stay and one moment; ends 24 hours after its creation for the handover, 24 hours after the return for the return (setting, 1 to 168 hours); at most 40 files, only pictures; a new link ends the old one; `.linkRevoke`. The address can be printed as a square code with `print.barcode`.
- **Q55.63 Own rental only.** Everything the link reaches is found from its token: no id from the request is trusted. Design cases 7 to 9 are tests, among them two rentals of the same unit after each other and a link used after the final bill (refused: `closed`).
- **Q55.64 Evidence stays.** Photos sent by the customer carry that mark and the time of arrival; staff cannot delete or replace them, only mark them "not relevant" with a reason; after the final bill nothing is added.
- **Q55.65 What the link says.** Neutral words of the pack, the checklist's photo names, the end of the link, in the language of the browser; no price, name, remark or other picture.
- **Q55.66 Damage.** `5540`; found by a person from the comparison; `damage.decide` with the named action `bill`: `charge`, `waive`, `outside` (settled by an insurer or someone else); with `incident` numbers. `damageCharge(damages, ownRisk)` in `@erp/rental` by D19: per covered incident the lower of the sum of costs and own risk; not covered: the cost; a lower amount can be given with a reason, never a higher one than the cost.
- **Q55.67 Usage.** `usageCharge` by E4: use of all units added, included amount per day, period or whole, prorated as the rent and rounded up, extra in started steps; a missing reading: `usage_missing`; a lower one needs a reason.
- **Q55.68 Delay.** `lateCharge` by E5, on instants.
- **Q55.69 Preview.** `finalBill.preview`: lines, credits, what is unpaid, the deposit, and one figure "still due" or "to pay back"; the same function as `make`.
- **Q55.70 Made once** (D17). `finalBill.make`, one change: lock the rental and the billing agreement; refuse as design 5.4 lists; charges for usage, delay and damage by `addCharge`; `setBillingEnd`; `makeBill`; settlement row with input and result; rental `settled`. The numbers of E6, both endings and the discounted draft, are tests on the database, posted through T15I with the Swedish pack.
- **Q55.71 Early return.** Credit only for days after the return, by the signed `earlyReturn` (`credit`, `none`, `noticeDays`); rents by cover as E3; never more than the posted line.
- **Q55.72 Deposit.** At `rental.start` the setting `rental.depositAtStart` (default on) calls `requestAdvance` (`security`, source = the rental) for what the terms say, or records "not taken" with who said so. Job `rental.deposit.use` as design D18 and 5.4: only when every document of the settlement is posted; first the closing invoice, then other open invoices of the rental, oldest first; never more than is open or left; command id `<settlement>:<invoice>`; five tries; `failed` with a notification. Both endings of E6 are tests: 403.13 used and 96.87 left; and 403.13 plus 96.87 used on March, 153.13 still due.
- **Q55.73 Undoing.** `finalBill.void` as design 5.4; the charges return to pending; making it again gives a new settlement.
- **Q55.74 Closing.** `rental.close` when no invoice of the rental has an open amount other than 0 and the deposit's balance is 0, or with a reason by the holder of `bill`.
- **Q55.75 Hidden money** as TRNT1's Q55.43, for damage, settlement and preview too.
- **Q55.76 Isolation**: inputs, cases 1, 4, 7, 8, 9; matrix (`bill`); `docs/THREAT_MODEL.md` section on the link.
- **Q55.77 Documents**: `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` (a deposit that failed), `docs/HUMAN_TODO.md` (accountant and lawyer lines of design section 8; a try on an iPhone and an Android telephone), `docs/DECISIONS.md`.

Q55.78 and Q55.79 are free.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KRS5 | 0 differences in 10,000 generated final bills | `pnpm test packages/rental/test` |
| KRS8 | 1 settlement, 1 use of the deposit, 1 release for each of 100, sent three times and killed in between | `pnpm test packages/server/test/rental/final-bill.test.ts` |
| Link cases | 100 % refused as design section 6, cases 7 to 9 | `pnpm test packages/server/test/rental/evidence-link.test.ts` |
| KRS6, KRS9, K1, K2, K4 | their gates | `pnpm kpi:k5`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing at release: `rental.returns` and `rental.evidence_link` are off. The link's page is TPREP4's.

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (three tables).

## Independent review

S12 on Fable, high, two subjects: the link (isolation, sign-in) and the final bill with the deposit (money).

## Out of scope

Video; finding damage in pictures by AI; claims at an insurer; paying back (TFIN6, by a person); charging extra usage before the end.

## Decisions taken by default

- The link is TPREP4's and not the portal (design D16).
- Unused rent is a credit note on its own invoice.
- The running period's draft must be deleted or posted by a person before the final bill.
- Damage, own risk and delay are sent with the pack's tax code "outside scope", marked "to confirm" until the accountant's answer.

## Assumptions about part 48 used here

A48-1, A48-2 (readings), A48-5 (checklist names in the section `rental`), A48-6.

## Assumptions about other parts

TPREP1, TPREP4, TFIN6 as design section 11. If TPREP4's links serve only its own steps: `ports/evidence.ts` uses T20D's token and one portal procedure `rental.evidence.add`, one step more. If TFIN6 is late: the port's stand-in stays, `rental.returns` stays off.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| Handover and return on a phone, photos side by side | `rental.condition.*` |
| The link as a code to scan; end it | `rental.evidence.*` |
| Damage with costs and decision | `rental.damage.decide` |
| Final bill: preview, make, undo, what is due or goes back | `rental.finalBill.*`, `rental.close` |

## Step outline

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TRNT3S01 | Neighbours compared | check | merged names of TPREP1, TPREP4, TFIN6 against the ports; decides link or token | opus, high | opus, high | Q55.62 |
| TRNT3S02 | Ports, tables | build | `5540` to `5542`, stand-ins. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q55.60, Q55.66 |
| TRNT3S03 | Usage, delay, damage | build | `packages/rental`, E4, E5, D19 | sonnet, medium | opus, high | Q55.66 to Q55.68 |
| TRNT3S04 | The statement | build | `settle` in `packages/rental`, E6; KRS5 with a reference written by the reviewer | opus, high | opus, high | Q55.69, Q55.71 |
| TRNT3S05 | Condition and comparison | build | `…/condition.test.ts` | sonnet, medium | opus, high | Q55.60, Q55.61 |
| TRNT3S06 | The link | build | `…/evidence-link.test.ts` | opus, high | opus, high | Q55.62 to Q55.65 |
| TRNT3S07 | Damage decisions | build | `…/damage.test.ts` | sonnet, medium | opus, high | Q55.66 |
| TRNT3S08 | Final bill | build | `…/final-bill.test.ts` | opus, high | opus, high | Q55.70, Q55.71, Q55.73, Q55.74 |
| TRNT3S09 | Deposit | build | `…/deposit.test.ts` | opus, high | opus, high | Q55.72 |
| TRNT3S10 | Killed and repeated; a whole rental | test | KRS8; two periods and an early return end to end | opus, high | opus, high | Q55.70, Q55.72 |
| TRNT3S11 | Isolation, rights, hooks | test | cases, matrix, threat model, assistant's rows | opus, high | opus, high | Q55.75, Q55.76 |
| TRNT3S12 | Independent review | review | findings repaired. `node tools/checks/findings.mjs --closed TRNT3S12` | opus, high | **fable, high** | all |
| TRNT3S13 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q55.77 |

Order: S01, S02; S03 and S05 beside each other; S04 after S03; S06, S07 after S05; S08 after S04, S07; S09; S10; S11; S12; S13.
