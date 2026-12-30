# TADSS13c · Which protection a managed account has

- Mark: needs TADK and TADSS13b. Exactly: `CAPABILITIES[…].managed.hardLimit` of `@erp/ads`; `registerBalance`, `registerCapUnits` (TADSS07d); `capFacts` (TADSS13b). Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs")
  first; the merged code wins over this brief.
- Requirements: Q41.1135, Q41.1164. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1135 Q41.1164`

## Outcome

For every managed account the server can say which second net holds beside the guard, and "nobody knows" is an answer of its own that starts nothing.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it; section 12, "Which protection a managed account has")
- packages/server/src/advertising/limits/{cap,balance,cap-units}.ts, binding.ts, accounts/rows.ts, changes/journal.ts (`WAIT_REASONS`, `wakeWaiting`)
- packages/ads/src/capabilities.ts (`managed`)

## Owns

- packages/server/src/advertising/limits/protection.ts; changes/journal.ts: one line in `WAIT_REASONS`, one in `WAITS_AFTER_SENDING`
- packages/server/test/advertising/limits/protection.test.ts

## Do not change

- `limits/cap.ts`, `limits/balance.ts` but for an export.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `protectionOf(tx, { accountId, now }): Promise<'limit_and_guard' | 'guard' | 'unknown'>`, null for a connected account, by the rule of contract section 12. The bindings and `read` of a balance are asked **before** the transaction (`protectionFacts(db, accountIds, now)`), the answer is worked out inside; no request and no job is made here.
- `RAISE_READING_MINUTES` = 60, the one constant for every reading a raise stands on (figures of an account's cap, balance): exported here, used by TADSS13b's rule through its argument, by TADSS15c and by the fresh copies.
- **A balance older than that from `askedAt`, from the future, or null: unknown.** `read` that throws or does not answer within 5 seconds: null.
- `limit_unknown` joins `WAIT_REASONS`. `balanceRead(tx, { accountId, now })`, exported for the filler (TADM): wakes what waits for `limit_unknown` in that account (`wakeWaiting`) and makes `end_days` due.
- **A cap platform that is not confirmed (`capUnitsConfirmed`, TADSS07d) is `unknown`**: no first cap can be applied there, so no managed start and no raise (`waiting`, `limit_unknown`, `next_at` in 60 minutes); `status` gives this reason. `limit_unknown` also goes into `WAITS_AFTER_SENDING` of the journal: a cap whose platform is no longer confirmed when its step is about to leave goes back from `sending` (TADSS10c). Running campaigns go on; caps wait, pauses and lower budgets leave (contract section 12).

## Done when

- **a table**: cap platform with `capAvailable` true, false, throwing, never answering; one that is confirmed, not confirmed, without a filler; no reading of the cap yet, one, one without a limit where that means `endless` and where it means `nothing`; balance platform with a balance asked for 59 and 61 minutes ago, one minute ahead of us, null, throwing, no filler; LinkedIn; a connected account: null
- old, null, then known: a held change is woken by `balanceRead` and by nothing else; another account's is not
- **planted**: unknown read as `guard`; the instant of receipt taken for `askedAt`; a balance from the future accepted: each turns a test red
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/limits/protection.test.ts` passes
- `node autobuild/steps/phases.mjs` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS13c` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Holding a change and calling `refresh` (TADSS15c); showing it (TADSS25c, 26a, 27).

## Review

By an agent that did not see the work, on Fable at high effort. Find an account that starts although nobody knows its limit, and one that never starts although everything is known. A reviewer does not run the full `pnpm verify`
(contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: what counts as known, and that unknown never reads as a protection (money). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS13c | second look at what counts as known, and that unknown never reads as a protection (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS13c'` |
```
