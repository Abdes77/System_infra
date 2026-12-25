<!-- The one independent review of the redesign of part 39 on Fable (autobuild/COORDINATION.md section 13 point 4),
     of head e7ae385db of claude/final-build-tlfr, 22 December 2026. Started by chain E's chain session; the reviewer
     did not see how the design was made. Kept as the record of what the design was corrected against. -->

# Fable design review of part 39 (lead finding with advertising), head e7ae385db

Nothing in the repository was edited, no build or test was run, and I wrote no scratch files. Paths are relative to `/tmp/claude-0/s/628264993050/scratchpad/wt-d39` unless a branch is named.

The money model holds against double spending in every order of events I tried. The four blockers are a stop that is not heard, a legal gate that sits outside the guard, one weak law row treated as permission, and the month rollover of the share.

## Findings, most serious first

### Blockers

**1. A stop sent by reply is not recognised.** (blocker)
- Where: design 6.3 ("Objection is absolute"), Q39.10; `autobuild/specs/TLFN/SPEC.md` Q39.1002; `autobuild/specs/TLFG/SPEC.md` Q39.307.
- What is wrong: the only route from an e-mail answer to `recordStop` is the inbox event `inbox.identity.opted_out`. That event fires only when the whole message is a keyword of the tenant's own AI settings and is at most 60 characters (`packages/server/src/inbox/handoff/opt-out.ts`, `MAX_KEYWORD_MESSAGE = 60`, `matchKeyword`). An ordinary reply ("please remove us", with signature and quoted letter) never matches.
- Failure: the business objected in writing, yet any other tenant writes to it 14 days later. The same tenant can write again after 12 months if the lead was deleted. This breaks "one stop is enough", and Article 21 if we are controller of the prospecting.
- Correction: TLFN judges every answer to a finder letter itself. Use a phrase list per language over the text above the quote, plus the model asked with a quote that code verifies, as design 4.4 already does for "a site that says no". Either is enough for `recordStop(keys, 'answer')`. Add a tenant action "this business said stop" on a lead with origin `lead_finding`, as `finder.calls.outcome` has. Add a KPI: 0 of N stored stop replies in five languages missed.

**2. The lawyer's approval is an environment variable outside the guard.** (blocker)
- Where: design 14 (39-1), C21; `autobuild/specs/TLFE/SPEC.md` Q39.801; `autobuild/specs/TLFL/SPEC.md` Q39.901.
- What is wrong: `FINDER_TERMS_READY` is read only in the e-mail adapter's `ready`, and only "in production". TLFL says "terms ready" without naming a variable. `claimApproach` (design 5, Q39.304) does not ask it. It is one value for eight countries and two channels, it is recorded nowhere, and setting it takes a deployment.
- Failure: a preview or staging deployment with a real connected mailbox sends real letters. The day the variable is set, all eight countries and the call lists open at once, including rows the lawyer did not approve. Nobody can later show who approved what.
- Correction: make it the first question of the guard. Add a platform row per country and channel (`approved_at`, `approved_by`, a reference to the lawyer's document, the law-table version approved), set by a staff procedure with an audit row. Default is no row, which means closed in every environment. A changed `LAW` row voids its approval. Then C21's sentence is true as built.

**3. One weak row is treated as permission: calls in the United States.** (blocker)
- Where: design 6.2 ("the United States (S, a copy of the federal rules)" is open); summary line "Where we did not read the rule on an official page, the answer is no"; `autobuild/archive/TLFK/SPEC.md` Q39.106 (only a `search` source fails the test, a `copy` passes).
- What is wrong: the design's own rule closes this row. Also, Q39.903 of TLFL says "a mobile number is left out in the United States", which cannot be built: North American numbers have no mobile ranges, and `libphonenumber-js` answers fixed-line-or-mobile for them.
- Failure: call lists for US businesses are built on an unofficial copy of the rules, with a safeguard that cannot exist. State telemarketing laws are unread (design 17).
- Correction: close US calls in `LAW` until the federal text is read on the official page and a lawyer has answered on mobile numbers, the do-not-call registry and state laws. Make the TLFK test fail for an open row whose best source is not `official`.
- For the lawyer, not a contradiction: Canada's e-mail row is open on the regulator's guidance with the law's text unread, and Ireland's on the 2011 text.

**4. The share's month is UTC, the guard's months are each account's own, and the rollover of an unchanged share is not defined.** (blocker)
- Where: design 4.3 ("claimed = … of **this** month"); Q39.502, Q39.503, Q39.507 of `autobuild/specs/TLFM/SPEC.md`; `autobuild/specs/part-39/HANDOVER.md` TADS items 1 and 2 (`view(tx, month)`, "this one, UTC").
- What is wrong: the kernel checks one `total.limitMinor` against this month and next month of every account in its own zone (`packages/ads/src/guard.ts` lines 664 to 665 on `origin/claude/final-build-tadk`). At 00:00 UTC on the first, December closes and the port is asked for January. Nothing says when January's row of a continuing share is written; only a raise has a time (12:00 UTC).
- Failure: from 00:00 UTC until that row exists, `claimed` and `open` can read 0 while accounts west of UTC are still in December. A re-split in that window gives advertising the whole budget: December's advertising plus December's share can pass the monthly budget. Every month, lead finding then waits "some days" for advertising to shrink. This is not a double spend (the grant still needs room), but it breaks "the monthly budget is never exceeded" and it is the definition that TLFK's `guardView` and KLF1 will be built on.
- Correction: closing month M and opening M+1 with `wanted` equal to the share in force is one transaction. `view` returns the largest claim of any UTC month that an account's this or next month can overlap; a missing row counts as the last share until `finder.share` has decided. Say so in 4.3, Q39.502 and the HANDOVER before it goes to TADS. Add a KLF1 case with an account at UTC−10 and one at UTC+13 over a month end.

### Should be corrected in the same pass

**5. Lead finding stopped alone, or its key switched off, leaves the share reserved and unbooked.** (should)
- Where: Q39.508 (only `advertising.stopped`); design 10 ("`finder.core` off for it" is listed as a way to switch one tenant off); job table 9.7 (`finder.share`).
- What is wrong: a job of a feature that is off is skipped (`packages/jobs/src/run.ts` line 343). With `finder.core` off, `finder.share` never books `charged − booked` and never closes the month, while TADS still calls `BudgetSharePort.view`. `tenant.stop` by staff has no fact in `ShareFacts`.
- Failure: `open` stays for ever and the tenant's money is unusable by advertising until a refund. Charges never reach the ledger, so a later refund pays them back.
- Correction: settling (book, close, release) runs under `advertising.core`, as TADY keeps "money events, refunds and voids" going with its key off. A stop of lead finding alone or the key going off is treated as Q39.508. `view` returns only `charged − booked` when lead finding is not `on`.
- Same family: `ShareFacts.channels` must mean adapters whose `ready()` is null. Otherwise 40 % of the budget is held back from advertising while nothing can go out (before the legal approval, mailbox paused, mode `suggest`), and AI cost runs with no income.

**6. Refund and deletion do not know the share.** (should)
- Where: HANDOVER (TADY items 1 to 5); TADY Q41.520, Q41.522, Q41.524.
- What is wrong: `funds.refund` (staff, any time, guarded only by `spend_open` for advertising days) and `settleFundsForDeletion` refund the lower of `left` and the invoices. `left` still holds approaches charged but not yet booked, and reserved holds.
- Failure: a day's approaches are refunded, then booked into `absorbed`: our loss, on every staff refund or deletion of a running tenant.
- Correction: HANDOVER asks TADY to call a `settleShare(tx)` of the port (book now, release holds) inside the refund's first transaction. Deletion is refused with `advertising_not_settled` while a hold is open.
- Also missing: `packages/server-admin/src/procedures/delete.ts` removes platform rows table by table, and no spec says what happens to `platform.finder_tasks`, `finder_totals` and `finder_stop_links`. Stop links must keep working, since Q39.305 says "for ever": drop the tenant id and keep the key hashes.

**7. The share is not prorated in a first, partial month.** (should)
- Where: design 4.2, 4.3; `ShareFacts.budgetMinor` (9.3); Q39.108; TADY Q41.514.
- What is wrong: the first charge is budget × days left ÷ days in the month. The share is 40 % of the whole budget and is granted "before any advertising account gets a limit".
- Failure: start on the 20th with a budget of 1,000: 367 received, share wanted 400, so lead finding can take all of it wherever capacity × price allows (a price of 5, or the call channel). With fewer than 10 days left, `open` also holds "this month's share again", so about 800 of 1,167 is reserved.
- Correction: the share of a month is `shareBp` of the media collected for that month. Add `monthMediaMinor` to `ShareFacts` and a KLF1 case.

**8. "Renewal: no change" under-collects the next month.** (should)
- Where: HANDOVER TADY item 3; TADY Q41.516.
- What is wrong: `need` is budget ÷ days × days left, but lead finding may still charge `granted − charged`, which is not linear (the mailbox grows 5 a week).
- Failure: budget 1,000; on the 26th advertising has spent 500 and lead finding has booked 100 of 400. `left` 400, `need` 170, carried 230, charge 770. Lead finding then uses its 300 and advertising 100: January starts with 770 for a budget of 1,000. The guard keeps this safe, but the tenant gets 230 less than ordered and nothing collects it.
- Correction: `need` = the larger of the day rule and (advertising's need + `granted − booked` of the open months), through the port.

**9. When the claim happens is contradictory, and a retry is refused as `recent`.** (should)
- Where: design 4.1 step 6 ("ask the guard, take the hold, write the letter") against 4.6, 9.6 and Q39.805 (guard, hold and `sending` in one transaction at sending); Q39.304; Q39.806.
- What is wrong: TLFS reads 4.1 and TLFE reads both. Q39.304 gives `recent` when this tenant has a `finder_approaches` row younger than 12 months, with no exception for the same prospect. Q39.806 puts a letter back to `ready` after a 4xx (greylisting is common) and claims again.
- Failure: built as written, the second claim finds its own row. Every greylisted letter is cancelled and the business is blocked for 14 days (all tenants) and 12 months (this one). Or two builders place the hold at different points and `room()` does not count queued letters.
- Correction: one sentence in 4.1 (the guard is asked when choosing without a claim; the claim with the hold is at sending). Q39.304: a row of the same `prospect_id` is not `recent`, and the claim is idempotent per prospect, with a test for 4xx then success.

**10. A number stays on a call list after a later stop.** (should)
- Where: `autobuild/specs/TLFL/SPEC.md` Q39.901 to Q39.905.
- What is wrong: the guard is asked once, at giving. The entry is a lead record that can wait days for the caller. `finder_known` holds hashes without tenants, so nothing reaches the record when the business stops through another tenant's link, a reply or staff.
- Failure: a person calls a business that said stop.
- Correction: a sweep per tenant asks `stillAllowed` for entries without an outcome (daily, and when the caller opens or records one). A refused entry is marked "do not call" in its fixed text and closed. Add to the TLFL KPI: 0 open entries for a stopped key after the sweep.

**11. A changed `FINDER_KNOWN_SECRET` forgets every stop silently.** (should)
- Where: design 8; Q39.302.
- What is wrong: a missing or short secret stops the module. A different valid one (wrong backup, second environment, re-made at go-live) hashes every key anew.
- Failure: all stops and 14-day locks are gone and nothing notices.
- Correction: at first use store the HMAC of a fixed string in a platform row. Any later mismatch gives `not_available` and an alarm. Add a runbook line on backing the secret up.

**12. The AI's answer alone moves 40 % of the budget.** (should)
- Where: Q39.701; design 4.2 rows 7 and 8; REQUIREMENTS 16 "AI" ("never by the AI's judgement alone").
- What is wrong: `sells_to` comes from one model answer with a knowledge item's id. Code can check that the id exists, not that it supports the answer. KLF5 accepts 1 wrong in 20.
- Failure: a tenant that sells to households has 40 % of its advertising money spent on letters to businesses, automatically.
- Correction: require a second, computed fact (a field of TADA's brief, or the tenant's CRM holding mostly organisations). Or hold the share at a low staff-set ceiling while `sells_to_by = 'ai'`, with a staff task to confirm. KLF5 then counts a household tenant classed as businesses as a failure on its own, target 0.

**13. The tenant's mailbox.** (should)
- Where: design 4.5; C20; C21; Q39.802; Q39.811.
- (a) "Google and Microsoft … both allow a business to write to a business" is too strong. From general knowledge, not re-read: Gmail's programme policy for consumer accounts forbids "unsolicited commercial mail" outright; only Workspace's wording has "bulk". Section 16's "follows their terms" applies. Correction: `finder.mailbox.choose` refuses free-mail domains and requires the address to be on a domain of the tenant; C20 tells the owner that provider terms, not only complaints, are the risk.
- (b) Nothing checks SPF, DKIM and DMARC of the sending domain before the first letter. Correction: add it to `ready()`.
- (c) The bounce brake counts "from 40 on": the first week (25 letters) has none. Correction: also pause at 3 returns in the first 40.
- (d) Complaints cannot be read from a tenant's own mailbox (no feedback loop). The stop-link rate and server refusals are the only signals. Say so.
- (e) Everything is sent unseen by the tenant: default mode is `automatic`, `approve` is staff only, and no tenant procedure shows a letter (9.7). The tenant is the named sender and cannot answer a complaint. Correction: a read-only list of letters sent in its name for the tenant's admin, or put exactly this into C21.

**14. Fable reviews are missing where section 13 requires them.** (should)
- Where: design 12 "Fable"; spec step outlines.
- TLFC S07 (`readShared`) opens the file store, which so far reads only `t/<tenant>/…` (`packages/server/src/adapters/object-store.ts` line 141), to a key without a tenant. That is a change to tenant isolation (point 1); the spec says "No Fable step".
- TLFE holds the transaction where the charge happens (KLF3 "charged twice or without a letter"), which is point 2. It also adds a sending path through a tenant's sealed mailbox; design 15's own attack case "a mailbox of another tenant" lands there (point 1).
- TLFL's "only the caller or an admin; only records this channel made" is a new rule of who may do what (point 1).
- Correction: one Fable review each at TLFC S07, TLFE S15 and TLFL's harden step. The six named are right.

**15. Reductions of what the owner asked for that are not put to him.** (should)
- Where: design 7; `docs/DECISIONS.md` "Part 39 (redesign)"; C19 to C23.
- His request of 16 December (`origin/claude/happy-bell-99l7cl:docs/REQUIREMENTS.md` section 15) said: "everything leadrank does", "every possible source", people as well as businesses, for every tenant. His words of 22 December change who runs it and how it is ordered; they withdraw none of that.
- The design drops: leadrank entirely; every source but one; named people; buying signals; and every tenant that sells to households, which is most US small businesses. Only Google Maps is asked (C23).
- Correction: one more question (C24) listing these four with the default built.
- C19 should also say: the fee percentage is charged on the share as well (TLFM default 1); and an approach that bounces or is never answered stays charged (the kind `shared` is never above 0, so no money goes back).

**16. A second approach after 12 months cannot happen as specified, and approached prospects have no retention.** (should)
- Where: design 8 (unique `(tenant_id, key_hash)` on prospects, `(tenant_id, prospect_id)` on holds, `(tenant_id, prospect_id, number)` on letters; "Kept how long").
- What is wrong: holds and approaches live 25 months. A prospect that was approached and stayed silent has no period at all.
- Failure: after 12 months the guard says yes, but the old hold "gives the same" and letter number 1 exists: either free or blocked, undefined. Address and telephone of possibly one-person businesses are kept without end.
- Correction: state the period for approached prospects (25 months like approaches, then deleted or reduced to the key hash). Say that a new approach is a new prospect row after the old one is closed, or key holds and letters by an approach id.

**17. Platform-wide changes have no record that can be undone.** (should)
- Where: design 9.8 ("Undone from the journal: … a switch … a price"); 8 (`finder_journal` is a tenant table; `finder_prices` has only `set_by`).
- What is wrong: prices, the share rule, switches and catalogue activation belong to no tenant.
- Failure: `journal.undo` has no row for them, against section 16 "Record" and the staff "record of changes across tenants".
- Correction: either a `platform.finder_changes` table (before, after, reason, by, `undo_of`), or name `platform.staff_audit` with before and after as the source and specify `undo` on it.

**18. The scale figures leave out two large terms.** (should)
- Where: design 10 "Load"; KLF9.
- (a) "One worker reads about one page a second" ignores the model call per prospect (Q39.606). That is about 205,000 calls a day at full use, each several seconds, and it must fit in the 14 s slice with the fetch. Three prospects with a 2 s pause per host and three model calls will not fit one slice. Expect two to three times the seven workers, and the provider's rate limit as the real ceiling.
- (b) "Letters: 2.4 a second" counts first letters only. With follow-ups (the design's own 660 letters for about 400 businesses) it is about 4 a second.
- (c) The 15-minute sweep is "one run per active tenant with the feature" unless TADS's `due` exists: 480,000 empty runs a day on `bulk` at 5,000 tenants. TLFS does not need TADS.
- Correction: re-do the arithmetic with the model time; KLF9 records model calls a second; make `due` a stated need or build the sweep as one staff-queue job.

### Notes

**19.** (note) HANDOVER TADY item 2 is right in substance but misdescribes the code. `ledgerView` and the SQL `VIEW` in `packages/server/src/advertising/funds/{ledger,book}.ts` on `origin/claude/final-build-tady` compute received as everything that is not `spent` or `corrected`, so a `shared` row lowers it without a change. What must change is `isWellFormed` (its default refuses), the check `ads_funds_kind_check`, and Q41.503/Q41.523's wording, so that TADYS09 does not write the port's `view` by listing kinds. Say that.

**20.** (note) HANDOVER TADS item 2: `min(budget, ceiling) − claimedMinor` and `received − openMinor` can go below 0 (budget lowered under what is charged; a dispute before Q39.509 runs). The kernel fails closed (guard `unknown_budget`, watchdog pauses: `guard.ts` `isLimit`, `watch.ts` `limitOf`). But the reason shown is wrong. Ask for a floor at 0.

**21.** (note) The check `no-crm-code` (`tools/checks/no-crm-code.mjs`) refuses the word "contact" in strings of `packages/*/src`. The list of general addresses (design 5 names `contact`) and the page chooser (Q39.602 "says contact") need exactly that word. The check reads no `.json`. Say in TLFK and TLFW that these lists are JSON data files, or the builder will drop `contact@` or disguise the word.

**22.** (note) TLFW Q39.607 calls `recordStop` "when TLFG is in `main`", but TLFW does not need TLFG. Make it a need, or give the call to TLFE.

**23.** (note) Q39.810 "permanent: the address is not used again by anybody" has no table. `finder_known` is keyed by domain, telephone and name.

**24.** (note) Q39.202 drops rows "whose sources are AllThePlaces only" and trusts every other source in a monthly import that runs unattended. Keep an allow-list of source datasets with the licence of each; an unknown dataset is dropped and counted.

**25.** (note) Q39.803 does not say that the task `finder.letter` has no tool, how the prospect's quote is passed as data, or that its evaluation cases include injection. TLFW and TLFP say all three. The reach is small: the letter goes only to the site that wrote the quote, and `checkLetter` limits links, prices and claims.

**26.** (note) Smaller points:
- `platform.finder_hosts` has no retention.
- `finder_days.cost_micros` is money without a currency column (CLAUDE.md "Money").
- Q39.206 allows 32 files of 4 MiB in memory per process.
- Prospect reading uses the same robots token as the knowledge crawl (`VanyreBot`); its own token would let a site refuse lead finding alone.
- TLFSS13 (about twenty staff procedures in one Sonnet step) and TLFMS01 (seven changes in part 41's money files) will pass 770 lines. 137 is a floor; expect about 150.

## What a lawyer must confirm before the first letter

1. Roles: tenant as controller with us as processor, although we choose recipients and write the text. Whether we are joint controller for the letters and sole controller for the catalogue.
2. Whether our company must be named in the letter beside the tenant, since we pick recipients and content (Canada's rules on messages sent on another's behalf; CAN-SPAM with more than one sender).
3. Each open row of 6.1 against the law's text, not guidance: Canada's implied consent by open publication, its "relevant to the role" condition and what proof is kept; Ireland's current regulations; France for generic addresses.
4. Whether recognising a legal person by name ending or company number is enough in Sweden, Finland, Norway and the United Kingdom, where one-person businesses need consent.
5. Which country's law applies when address, telephone and domain disagree, or the recipient sits elsewhere. The design assumes the recipient's country.
6. The legitimate-interest balancing test, including the cadence (a business can get a first letter from a different tenant every 14 days).
7. The Article 14 notice for one-person businesses in the catalogue.
8. Calls: US federal and state rules and mobile numbers (finding 3); that B2B calls in Sweden, Finland, Norway and France need no register check.
9. The fixed part of the letter, the stop page and the terms text, per language.
10. The mail providers' terms (finding 13a).

## Checked and found right (what I opened)

- **The `shared` claim.** Q41.503 and Q41.523 do list the kinds and omit it. The port (`funds-port.ts`) is not built: TADY's branch is at TADYS08, and TADS's branch has no code, only its spec. So TADYS09b, TADSS12 and TADSS13 can still take the HANDOVER.
- **If they are built first.** A `shared` row cannot be written (the constraint and `isWellFormed` refuse), so booking fails loudly while `open` keeps the money reserved. Nothing is spent twice. The double spend arises only if someone widens the kind without `view`; TLFMS01's first test is exactly that case. No money port registered means nothing is approached (9.6).
- **Double spend, by hand.** With `view` less `shared`, guard money = received − open, grant ≤ min(budget − limits, received − open − needed), and the lock order `ads_settings`, `ads_months`, `ads_funding`, `finder_shares`: I found no order of raise, lowering, dispute, stop, two jobs or a kill that spends an amount twice or charges the tenant past the money received. A dispute ends in `absorbed`, the guard's figure staying consistent. Lead finding never issues a charge.
- **Charged once.** One hold per `(tenant, prospect)`; `charge` in the transaction that marks `sent`; an unknown fate is never charged; follow-ups are free. Subject to finding 9.
- **Our cost with no price.** Share 0, nothing is read; only planning runs, at most 1 US dollar per tenant and month.
- **The general gate exists** (`packages/egress`, `packages/server/src/adapters/egress.ts`). It refuses private, loopback and link-local ranges including the metadata address, private names, the platform's own hosts and a block list; redirects are checked per hop. `sitePolicy` allows the site's host and its `www` twin on port 443 with no gate redirects. `crawl.ts` follows `Location` itself with the robots rules of each host (4xx allowed, 5xx closed). `crawlUserAgent()` exists. I see no forgery path from a catalogue row; no tenant names an address to read.
- **Inbox facts.** Caps of 60 an hour and 400 a day (`inbox/send/job.ts`); the bounce shape in `classify.ts` and `poll.ts` storing bounces as `skipped`; thread key `mid:<id>` (`email/thread.ts`); `checkEmailSuppression`; the events `inbox.message.stored` and `inbox.identity.opted_out`.
- **Other code facts.** `coreFacts` and `retrieveKnowledge`; `looksLikeInstruction`, `quoteIsOnPage`, `extractPage`; `askModel`, `AI_TASK_SETTINGS`, `ai:eval`; queues `bulk` (2 per worker, 1 per tenant) and `automation` (4, 1); a job of an off feature is skipped; `adminProcedure`, `staffTenantContext`; `OPEN_ROUTE_LIMITS`; `platformAppHost`; `binding/by-keys.ts`; `RESTORE_OUTSIDE` and its HOWTO recipe; `mulberry32`; `splitBudget`; `libphonenumber-js` in the catalog, `tldts` and `fast-check` not yet.
- **Tracks.** Migrations 3900 to 3999 appear on no remote branch. The step tables add up to 137. Every needed track id exists in a catalog file (TINB2 in `autobuild/tracks.json`). The design sections each spec names cover what it builds, except as in findings 9, 21, 22, 23.
- **Law, from general knowledge.** Consent for B2B e-mail in Germany, Austria, Denmark, Spain, Italy, Poland (all closed); opt-out for legal persons in Sweden, Finland, Norway, the United Kingdom, Ireland and for generic addresses in France; CAN-SPAM as opt-out with the advertisement and postal-address duties; Canada's publication rule; the United Kingdom closed for calls because of its registers; a one-person business's data treated as personal. None is plainly wrong. The safe defaults follow from the table except finding 3.
- **Data licences.** The design treats them apart from CLAUDE.md's code list (1.4, Q39.208, Q39.210). CDLA-Permissive-2.0 for Overture "places" and Apache-2.0 for Foursquare rows match what I know; nothing is redistributed, so no share-alike duty arises. Rejecting OpenStreetMap for ODbL is consistent. Credits are planned (39-4, `THIRD_PARTY.md`); Brreg's credit is in Q39.208 but missing from 39-4.
- **C23.** Leaving out Google Maps through a scraper is the safe default under "only the front door", and the question tells the owner he had accepted the cost.
- **Isolation.** Every tenant table in section 8 starts its key with `tenant_id`. Platform tables hold hashes or are listed for restore. Cross-tenant facts pass through `platform_api` functions, with no join of schemas. `stopped`, `recent` and `known` reach no tenant procedure (Q39.311). A tenant sees its own counts once a day, and rule 5 keeps a floor of 200 places.

## Not checked

- Overture's December 2026 schema, sizes and release cadence; the dated EDPB guidelines; any legal source itself.
- Parts 43, 44 and 46 (designs on other branches): `registerAutomation`, `defineRules`, the hard limits.
- The inside of the TADS, TADA, TADI and TADP specs beyond the lines the HANDOVER names; TADK's guard beyond `funds.ts`, `guard.ts` and `watch.ts`.
- Whether TINB2 changes the inbox files TLFE edits.
- `autobuild/PLANNING.md` conformance line by line.
- The old design on `claude/happy-bell-99l7cl`, beyond its REQUIREMENTS section 15.
- The 8 US cents per approach. It looks low by up to half if four pages of 8,000 characters go to the model per site.
- No simulation was run; the money cases above are worked by hand.

cut into tracks: after the blockers

---

<!-- The same reviewer, second look, at head cff298303 (the corrections of the first review), 22 December 2026, with the points the TADY track raised on HANDOVER.md. -->

# Second look at part 39

Head `cff298303`, read-only; nothing in the repository was changed. The four blockers of the first review are closed. Two new blockers remain, both small in text: the rule that gives lead finding the whole budget, and the share port's contract in HANDOVER.md and design 9.6. TADY's points are right; they are judged one by one below.

## Findings, most serious first

**1. Blocker: rule 6 can take the whole budget by a loop.**
- **Where:** design 4.2 rule 6 and 9.3 `adPlatforms`; TLFM Q39.503; HANDOVER TADA 1 and 3.
- **Wrong:** the fact "no advertising platform can be used" is `choosePlatforms`' `use`, which TADA 1 makes run on the budget less the share. The fallback is the number of accounts in use.
- **Failure:** a new order, whom it sells to confirmed by staff, mailbox ready, managed accounts still `preparing` (a skip reason in Q41.1409). `use` is empty, so rule 6 applies at once, because the share of an order that starts both begins at once and is granted before any account gets a limit. The planner then sees a budget of 0, chooses nothing, and the count stays 0. It stays at 100 % whenever capacity × price reaches the budget (a 500 dollar budget at 2 dollars a letter). The same happens on a first of the month to a running tenant whose only account is not ready that day.
- **Correction:** drop rule 6 as an automatic rule; "all of it" exists only as a share set by staff (rule 2). TADA 3's count is then not needed. If it must stay: count platforms that are not `not_possible` at the whole budget (TADA's list for `registerWantedPlatforms`), treat unknown as "not 0", and add a staff task.

**2. Blocker: the share port's contract.**
- **Where:** HANDOVER "The port"; design 9.6; TLFM Q39.502 and Q39.508.
- **Wrong:** the comment "After the locks on ads_settings, ads_months, ads_funding" is a duty TADY cannot meet. Nothing says `view` only reads, that `settle` can be repeated, or where the port is registered (no line in the TLFM spec).
- **Correction:** the texts under TADY's points 1, a, b and c below.

**3. Should: the second sum of granting is circular as written.**
- **Where:** design 4.3 "Granting" item 2; TLFM Q39.504; TLFK Q39.109.
- **Wrong:** "the row gets the smallest of `wanted` and … less what this row has granted and not booked yet".
- **Failure:** read literally, in the normal state (advertising keeps exactly `open` free) the sum is 0 on the day after a full grant. `granted` falls to `charged + reserved`, returns the next day, and letters go every second day. Budget 1,000, advertising needs 500, granted 300 of wanted 400: the grant swings between 200 and 300.
- **Correction:** write it as a bound: `granted ≤ booked + received − advertising's funds need − what the other rows keep open`, and `granted ≤ min(budget, ceiling) − Σ max(limit, spent and still to spend)`. Put one worked case in TLFKS02.

**4. Should: tenants whose advertising accounts are connected, or who have none.**
- **Where:** design 4.2 ("of the money collected for that month"); HANDOVER TADS 3 and TADY 3; TLFZ Q39.1203.
- **Wrong:** TADS passes TADY only the managed part (Q41.1130: budget less the limits of connected accounts, nothing when no managed account exists), so TADY's `monthMedia` is that part. The share is then a percentage of an amount that itself depends on the share.
- **Failure:** at the order no share exists, so the port is not called and nothing is collected. Later only a person may call `setBudget`. Such tenants never get money for letters, or, at the next budget change, 40 % of 40 %. Read the other way, TADS collects the whole budget while the tenant also pays the platform.
- **Correction:** the percentage is of TADS's budget in force (the tenant's row in `ads_limits`, with the ceiling) times the part of the month that is paid. HANDOVER TADS 3 must say which amount is collected at the order, and what a tenant is asked to pay when the share later exceeds it. Simpler for a first version: share 0 without prepaid money, and Q39.1203's two cases moved to a later part.

**5. Should: a release that changes a fixed text costs every tenant of that country the month.**
- **Where:** design 5 (hash), 4.2 ("what a person did counts at once"); TLFG Q39.312; TLFM Q39.503.
- **Failure:** a corrected comma in the Swedish letter voids the approval. The channel is not ready, the share is 0 at once, and after staff approve again the share is a raise that waits for the first.
- **Correction:** a voided approval stops the letters at once (the guard does that) and counts for the share like the brake, after 7 days; only a withdrawal by a person counts at once. Add a check with the hashes pinned in a file, so a release cannot change one unnoticed.

**6. Should: HANDOVER is not exact enough in five more places.**
- **Kind `shared`:** see TADY's point 2.
- **Months:** five callers each work out `months` (guard input, split, TADA, TADP, renewal). An empty list (no account yet, the planner's first run) gives claimed 0, and the first run fails as TADA 1 fears. Give one helper in TADS that returns at least the present and next UTC month, and say that TADY uses `openMinor` only.
- **Step ids:** the plan on `final-build-tads` has split steps (12a/12b, 15a to 15c, 19b to 19d, 25b/25c), and the terms text is in TADSS07a, not TADSS19. No TADS step is built yet, so everything can still land.
- **TADY 4, "the budget less the share":** say that the share is `claimedMinor`.
- **Stop:** say that TADS sets its own stop before it calls the funds port's `stop`, so `advertisingStopped` is true whenever TADY counts days after a stop.

**7. Should: `running(tx)` and `isOff(tx)` are two definitions.**
- **Where:** TLFM Q39.505 against Q39.502; TLFS line 40.
- **Failure:** with the key `finder.core` off, `view` already frees the share, but a letter job in flight can still take a hold if `running` does not ask the key. That letter is our loss.
- **Correction:** `running` answers a reason whenever `isOff` is true.

**8. Should: two Fable reviews are missing in TLFN.**
- TLFNS04 builds `finder.answers.stop`, a tenant permission with an effect on all tenants. TLFL has Fable for the same kind of rule.
- TLFNS08 moves the split of money. TADP's `split-accounts.ts` is Fable for that reason.

**9. Should: a "no" said to the tenant without an answer by mail.**
- **Where:** design 4.7; TLFN Q39.1009.
- **Wrong:** `finder.answers.stop` needs a lead with origin `lead_finding`. A business that telephones the tenant has none, and the reminder goes out five working days later.
- **Correction:** a tenant procedure that takes an address, domain or number, matches it only against this tenant's own approach keys, and always answers the same.
- **Also:** both readers see only "the text above the quoted letter". An answer written below or between the quoted lines is read as a lead. Read the new text without the quoted lines.

**10. Should: letters from a mailbox of a tenant that never accepted the terms that name them.**
- **Where:** design 4.5, line 1002.
- **Wrong:** a tenant whose advertising already runs gets lead finding through `tenant.start` under the old terms.
- **Correction:** `ready` asks for the terms version that names lead finding, or `finder.mailbox.choose` records the agreement.

**11. Notes.**
- A stop pressed by a tenant is for ever and for all, so a tenant can keep others from its leads. Record who pressed it (as an HMAC) and alarm on the rate.
- `finder.answer` is the one AI cost without a brake, and a business can answer a thousand times. Cap the text length and the judgements per prospect and day; above the cap the business is quiet and the tenant gets the task.
- Booking (Q39.506): read the amount and `n` after the locks, and raise `booked` only by what `bookEntry` wrote. A key that exists writes nothing and is no error (`planBooking`).
- West of UTC, approaches of the first hours of a new UTC month fall into the account's old month (see the money walk).

## TADY's points

1. **Locks: right.** TADY's code locks only `ads_funding` (`lockFunding` in `book.ts`), and `ads_settings` and `ads_months` are TADS's tables. Text: "The caller holds the row lock on `ads_funding`; TADS's callers took `ads_settings` and `ads_months` before it. `view` and `settle` lock nothing but `finder_shares` and finder tables after it, and call nothing that locks (`budgetShareChanged` and the watchdog run later, in a transaction of their own)."
2. **Kind `shared`: right.** The check also stands in `packages/db/src/schema/tenant.ts:2083`, and `packages/db/test/ads-funds-tables.test.ts:129` lists the kinds. Also `funds/types.ts` (`LedgerKind`) and the test oracle `ledger.reference.ts`, which lists kinds for `received` and would accept a `shared` row of any sign. Migration 4107 is right: it is free, in TADY's block 4105 to 4109, and migrations are additive. TLFM's step 1 then writes none.
3. **The comment in `FundsPort` stays: right.** TADS Q41.1102 and TADYS09b compare it word for word. Text below the block: "`receivedMinor` is `ledgerView`'s: everything but `spent` and `corrected`; a `shared` row lowers it." Q41.503's own wording is corrected, and the test "book a `shared` row, `view` falls by it" stays.
4. **The renewal's need: right.** With the 7-day guess, January is short by what advertising spends from the last booked day to the end of December, about 12 days. The guard's funds check means it only pauses early.
   - **TADS's way** (0 booked for the day before an account's first day) holds in the code: `planSpend` writes a `spent` row with 0 "so that the day is remembered".
   - **Two conditions to write down:** TADS books every day of an open managed account, also with 0; and TADY's window is longer than the settling lag (14 days, not 7), or day 8 falls back to "none".
   - **Default without a share port:** today's rule, unchanged.
- **a. Right.** Text for TLFM Q39.502: "`startBudgetShare()` in `createApp`, `createAdminApp` and `registerServerJobs`; a test starts the staff app and finds the port."
- **b. Right.** Q39.502 only computes, and a month without a row is counted, not written. Text: "`view` reads only; only `settle` writes, and its caller holds `ads_funding` for update." PostgreSQL would abort one of the two callers rather than wait for ever, which on the claim path is still a failure.
- **c. Right.** `settle` runs in the caller's transaction; repeated after a commit it finds `charged = booked`.
- **d. 'open' is the safe default.** Extend the test to "`shared` rows exist, or the tenant has the key `finder.core`": on the first day nothing is booked yet. Without a stop it never ends, which is right for a staff refund.
- **e, corrected version: acceptable.**
  - **Bounded: yes.** After a stop `hold` refuses (Q39.505: `running` asks `advertisingStopped`; TLFE claim step 4; TLFL Q39.902). Only holds taken before the stop can still be charged: one letter per mailbox in `sending`, one call entry per hand-over in flight.
  - **Worst case of a defect:** `granted − booked` of the open rows, never more than the share. The later booking cannot fail: the ledger writes `absorbed` (`absorbedBy`).
  - **35 days is enough.** By Q39.507 a hold ends within a day, and the planned refund comes after 7 or 30 days.
  - **Add:** raise the alarm when 'open' is two days old, not only on day 35.

## The four blockers

1. **Stop by reply: closed.** Design 4.7, TLFN Q39.1002 and Q39.1009, TLFG Q39.307. The business is quiet first, two readers judge, it runs under `inbox.core`, and a daily search catches what was missed. Opened: findings 9 and 11.
2. **Approval: closed.** Design 5, TLFG Q39.312, TLFK Q39.106. It is the guard's first question on every system, a row per country and channel with a hash, and no variable is left (`FINDER_TERMS_READY` appears nowhere). Opened: finding 5.
3. **Calls in the United States: closed.** Design 6.2, Q39.106, Q39.903; an open row without an official source fails the tests.
4. **Months: closed.** Design 4.3, Q39.502 to Q39.507. "Three or four months" is right for UTC−10 and UTC+13. Closing and opening is one transaction at 12:00 UTC. Unpaid and late months keep nothing open. Opened: findings 3 and 4.

## The money, walked

Walked by hand: a raise, a lowering, a planned refund, a refund by staff, a dispute, a stop, lead finding stopped alone, the key off, two jobs, a kill between writes, a first partial month, the renewal with the new need (the example gives 1,000), and an unpaid and a late renewal.

- **Spent twice:** no order found. Grant and guard are serialised by `ads_funding`, hold and lowering by the row of `finder_shares`.
- **Charged past the budget:** no. The charge is `budget − carried`, at most the budget.
- **Findings 5 to 9 of the first review:** closed, with the limits named in findings 4, 6 and 7 here.

A simulation of my own reading of 4.3 (grant read as in finding 3), hourly from November to March, both sides greedy, 20 configurations × 14 seeds:
- **Spent over paid in:** 0 everywhere. This included unpaid and late renewals, a raise on 20 December, a lowering on 30 December and one at 06:00 on 1 January.
- **Accounts in UTC:** 0 over budget.
- **One account at UTC−10:** in the account's own month, up to 18.6 % over the budget in this greedy model (8 approaches an hour). That is what lead finding charges between 00:00 and 10:00 UTC on the first. At the design's pace (30 letters a day, in the recipients' working hours) it is a few approaches.
- **Part 41 alone** shows the same kind of overlap between accounts in different zones in this model. In the UTC month of the invoice, lead finding never passes its grant.
- **Not in the model:** refunds, disputes, stops, kills, concurrency.

Files are in /tmp/claude-0/s/628264993050/scratchpad/review-d39:
- sim.py

## The three differences

- **a. Holds for a stop for ever.** A website's "no" that only the AI saw refuses for this tenant only; every tenant asks the same question again. Suggestion: when the quote stands on the page, keep the business quiet for all for 12 months (`quietBusiness`), which is not for ever.
- **b. Holds.** A hold open at switch-off can still become a charge. While off no new hold may be taken (finding 7), so `reserved` only falls.
- **c. Holds.** `defineSchedule` throws "a staff job cannot be scheduled" (`packages/jobs/src/registry.ts:198`). `fleet/tick.ts` exists, runs every 30 seconds and from the admin cron, and `enqueueJob` is usable from staff code.

## Checked and found right

- **TADY branch** (at TADYS09a): `ledger.ts` (`ledgerView`, `isWellFormed`, `absorbedBy`, `planBooking`, `planSpend`), `book.ts` (`VIEW`, `lockFunding`), migration 4105, the schema, the table test, the reference oracle, the step file TADYS09b.
- **TADY spec:** Q41.514 to Q41.525.
- **TADS:** spec Q41.1130 to Q41.1135 and Q41.1102, the plan's step titles, TADSS12b, TADSS13 and TADSS07a. The fixtures do not move with no port registered.
- **TADA:** Q41.1409, Q41.1410, Q41.1424; `gatherBrief` and `readBusiness` exist.
- **TADP:** Q41.1320, `meta_data_rule`.
- **Kernel:** `watch.ts` `isOver` and `limitOf`.
- **Part 39:** 147 steps equal the sum of the twelve step tables; the nine Fable reviews named are in the specs; automatic mail is stored as `skipped` by the inbox (`classify.ts`).

## Not checked

- The other corrections of the 26 (catalogue, reading, mailbox rules, retention, scale figures), beyond what is named above.
- The law, again.
- TADI and TADV.
- Whether TADS books days before they are settled.
- Any code of TADS, TADA or TADP: none exists.
- No build or test was run.

cut into tracks: after the blockers

## Last look at part 39

Head `b63a8b60a`, read-only. Both blockers of the second look are closed, and I found no new one. Seven small text points remain, listed at the end; none of them needs to hold up the cut.

One thing I could not check: commit `1b4af609b` is not on `origin/claude/final-build-tady` (after a fetch it stands at `c78c38bbc`). TADY's plan is judged from your description only.

### 1. Rule 6: closed

- Design 4.2 now has eight rules; "all of it" exists only as a share staff set (TLFK Q39.108 says the same).
- `adPlatforms` appears nowhere any more: not in the design, the twelve specs, HANDOVER.md or DECISIONS.md.
- HANDOVER TADA 3 exports only `gatherBrief` and `readBusiness`.

### 2. The port's contract: closed

HANDOVER "The port", design 9.6 and TLFM Q39.502 and Q39.508 now say the same thing:
- `view` reads only; only `settle` writes, and its caller holds `ads_funding` for update.
- Neither locks anything but `finder_shares` and finder tables after it, and neither calls anything that locks.
- `settle` can be repeated.
- `startBudgetShare()` is in `createApp`, `createAdminApp` and `registerServerJobs`, with a test that starts the staff app.
- `budgetShareChanged(db)` runs in a transaction of its own (Q39.504). The crash between the three steps is repaired by the daily run.

### 3. `paidDays`, connected accounts, "no managed account"

**(a) `paidDays` is right against TADY's code and closes the circle.**
- `ads_charges` has no paid time today, and a charge of 0 writes no ledger row, so the new column `paid_at` is needed. 4107 is free in TADY's block.
- `stopped_at` exists in `ads_funding`. `windDown` sets it, also for a first charge that stays unpaid (`sync.ts`), and `set-budget.ts` clears it at a new start.
- The share is now percentage × TADS's budget in force × days ÷ of. Nothing in it depends on what was collected.
- One sentence is wrong against the code: HANDOVER TADY 1 says `paid_at` is set "in `applyPaid` … and for a void charge whose money came". `applyPaid` throws for a void charge; that path is `countVoid` in `sync.ts`.

**(b) Share 0 with any open connected account: right.** Its reason holds: with Q41.1130 the collected amount is the budget less the connected limits, and only a person can make a charge. It costs mixed tenants lead finding for now; C19 tells the owner.

**(c) "No managed account" is no reason for 0: right.** At a new order the money comes first; with no managed account advertising's need counts 0 in bound 2 and bound 1 leaves the whole budget, so the share is granted and TADA then splits the rest.

**Orders of events, by hand:** new order with accounts still preparing; order on the 20th; fewer than 10 days left; renewal paid early, late or never; stop and new start in one month; a dispute (TADY winds down, `hold` now refuses with `not_paid`); a tenant connecting its own account while lead finding runs; a charge under Stripe's floor (recorded as paid with 0).
- None spends an amount twice or charges past the money received.
- None leaves money for letters with nothing collected: bound 2 ties every grant to `received`, whatever `paidDays` says.

**Simulation:** my model already used budget × paid days ÷ days for a tenant with managed accounts only. I ran it again with a check on the grant: 20 configurations × 12 seeds, zones UTC, −10, +13 and both.
- Spent over paid in: 0 everywhere.
- Connected accounts are not in the model; there the share is 0 by rule.

Files are in /tmp/claude-0/s/628264993050/scratchpad/review-d39:
- sim2.py

### 4. Granting: stands still

- The two bounds are on the whole amount; the example gives 400 from the first day on (bound 2 is 0 + 1,000 − 500 − 0 = 500).
- In the normal state bound 2 is at least `wanted`, because the guard keeps the row's own `open` free.
- In the simulation a grant asked twice never moved, and from day 4 of a paid month it never stood below `wanted`.

### 5. HANDOVER TADS 10 (accepting newer terms): safe, with two sentences added

- It must be **the current `TERMS_VERSION`**, as `start` checks today (Q41.1140), not "a newer" one. Otherwise a client can store a number whose text was never shown and pass `TERMS_NAME_FINDER`.
- "Changes nothing else" should name what that means: no `advertising.started` (it would start the pending 10 % and a planner run again), no settling of funds, and no new agreement on the fee. The fee stays with TADY's `setBudget`, although the version carries the fee after the dot.

### 6. TADY's two points and the test key

1. **Which months for the renewal's need.** HANDOVER TADY 4 is right, and TADY's plan gives the same result. `openMinor` does not depend on `months` (the port's comment: they decide `claimedMinor` alone). For `claimedMinor` the present month is the right one: the need is about the rest of this month. One call with the present month is enough.
2. **Alarm from day 7 instead of day 2: acceptable.** That leaves 28 days before day 35. HANDOVER TADY 5 should say "from the first time the job looks after a stop". Part 39 sees it earlier: add to Q39.507 that a hold `fate` cannot end after two days raises a staff alarm.
3. **`finder.core` out of the test plans: right.** `TENANT_FEATURES` in `packages/server/src/testing.ts:90` takes every key that is not excluded by name; TADY's branch excludes `advertising.*` there. No spec of part 39 names the file. The step that adds the keys must exclude `finder.*`, and tests switch it on by override where the port is registered.

### Small text points left

1. HANDOVER TADY 1: `paid_at` for a void charge is set in `countVoid`, not `applyPaid`.
2. HANDOVER TADY 5: the alarm day, as in 6.2 above; Q39.507 gets its own alarm.
3. HANDOVER TADS 10: the two sentences of point 5.
4. `testing.ts`: as in 6.3 above.
5. HANDOVER TADS 6: say that `budgetMinor` is 0 when no budget is in force. Q39.503: say that TLFM passes `monthBudgetMinor` 0 for `not_prepaid`, since `ShareFacts` has no field for it.
6. HANDOVER TADY 4, a remainder: a first account that starts between the renewal (five days before the month) and the month's end is still taken for "none". The next month is then short by those few days of slow-start spending, and advertising only pauses early. One sentence closes it: "none" only when the newest `first` charge is also older than 14 days.
7. The pending 10 % is also claimed for a tenant with a connected account, until the first decision. Its first split is 10 % low for some minutes and `budgetShareChanged` corrects it.

cut into tracks: yes
