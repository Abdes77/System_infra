# TADSS25a · The forms of the procedures, whole, for the screens

- Mark: needs nothing but TADSS25b. It fixes types; no handler, no migration, nothing that answers a request. TADU1 and TADU2 build screens against it.
- Requirements: Q41.1185, Q41.1186, Q41.1187. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1185 Q41.1186 Q41.1187`

## Outcome

Every procedure of this track has its final input, answer and errors, complete for its screen: no screen needs a second call that only the server could
make, and "unknown" is never shown as 0.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/api-contract/src/schemas/advertising.ts, packages/api-contract-admin/src/advertising/schemas.ts (TADSS25b: **extend these, make no second set**)
- docs/design/part-41.md section 12 and 8.1, 8.2; packages/api-contract/src/{meta,errors}.ts, contract/schedule.ts (the pattern)
- contract sections 8 and 14; packages/server/src/advertising/report/{report,figures}.ts, core/terms.ts (`termsText`), funds-port.ts (`summary`)

## Owns

- packages/api-contract/src/schemas/advertising.ts, src/contract/advertising/core.ts (new); packages/api-contract/test/advertising-schemas.test.ts
- packages/api-contract-admin/src/advertising/{schemas,tenant,plans,changes}.ts, test/advertising-schemas.test.ts; export lines

## Do not change

- packages/server: nothing (contract section 14 and 8 are only read). The new members of a row of the report are filled by TADSS07d.
- contract/index.ts of either package: **the contracts are written and exported, not mounted**, so no handler is missing and nothing answers. TADSS25c, 26a and 26b
  mount them with their handlers.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

**Words.** `feeMinor`, `feePercent`, `taxMinor` are what the customer pays **us**. A platform's own fee is `platformFee…`, staff only (contract section 11).
Null means "nobody can say"; every such member says so in its comment. Each contract names its feature: `advertising.core`; `stop` and `accounts.disconnect` `core` with
`lockExempt` (contract section 8); staff `admin.core` with the permission of Q41.1187.

Tenant (`contract/advertising/core.ts`), beside what stands there:
- **`budget.quote`**, new (effect `read`): input `{ amountMinor, currency }`; it charges and stores nothing. Answer `{ monthly: Charge, connectedMinor, now: Charge | null, kind: 'first' | 'raise' | 'none' | null, chargedBy: 'budget.set' | 'start' | null,
  feePercent, minimum, ceiling, notKnown }`, `Charge = { mediaMinor, feeMinor, taxMinor: | null, totalMinor: | null, currency }`. `monthly` is what **we** collect, `connectedMinor` what the customer pays the platforms itself. `now` is what is charged at once,
  for a raise and a restart too, what is left over taken off. `totalMinor` holds the tax; it goes back as `maxTotalMinor`. **`notKnown`** (contract section 14) names why a member is null. Errors: `advertisingBudgetSetErrorSchema`, **the very enum of `budget.set`**.
- `budget.get`: `budget` (in force); `asked` (wanted, not yet paid) or null; `feeMinor`, `feePercent`; `funds` gets `currency`; `ceiling: { amountMinor, currency }` in place of
  `ceilingMinor`, in the budget's currency, without a budget in the ceiling's own; `minimum` or null; `only` (the one platform chosen at the start, null: all);
  `mayOrder` (the caller is an admin); **`openCharge`**: `{ amountMinor, taxMinor: | null, currency, because: | null, paymentUrl: | null } | null`, for an admin alone: to everybody else it
  is null, and only the need `pay` of `status` says that something is open; **`terms`** in place of `termsVersion`: `{ version, ready, paragraphs: { key, text: localizedText }[],
  accepted: { version, at } | null } | null`, the text as language maps (`localizedTextSchema`), LinkedIn's two paragraphs among them (keys `linkedinPolitical`, `linkedinDiscrimination`).
- `budget.set` takes `maxTotalMinor: | null` too; its answer gets `currency`, `taxMinor | null`, `charged` (what really left, 0 when it only stored), `heldBy` (a code of `chargeRefusal` or null), `notKnown`; the shared enum gets `total_changed`, with the new total beside it.
- **`start`** takes `{ termsVersion, amount?: { amountMinor, currency }, maxTotalMinor?: | null, only? }` and accepts, stores, charges and starts in one call; answer `{ state, charged, paymentUrl | null, notKnown }`; errors: its own, `no_budget`, and the enum of `budget.set`. `stop` as is.
- **`running`**, new (read, feature `core`, `lockExempt`): `{ state, running, stopping, reason: | null, notStoppable: { accountId, platform }[], mayStop }`, no amount and no name (contract section 8). It asks the grant of `stop` (`config.edit.workflows`, else `FORBIDDEN`); `reason` is of a closed list (`stopped`, `unpaid`, `feature_off`,
  `limit`), never a word of staff; `mayStop` is false only where `stop` itself would be refused.
- `status`: per platform a state of a closed set, `preparing`, `waiting_for_you`, `not_used` among them for a platform **without an account** (the words are the catalog's), and `because` (a code or null: why paused or waiting); `accounts: { accountId, platform, origin, name, status, identity: { id, name } | null }[]` (for
  "leave" and "choose the Page"; there is no tenant's list of accounts else); `stoppedByStaff`; `only`; a need gets `accountId | null` (**it may be the id of a request that has no account yet**, so no screen may expect it in `accounts`; the comment says so), `name | null` (our own name of the campaign or account, plain text, at most 200 characters) and `link | null` (an `https` address **we** build from a table by code, whose host is in the schema's closed list; never a text of a platform, never a payment address);
  `figuresReadAt` (the oldest of all accounts; null: one was never read).
- `results`: a row gets `known` (false: no figure was read for it; its amounts are then not shown) and `customers` stays a number beside **`customersKnown`** on the answer;
  `total: { spendMinor, feeMinor, currency } | null` (only the server has the frozen rates); `figuresReadAt`. Error: `VALIDATION`, path `from`, code **`DAYS_NOT_KEPT`**, and
  the first kept day as `firstKept`, a day and no text, in `advertisingResultsErrorSchema` (`issueSchema` has no member for it: `message` holds the day).
- `accounts.connect` errors `account_in_use`, `not_usable`, `currency_unknown`, `feature_off`; `accounts.identity` errors `not_found`, `account_in_use`, `refused`;
  `accounts.discover` answers `again` when a list was not ready.

Staff (`api-contract-admin/src/advertising/`):
- `tenant.get`: an account gets `identity`, `figuresReadAt`, `spentThisMonthMinor | null`, `stoppedByStaff`; a month gets `platformFeeMinor | null` and `platformFeeUnknownMinor`; `funds:
  { leftMinor, nextChargeOn, nextChargeMinor, currency } | null` (the money itself is TADY's `funds.*`).
- `limits.setCeiling` takes `{ tenantId, ceiling: { amountMinor, currency } | null }`; null gives back the ceiling every tenant has. `limits.set` answers the limits of all accounts.
- `plans.preview`: a change gets `from`, `to` (texts or numbers, or null) and `figures`; the answer gets `worstCase`, `problemsLeftOut`. `plans.get` gets `source`, `createdAt`, `lastDay`.
- `changes.list`: `basis` (its kind), `guard` (the sums of the verdict, or null), `from`, `to`, `undoable`, `needsApproval`.
- **A staff id never stands alone**: where an answer has one (who stopped, set, saved, decided, undid) it is `{ id, name: string | null }`. The name alone, no address; null when the staff member's name is blank or holds an email address: a form here, filled by TADSS26a.
- **The one path of the money**: TADY's router `advertisingFunds = { fees, funds }` is mounted under `admin.advertising.funds`: `funds.get`, `.list`, `.adjust`, `.refund`, `.compare`, and `funds.fees.list`, `.setPlan`, `.setTenant`, as TADO's spec writes it. `advertisingFunds.*` stays as the old
  name until no caller is left (Q41.1187).
- **`changes.get`**, new: `{ tenantId, changeId }` → one row of `changes.list`, permission `advertising.read` like the list.
- Not ours: section 12's `overview`, `platforms.*`, `exposure.set`, `changes` over all tenants (TADO); `planner.*`, `brief.save` (TADA); `policies.*`, `platforms.setOrder` (TADP);
  `tasks.*`, staff `accounts.*` (TADM); `managers.*` (TADH, in `main`); `fees.*`, `funds.*` (TADY); `leads.*`, `results.*`, `tests.*` (TADI, TADC, TADX); `connections.*` (in `main`).
- Every managed account in `status.accounts` and in the staff's `tenant.get` has `protection: 'limit_and_guard' | 'guard' | 'unknown'` (contract section 12), null for a connected one: a closed set, its words come from the catalog (27).
## Done when

- a nullable amount or address that is null without a line in `notKnown`, or named there and not null, fails the schema; a need with a link to another host, `http`, or a user part fails; no staff id in any staff answer without its name beside it (a walk over the schemas)
- `budget.quote`, `budget.set` and the amount of `start` have the same form and the same enum of errors (one object, not equal ones); an answer to somebody who is no admin has no payment address
- a table test: for each of the three tenant screens and the two staff screens of this track, each thing design section 12 says it must do, and the member it reads
- every object strict; a null and a 0 are told apart in each nullable amount; an unnamed member fails; no staff word reaches a tenant's answer
- a type test: a client made from the unmounted contracts has every procedure of Q41.1185 and Q41.1187, `budget.quote`, `running` and `changes.get`; `pnpm check:contract` passes; neither root contract has a new member
- `node autobuild/steps/tads-checks.mjs tests packages/api-contract/test/advertising-schemas.test.ts packages/api-contract-admin/test/advertising-schemas.test.ts` passes
- **alone on `main`** (contract section 16): `node autobuild/steps/tads-checks.mjs only TADSS25a`; the report has `Landing alone:` with the files, the commands and their exit codes
- `node autobuild/steps/phases.mjs` and `node autobuild/steps/tads-checks.mjs scope` exit 0; last, **builder only**,
  `node autobuild/steps/tads-checks.mjs save TADSS25a` (contract section 1); the report has `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`, `Landing alone:`, `Decision line:`

## Out of scope

- Handlers, rights and mounting (TADSS25c, 26a, 26b); screens (TADU1, TADU2).

## Review

By an agent that did not see the work, on Opus at high effort. Draw each of the five screens on paper from the answers alone, in the states loading, nothing yet, stopped, not paid and
unknown: what is missing? A reviewer does not run the full `pnpm verify` (contract section 1).
