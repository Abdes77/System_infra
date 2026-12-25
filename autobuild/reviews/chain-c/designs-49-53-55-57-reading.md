# Chain C's reading of chain F's changes to the designs of parts 49, 53, 55 and 57

25 December 2026. Compared: chain C's design `91442ed28` with chain F's `954cec91f` (`claude/chain-f-designs-49-53-55-57`): the four design documents and the four track files in full, and the specs, parts 48, 52, 54 and 56 only where a change points there. By reading; no code was run. Line numbers are those of `954cec91f`. Only changes of meaning are listed.

## A. Wrong, to repair

1. **C55-3 and the design now say opposite things** (part 55, line 493; TRNT5 Q55.108). The owner question's default is "no: a storage agreement does not go on by itself; the company is reminded and renews it". The design now drafts the next season at the old terms when nobody answers and the goods are still here, "like `auto`". The invoice is only a draft (C55-1), but the customer is billed for a season nobody agreed to. For a private customer that may not be lawful; C55-3 itself says the rules differ per country. **Needs the owner**, or the default as published: list the agreement and draft nothing until a person renews or ends it. That the agreement no longer ends by itself is right.
2. **A price in another currency fails the gate after any rise of the rate** (part 49, line 74; TBUY1 Q49.10). The price is compared, at today's rate, with the calculation's base amount. 15,000.00 EUR calculated at 11.20 is 168,000.00; at 11.21 it is 168,150.00 and refused with `price_above_calculation`. A new calculation replaces the approved one, so the approval is asked again. A case approved one day and agreed the next fails whenever the rate rose. The tests show 11.10 and 11.80 only. The check against `amountLimit` at today's rate is right. Against the calculation: compare in the seller's currency, or allow a stated tolerance.
3. **The command id for money on account differs between the two parts.** Part 53, line 1010, and TFIN6 Q53.104 use everything ever received (`received`). TSAL10 Q52.1006 uses `used + left`, which falls when money is paid back (part 53, line 525: received = returned + used + left). Example: 5,000.00 received (id 5,000), 5,000.00 more (id 10,000), 5,000.00 paid back, 5,000.00 received again: id 10,000 a second time, taken for a repetition, and the money is not set off. TSAL10 must use `received`; A53-52-3 ("receivable at the time") too.
4. **`marginAllowed` is called without the buyer where the buyer is known.** Part 53 (10.1) now gives `{ allowed, assumed }` and says a caller that knows its buyer hands it in. TSHO15 (its line 34) and A56-53-2 do not, though a marketplace buyer is always a known company and may be abroad (C56-4): the answer is then for a private buyer at home, the sale is made and posting may refuse it. TSAL2 Q52.210 and part 52, line 290, still have a bare boolean without a buyer, and nothing there shows the assumption.
5. **`soldLineLeft` answers `null` for three different things** (part 53, 4.6; TFIN5 Q53.99): no line, a line credited in full, and a caller who may not read the invoice. `saleNet` uses it and treats "credited in full" as unsold. As written, somebody who may see costs but not that invoice can get the unsold figure: bought 80,000.00, sold 100,000.00, 5,000.00 credited, price not lowered: margin 16,000.00 instead of 12,000.00. The third case needs an answer of its own, and `saleNet` must then give no figure.
6. **Part 52 still describes the old margin rule** (its line 286, A53-52-1): "TFIN5 reads the price as it stands and adds nothing of its own". Part 53 now takes the lower of price and invoice line. The rule of part 53 is right; line 286 must follow.
7. **The limit per seller has a way round it through the marketplace.** `above_limit` now adds up a seller's cases (part 49, line 85), but a marketplace deal is covered without that check, and part 56's gate `buying` (TSHO15 Q56.1511) looks at one amount at a time. Three deals of 60,000.00 with one seller pass a limit of 100,000.00. The gate should add up the same way. Also say that cases already `ordered` or `taken_in` count: "offered or agreed" can be read as the present state.
8. **New second-person rules ignore `allowSelfApproval`.** `settlements.confirmLoan` (part 49, D18) and `margin.facts.confirm` (TFIN5 Q53.83) name no way for a company with one person. C49-1 and C49-5 promise one. There a loan figure with a new reason or a larger claim stops the payout for good. The bank's `secondPersonFrom` can be raised by the admin; its settings page should say so.
9. **TBUY4 lacks a need.** It registers with `registerClaimCheck`, which TSAL1 builds; TBUY4's needs do not reach TSAL1. Add TSAL1, or say that the later of the two registers it.

## B. Right, but the owner or the accountant should know

- Part 57: a sale undone later leaves the month it was won in, so a month already shown changes, and goals with it. The figures say how many. Right.
- Part 53, 4.7: an advance whose month was locked before posting goes into the first open month, the true date kept. Right for the books; whether the tax may be reported in the later month is for the accountant.
- Part 49: cash is limited per party and day, not per line. Right; payments spread over several days are still not added up. For the lawyer, with the other cash rules.

## C. Right

- **Part 49**: a price below the loan always needs its approval; the lender's new figure is approved again; a case from the marketplace is covered for its own price only and never agreed again; a case is linked to its sale when it is chosen for the offer; `saleOf` answers a list; a stop that stands is not set again; TBUY3 needs TFIN6 and T17L.
- **Part 53**: the margin from the lower of price and line (all sums of the table recomputed for the rows in one currency); `samePerson` needs an equal name or a second person; the bank comparison has rights of its own, and a line booked to an account needs the right of a journal entry; a lost voucher is looked for twice before it is sent again; `financing_sealed` is never restored; no stop holds back a deletion; the extension and draft source `sales`; TFIN2 and TFIN4 need TFIN1.
- **Part 55**: skip, link, waive and a lowering `correctReturn` need `bill`; `rental_settlements` and `deposit_uses` are guarded in a restore; a set on an offer is keyed by `line_key`; agreement kinds `rental` and `storage` with `endAgreement`.
- **Part 57**: rounding in the own currency first (5.75 EUR gives 64.40); TFIG2 needs TBUY1. Who may see whose figures is unchanged.
- **All four**: the one rule for jobs of an account that does not pay (`waits` or `records`). It matches the test in `import-schedules/fire.ts`.
- **Tracks**: steps 78 to 83, 158 to 164, 96 to 101, 106 unchanged; no track and no migration number dropped; priority 6 is the owner's new order of 24 December, already in `main`.

## D. The points of order 203

- **Part 48, all ten: answered** in its section 16. One thing follows and is not done: `packSection` moved to TIP8, but TBUY5, TFIN2, TRNT3 and TRNT5 still name TIP4 for it and still need TIP4 in their track files. Their specs give no other reason, so the need can go; TFIN3 and TFIN8 wait for TIP4 only through TFIN2. TFIG5 uses TIP4 for the company's industry too and keeps it.
- **Part 52, all four: answered** in its section 5.1. Nobody calls `back` at the credit note itself: a person undoes the sale and the follower calls it once the credit is posted; for a consignment part 49 calls it in the credit's own change. Only the follower `price` lowers the sale price. A line has `into`. The word is "sale".
- **Part 54, both: answered**: `module_panels` with `work_order` (A54-4, TWRK1S16a) and the word `work_order` (TWRK1S04).

## Not covered

Specs were read only where a design change pointed to them, so a change made in a spec alone may be missing here. Parts 52 and 56 were not reviewed as such.
