# TADSS33 · Documents

- Mark: needs TADK and TADH. Exactly: everything before it. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ
  from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1199. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1199`

## Outcome

Who works on the next tracks, runs the system or must decide something finds it written down.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/SPEC.md: Q41.1199 (its `UI_DEFERRED.md` and "Screens for later" are withdrawn: contract section 9)
- the lines `Provides:`, `Deviations:`, `Open points:` of the reports (one `grep`); docs/ARCHITECTURE.md, the section of this track
- docs/HUMAN_TODO.md lines 1061 to 1100; docs/RUNBOOK.md (form of an entry)

## Owns

- docs/{ARCHITECTURE,HOWTO,RUNBOOK,THREAT_MODEL,DECISIONS,BUILD_REPORT,HUMAN_TODO}.md: added sections and lines

## Do not change

- What other tracks wrote; code.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report.

## Interfaces and what is settled

- All of Q41.1199. HOWTO: "Add a binding", "Add a safety cause", "Switching advertising off": stop first, settle, then take the key;
  when the key goes first, the watch stops the tenant within 3 hours, and its last days are still read and booked (contract section
  8). RUNBOOK: a pause fails; the breaker opens; stop or seal a platform (`pnpm ads:switch`); after a database is brought back (stop
  everything, read structure, compare, go on); more tenants than measured; "waits for the month to turn".
- ARCHITECTURE says what protects the money and what does not (design 4.10).
- HUMAN_TODO lines `41-TADS-1` on: the lawyer and `ADVERTISING_TERMS_READY` (points to 41-11): **when the lawyer has checked the
  terms, the first paragraph ("Draft: …") is removed and `TERMS_NUMBER` raised in the same change that sets the variable**, else
  customers would read a text that calls itself a draft; the exposure ceiling, the number for 41-15.
- For TADI: LinkedIn's lead ids are reused, so its receipt key needs the submission's own instant. For TADM:
  `registerManagedAccount(db, actor, input)`.
- BUILD_REPORT without the KPI readings, which TADSS32 adds.
- **No row goes into `autobuild/UI_DEFERRED.md`.** docs/ARCHITECTURE.md gets the table "screen → procedures" for TADU1 and TADU2 (autobuild/PLAN_REVIEW.md has it), the
  terms before `advertising.start` and for newer terms while it runs (TADSS19d) among them.
- RUNBOOK also: a stop for everything needs the worker, how long it takes (TADSS30), and that repeating it wakes the tenants again;
  `budget_unreadable` and `change_stuck`: what staff do.
- RUNBOOK: "A workspace lost advertising": it stops, reads and books its last days by itself. Only when the alarm says that a read
  was refused: give the key back by an override, wait for the figures, take it again. Also: `trial_readonly_days` of 0 closes a
  workspace at once; advertising stops 48 hours before.

**From the finished steps (23 December 2026, chain C):**

- (on line 15 and 32) The section "Advertising: the server core (track TADS)" and the runbook entry "Stop, seal or start advertising" exist: add to them. For TADM: after registerManagedAccount, openLimit in a commit under lockSettings, then budgetShareChanged. (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- ARCHITECTURE and HOWTO: contract section 11 as a section of its own ("A platform's own fee: the country fee is the customer's once accepted, the rest is our cost"), with how the switch is seen to be off and the one change that sets it on, with "Add or change a rate"
  (one row in `platform-fees/rates.ts`, page and day read) and "Change of a rate on a day".
- HUMAN_TODO: read the fee pages of the five platforms again every quarter and before 1 January 2027; which address our company has with
  TikTok and Microsoft (tax). Point to TADF2-9 (the first bill of Meta), do not write it again.
- The report has `For the chain session:` with the lines on docs/design/part-41.md 14.5 and 14.7 (`AdsPlatform`; 2,200 and 25).

- **HUMAN_TODO, live checks**, each with what it does to `shareLeft`: whether Meta's `spend` holds the country fee (it does: the fee would be booked against the customer's money and held back a second time in `shareLeft`, so it must be taken off what is booked before a managed account runs outside the United States; it does not: as built); which tax the address of our company brings at TikTok and
  Microsoft (until then the dearest rate is held back); whether LinkedIn bills anything on top (until then 5 % are held back out of caution: an account gets 95.23 of 100.00).
- HOWTO and RUNBOOK name the interval of the watch (180, 60 or 15 minutes) after which a lost feature pauses, that coming back starts nothing, and that a key off and on in between does nothing.
- **NOT MET as well** while TADY does not ask `chargeRefusal` before every try: a declined first charge that is tried again after a stop by staff, a locked workspace or new terms takes money although nothing may start (contract section 14).
- **NOT MET, said so in BUILD_REPORT** when TADY's quote does not hold the tax in `main` yet: "what it costs with fee **and tax**" is then answered with "plus tax, not known yet" and the card is not charged, the customer pays on the page that shows the tax (contract section 14).
- While this step is written, `proof KAD1 TADSS32`, `proof KAD2 TADSS32` and `proof KAD3 TADSS32` run one after another in the background, never beside `phases.mjs`; TADSS32 takes the records while the hash is the same.

**The money port's kit** (chain session, 25 December 2026): the report has a line `Money port:` that says for each of the six cases of `funds-view-kit.ts` by whom it was proven: our stand-in, or TADY's real ledger; and that managed charging is closed in code (`no_money_port`) until a filler is registered.
- The hand-over (docs/BUILD_REPORT.md, our section) has the value `account` of each job (contract section 8), and names no steps of an attack on a fault that is not repaired in `main`.
- **From 02c:** the two numbers of `docs/design/part-41.md` 14.7 (1,024 and 100) are corrected by the chain session with the early landing (25 December 2026): check that they came back with `main`.
- **From the review of 07b:** `docs/ARCHITECTURE.md` (about line 11261) and `docs/HOWTO.md` (about line 2818) still call `transport/wire-types.ts` a byte copy; it is one re-export since 07b.

**Replan of 29 December 2026, after the merge of `main`** (it wins over the lines above):

- ARCHITECTURE, "What still wakes or keeps awake a dedicated database": live advertising does, for as long as a workspace's state is not `off`; advertising that is off or never began does not (`wakes`, TADSS23).
- **Country fees** (contract section 11): RUNBOOK: a customer asks for a line `fee_back` (our percentage on a country fee, back in its advertising money: the sum of CF14 with one example; why it can be a cent off); HOWTO: how the owner's answer on `OUR_PERCENT_ON` is put in (value, sentence, number of the terms in one reviewed change; nothing backwards); a customer asks for a line `country_fee` (where country, rate and day stand, when it accepted), and money that came back after a refund (alarm `refund_left`; staff pay it with `funds.refund`). HOWTO, "Add or change a rate": a rate that was too high in our table comes back by itself for the last 35 days only; for older days staff put it back with `funds.adjust`, day and country in the reason; one that was too low is never charged afterwards. HUMAN_TODO: the live check of a platform's `known: true` has two halves, the country **and** that the figure does not hold the fee; both before a customer is charged there.
- **TADY** (contract section 17): RUNBOOK: a refund that waits longer than 7 days after a stop: which account has no booked last day, and what to do; staff's comparison of an invoice with the ledger is read together with `platformFees`, and the difference is never adjusted into a customer's ledger. BUILD_REPORT says of TADY-F7 only its number, area and state until its repair is in `main`.
- RUNBOOK: a deletion that waits for advertising (what it waits for, the rule after 30 days, open the workspace again when a platform gives the last figures no more); a workspace that was closed while a pause had failed: what still runs there, and the alarms.
- The hand-over has `account` of each job with the two that settle and why (contract section 8), and whether the door lets reads out without the features in `main`.

## Done when

- every item of Q41.1199 has its place (a list in the report)
- `node tools/verify.mjs --only check` passes
- `node autobuild/steps/tads-checks.mjs clean` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  the report has the lines `Places:`
