# TADCS12a · The claim, and the right account or nothing

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: first run `node
  autobuild/steps/tadc-checks.mjs names`: it prints what TADCS01 found to differ; the merged code wins over this brief. A
  behaviour that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1713, Q41.1714. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1713 Q41.1714`

## Outcome

A batch of results leaves the table for one account and one target only when everything that was true at the scan is still true
now, and every row that may not go says why and when it is looked at again.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4.5 4.7 4.8 4.9 4.10 4.13 4.11 4.15 4.25
  4.29 4.33 4.35 4.37 4.38 5.consent 5.value` (of `autobuild/steps/TADC-common.md`; "section" and "default" below mean its
  sections and the points of its section 4)
- with `req`: Q41.1713, Q41.1714, Q41.1710, Q41.1712
- `packages/server/src/advertising/results/{consent,payload,value,rules,order,match,people,origins,targets,ties,switch}.ts`
- `packages/server/src/advertising/accounts/` (rows and states), `core/{clock,alarm}.ts`; the function for the billing stage;
  `packages/server/src/money/rates.ts` (`rateSourceFor`)
- `packages/server/src/advertising/changes/claim.ts` (how TADS claims: the lock order)

## Owns

- `packages/server/src/advertising/results/claim.ts`
- `packages/server/src/advertising/results/look.ts`
- `packages/server/src/advertising/results/account.ts`
- `packages/server/test/advertising/results/claim.test.ts`
- `packages/server/test/advertising/results/account.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- Three functions in this order; no record is read while a row is locked.
- **`lookAtBatch`**, no transaction: first `startOf` on the feed and `people_shape` against the binding of now; **on a gap, on a
  difference (it empties `people_done` as the scan does: default 35), while `people_done` is false, or when the feed cannot be
  read to its horizon in this run, nothing is claimed** (default 5: a lead may have changed unseen); the scan mends it. Then
  rows that are due (`ready`, `doubt`, `waiting`: default 9) of **one account, one target, one `batch_size`**, at most
  `min(maxResults, 200, batch_size)`. People brought up to date, also with the feed's changes since `feed_cursor`, which stays.
  Sale, person and leads read by the bound role; the person matched **anew**; new leads linked. Still won (or, for `qualified`,
  still one of the options, `won` or `lost`), else `not_won`, `not_qualified`; **won again before anything was sent: `won_at`,
  `ready_at` and, without a `qualified` row, the origin anew (default 29)**; the value with the rate of the day of `won_at`.
  `ambiguous`: default 13.
- **`claimBatch`**, one transaction: lock (`for update skip locked`), then from rows read now: state; feature; `resultsOff`;
  billing stage; **consent from the origins of all leads that count for a "no" and from `ads_result_denied`** through
  `mayLeave`; campaign, ad group, ad copied anew; `tooOld`; the account; `holdsTarget`; **`tieHolds` for the ad group as it was
  just copied** (LinkedIn: only `tied` goes, else `waiting`, `target`; an ad group that is not ours yet: default 33);
  `order.ts`; and while `maybe_taken` is set `mayRepeat`, whatever state the row came from. All right: `sending`, `attempt + 1`,
  a new `claim_id`, `sending_at`, `maybe_taken` where null, value, target, `sent_external_id`, `sent_with`; `first_sent_at` at
  the first claim and never again.
- **`lookAgain`**, after the commit, right before the request is built: a record that is gone or has another `version` is taken
  out. `maybe_taken` as it was **before this claim** decides: null: back to `ready`, `maybe_taken` null again and
  `first_sent_at` when this claim set it, or, gone, `skipped`, `erased`; set: `doubt`, due at once, or, gone, `unsure`,
  `erased`. The e-mail and phone used are those of this look; they live in memory only.
- **While `maybe_taken` is set** the row goes only to the `target_id` and `sent_external_id` it was sent to; anything else that
  forbids sending ends it `unsure`, never `skipped`, never in a second place. **An account connected again with the same
  `external_id` is the same place** (defaults 11, 15).
- `account.ts`, `accountFor(tx, row, now)`: the origin's account row of this tenant; none: `no_account` (the only account is not
  guessed); closed: the active row with the **same platform and `external_id`**, never another, and at LinkedIn the ad group is
  named by its object under that account (default 15); not `active` or not usable: `waiting`, `account`;
  `ads_route_since(platform, 'account', external_id, tenant)` not later than `origin_at`: else `account_moved`; null: `waiting`.
  For a `won` that follows: `placeOfWon`.
- `waiting`: `nextLook(reason, looks)`, `looks + 1`; `tooOld` is asked first at every look, so nothing waits for ever.
- **Verify again once merged**: the states of an account, `held_since` after a new connection, the billing stage.

- **From the review of TADCS09a.** `personAround` can answer `{ kind: 'look' }` for a sale that has a row (a sixth lead of the address came, or the address went). It never means that nobody said no: nothing is claimed for that row. `ambiguous` ends as default 13 says; `no_lead` and `no_address`: `skipped` with that word, in question `unsure`. A test each, the sixth lead with a `denied`.
- **From the review of TADCS09a.** For the kept "no" `findDenied(tx, hashes)` is asked again in the claim, with `keyHash` of `personKeys(addressesOf(…))` of the sale and of every record in `noLeads`, `others` and `personRecord`, computed in the look and kept in memory only.
- **From the review of TADCS09a.** `phones` of `mayLeave` are those of the sale and of every record in `noLeads`, `others` and `personRecord`, by `addressesOf`. A record that cannot be read any more between the match and this read is not one without a number: the sale is matched again.
- **From the review of TADCS09a.** The amount of the sale goes through `amountOf`.
- **From the review of TADCS09a.** Read also `people-table.ts`.

## Done when

- `claim.test.ts`: two workers over 400 rows, each row in one batch; every check of the claim refused once, for a row in
  question and not, the tie among them (no row, `tying`, `refused`, an ad group that changed since the tie); a record changed
  and one deleted between claim and look; a feed with a gap, a people table not full, a person type changed since it was filled:
  nothing is claimed; a `qualified` that waits for staff lets `won` go after 24 hours and then ends `after_won`; won again with
  another advertisement between
- **every row of `oracle/doubt.json` that says `decidedBy: claim`**, set up in the tables and named by the test, counted;
  together with those of TADCS04 none is left
- consent taken back after the look and before the claim, on another lead of the person, on a lead made meanwhile
- `account.test.ts`: moved to tenant B before the click, between click and sale, lost and got back; two accounts of one tenant;
  an origin without account; an id of B in a row of A
- what is measured and said: the longest time between the last look at a "no" and the request
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/claim.test.ts packages/server/test/advertising/results/account.test.ts`, `pnpm kpi:k1
  --gate`, `node autobuild/steps/tadc-checks.mjs attacks TADCS12a`, `node autobuild/steps/tadc-checks.mjs scope TADCS12a`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by
  you**

## Out of scope

- The request, its answer, the job (TADCS12b).

## Review

By an agent that did not see the work, on Opus at high effort. Lock order against TADS's claim (deadlock), the gap between the
look and the request, and every branch that ends a row in question as something else than `unsure` or `sent`. Do not run the
full `pnpm verify` (section 1).
