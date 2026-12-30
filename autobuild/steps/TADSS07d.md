# TADSS07d · The small parts other tracks wait for

- Mark: needs TADSS07b and TADSS25a. Types, registries and the members of the report; no table, no handler, nothing that charges.
- Requirements: Q41.1102, Q41.1130, Q41.1151, Q41.1186. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1102 Q41.1130 Q41.1151 Q41.1186`

## Outcome

TADY, TADR, TADM, TADI, TADP and TADX can write against the money's view, the claim's list of checks and the needs before the steps that use them are built.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it; sections 13 and 14 above all)
- packages/server/src/advertising/{funds-port,share-port,binding}.ts, changes/journal.ts (`WAIT_REASONS`, `ChangeRow`), accounts/rows.ts, report/report.ts and its test
- packages/api-contract/src/schemas/advertising.ts (TADSS25a: a need, a row of the report)
- `git show origin/claude/final-build-tady-c:packages/server/src/advertising/funds/set-budget.ts` and `…/funds/attempt.ts` (what TADY will fill the view from)

## Owns

- packages/server/src/advertising/funds-view-port.ts, core/needs.ts (types, registry, the check of a need), core/platform-states.ts, changes/checks.ts, limits/{balance,cap-units}.ts (the two registries), report/report.ts (the new members)
- packages/server/test/advertising/{funds-view-port,needs}.test.ts, changes/checks.test.ts, limits/{balance,cap-units}.test.ts, report/ (added cases)

## Do not change

- `funds-port.ts`: word for word as TADY has it.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- **`funds-view-port.ts`**, `registerFundsView(port)`, `fundsView(): FundsViewPort | null`:
  - `quote(db, { budgetMinor, currency }): Promise<{ ok: true; kind: 'first' | 'raise' | 'none'; mediaMinor; feeMinor; feeBp; taxMinor: number | null; taxUnknown: 'no_address' | 'provider_silent' | null; totalMinor: number | null; currency } | { ok: false; reason:
    'fee_not_set' | 'no_customer' | 'currency' }>`: what `setBudgetUpTo` would charge now, from the very function that charges; the tax from Stripe's preview (contract section 14). It stores, voids and charges nothing.
  - `setBudgetUpTo(db, actor, { budgetMinor, currency, maxTotalMinor: number | null }): Promise<{ ok: true; paid: boolean; chargeMinor; taxMinor: number | null; paymentUrl: string | null } | { ok: false; reason: 'fee_not_set' | 'no_customer' | 'currency' |
    'total_changed'; totalMinor?: number }>`: as `setBudget` of `FundsPort`, but the finished invoice is compared with `maxTotalMinor` before it is paid; higher: void, nothing charged. Null: the saved card is not used, the payment page is answered. The same call again tries the same charge.
  - `openCharge(db): Promise<{ amountMinor; taxMinor: number | null; currency; because: string | null; paymentUrl: string | null } | null>`.
  A second registration throws. Nothing here has a default that guesses.
- **`registerCapUnits(platform, { confirmed(): Promise<boolean> })`** in `limits/cap-units.ts` (contract section 13): whether the live check has settled in which unit the platform takes and gives the account's limit. TADR fills it from its list of open money points. One filler per platform; none, a throw or anything but `true`: not confirmed. `capUnitsConfirmed(platform): Promise<boolean>` asks it **each time anew**: nothing is kept, not even inside a run, because the answer may go away between writing, claim, sending and reading back.
- **`changes/checks.ts`**, the list "what may only refuse" of the claim: `interface ClaimCheck { name: string; asks: 'raises' | 'all_but_lowering'; check(input: { tx: TenantWriteTx; change: ChangeRow; account: AdsAccountRow; effect: SpendEffect; now: string }): Promise<ClaimHold | null> }`,
  `type ClaimHold = { state: 'waiting'; reason: WaitReason; nextAt: string } | { state: 'refused'; code: string }`, `CLAIM_CHECKS: readonly ClaimCheck[]`, empty, one line for each later track, asked in the order of the list; the first answer ends it. It runs in the claim's transaction under
  its locks: it reads this tenant's rows, writes nothing, and makes no request. `effect` is `effectOfChange` of the claim: **a cap above what the one in force leaves, or beside one nobody knows, is `raises`, a lower one `lowers`** (contract section 13). **Never given to it**: a pause, a removal, a cap, budget or end day that lowers, whatever `endPlan`, a stop, the watchdog or the basis `safety` writes. A reason of its own is one line in `WAIT_REASONS`.
- **`core/needs.ts`**: `interface AdsNeed { code: string; platform: AdsPlatform | null; accountId: string | null; name: string | null; link: string | null }`, `registerNeeds(provider: (db: TenantDb) => Promise<readonly AdsNeed[]>)`, `needsOf(db)`. **`name` and `link` are ours**: a name
  is plain text of at most 200 characters without control characters; a link is made by `needLink(code, parts)`; **the track that raises a code registers its line** with `registerNeedLinks(owner, lines)` (host and path fixed, `parts` encoded and of a closed form; a code of another owner or twice: throws), never taken from an answer of a platform.
  **`accountId` may be the id of a request without a row in `ads_accounts`** (TADM): it is not looked up, not dropped and does not wait for `status.accounts`. A need that breaks this is given on without the two, with
  the alarm `our_mistake`; one provider that throws takes only its own needs away.
- **`core/platform-states.ts`**: `registerPlatformStates(provider: (db: TenantDb) => Promise<readonly { platform: AdsPlatform; state: 'preparing' | 'waiting_for_you' | 'not_used'; because: string | null }[]>)`, for platforms without an account alone; a platform that has one is answered from its row.
- **`report/report.ts`** fills the members TADSS25a added: `known`, `customersKnown`, `total`, `figuresReadAt`.
- **`registerBalance(platform, { read, refresh })`** (contract section 12, protection), for a platform whose hard limit is a prepaid balance: `read(db: TenantDb, accountId: string): Promise<{ leftMinor: number; askedAt: string } | null>`; `askedAt` is the instant the balance was **asked for**, not received; null is "cannot say", never an old value and never 0.
  `refresh(tx: TenantWriteTx, accountId: string): Promise<void>` asks its filler for a new reading: it only makes the filler's job due, may be called as often as we like, and the filler holds its own bound (one reading of an account in 10 minutes). One filler per platform, a second one throws; none: unknown. TADM fills it for TikTok.
- **From 25a:** `ReportRow` becomes `schemas.AdvertisingResultsRow` and `report.test.ts` checks against `advertisingResultsAnswerSchema`; `needLink` takes its hosts from `ADVERTISING_LINK_HOSTS`; `amountMinor` of `openCharge` and `chargeMinor` hold the tax as soon as it is known. Our fee in `results` that nobody knows is never 0: as the review of 25a left the form.
- **From the review of 25a:** `feeBpOf` answers null, not 0, when a managed account is there and the port or its `summary` is not; a row's `feeMinor` is null where a managed account spent and 0 where only connected ones did; `ReportTotal.feeMinor` is `number | null`: `convertedTotal` answers null for the fee as soon as one row's is null, keeps `spendMinor`, and null as a whole when no row has a figure. Cases: no port with managed spending, with connected alone, with both; one unknown among known rows. It replaces "no port: 0" of TADSS25b.
- **`adsReport` is the one function behind every report** (TADV, 25 December 2026): from this step on it answers the whole rows by itself (`feeMinor` null when nobody knows it, never 0; `known`; `customersKnown`; `total`; `figuresReadAt`), so that a caller adds and corrects nothing.

## Done when

- `adsReport` alone, asked as TADV asks it: no money port and managed spending: `feeMinor` null in the row and in the total, never 0; a day not read: `known` false
- `funds-view-port.test.ts`: registered twice, not registered; a fake port that satisfies the type; a type test: `maxTotalMinor` cannot be left out, a tax that is null has its reason
- `checks.test.ts`: every action kind with each effect: what is given to a check and what never is (a table over `ChangeAction`); two checks that both hold: the first; a check that throws: the change waits, never passes
- `checks.test.ts` also plants both: a raised cap that is not held, a lowered one that is
- `cap-units.test.ts` and `balance.test.ts`: no filler, two, one that throws, `false`, `undefined`; true, then false, then true in one run: each question gets the answer of its moment
- `needs.test.ts`: a need whose `accountId` is a request; a link of a code nobody registered, or registered by another; states of a platform with and without an account; `javascript:`, `http:`, another host, a user part, a host with a mixed alphabet, a name of 201 characters or with a line break: shown without name and link; a provider that throws; two needs without a platform
- the report: a row without a figure is `known: false`, costs null; `customersKnown` false for a provider that names a foreign id; the total over two currencies and with a rate missing
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/funds-view-port.test.ts packages/server/test/advertising/needs.test.ts
  packages/server/test/advertising/changes/checks.test.ts packages/server/test/advertising/limits/cap-units.test.ts
  packages/server/test/advertising/limits/balance.test.ts packages/server/test/advertising/report` passes
- `node autobuild/steps/phases.mjs` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS07d` exit 0; last, **builder only**,
  `node autobuild/steps/tads-checks.mjs save TADSS07d` (contract section 1); the report has `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Quoting and charging (TADSS12b, TADY), the claim (TADSS15c), the handler of `status` (TADSS25c).

## Review

By an agent that did not see the work, on Fable at high effort. Write, on paper, TADY's `setBudgetUpTo` and TADR's check against these types: what is missing? Find an answer of the view that would let more be charged than the screen said. A reviewer does not run
the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the money's view (a charge above the agreed total) and what a check of the claim may never hold back (money). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS07d | second look at the money's view (a charge above the agreed total) and what a check of the claim may never hold back (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS07d'` |
```
