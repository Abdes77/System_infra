# TWS9S12 · Starting a payment and the pay address, by the repaired spec

## Outcome

A payment has one address that can be given out again: a buyer whose first answer was lost gets the same one. It lives for an hour, on the tenant's own host, counts strangers, says in a sentence why it opens nothing, and its token reaches no log. A payment nobody opens ends after that hour.

## Read

- autobuild/SPEC.md: the contract for callers, Q45.904, Q45.908, Q45.909, Q45.911; docs/design/part-45.md D20
- packages/server/src/tenant-payments/{prepare,open,look,types,rows}.ts, packages/server/src/routes/payments-pay.ts, packages/db/migrations/tenant/4531_payments.sql; their tests
- packages/server/src/auth/signin-step.ts lines 1 to 65 (`KEY_INFO`), auth/rate-limit.ts (`RateLimitRule`, `RateLimitDecision`), emails/text.ts (`catalogText`), app.ts lines 160 to 215
- `git show origin/claude/final-build-tws18:packages/server/src/sites/door/keys.ts` and its `.env.example` (the same variable; do not merge the branch); autobuild/specs/TWS18/SPEC.md Q45.1806

## Owns

- prepare.ts, open.ts, purposes.ts, types.ts (the contract), rows.ts, index.ts, new pay-token.ts and seams.ts; in look.ts the ends of a payment without a page; routes/payments-pay.ts, a catalog for its sentences, one line in app.ts
- 4531 with its places in packages/db (Drizzle, tenant-tables.ts, their tests, tenant-rows.ts, client-role.extras.json), packages/server/test/isolation*; .env.example (`SITES_SIGNING_KEY`); tests; in tools/kpi/payments* only what these changes break; docs/DECISIONS.md

## Rules of this track

- This step rebuilds what TWS9S01 to S08 built against an older spec. The spec that counts is autobuild/SPEC.md; the table in autobuild/PLAN_REVIEW.md, "Replan of 23 December 2026", says what is kept. Code and tests that still fit stay as they are; a test that states an old rule is changed to the new one and named under `Tests changed:` with the requirement that changed it. No other test is removed or loosened.
- The tenant comes from the host, the connected account or the job, never from an input. Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange` (at least one event); ids from `newId()`; times in UTC; money in whole minor units with a currency.
- No card data, key, pay token, address of a payment page or provider event in a log, an audit row, an outbox event or an answer. What a stranger or Stripe causes leaves **only ids and codes** in the audit row and the event: no amount, no name, no e-mail address. Errors are logged only through `scrubError`.
- Never send `application_fee_amount`, `application_fee_percent`, `transfer_data` or `on_behalf_of`. No call to a real provider, no real key; a missing variable switches the feature off and never throws at start-up.
- Every lock on a payment row is `for no key update`, never `for update`; the payment is locked before anything else of it. No call to Stripe while a transaction is open.
- No screen and no browser test. The check `no-crm-code` refuses the words company, contact and deal in `src`.
- Migrations 4530 to 4533 were never merged or applied to a hosted database: change their files **in place**, no 4534. After every change of them: `node autobuild/steps/tws9-db.mjs` (drops what the old files made in the local databases and migrates again, about a second; safe to repeat). Without it the migrator stops with `MigrationChangedError`.
- Decisions: lines `- TWS9S12: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md. A line that an older one contradicts says "replaces ...". Remove no line of a shared document.

## Interfaces

**4531**: `tenant.payment_tokens`, `opens_until` and `expires_at` go. New: `pay_token_hash` (64 hex, unique with the tenant) and `pay_until` (created + 1 hour), both never changed. `reference_id` holds an id, not a text (`^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$`), because it goes into audit rows. The guard also sets `session_url` once: from null to an address, never to another (the open note of TWS9S02b's review; the look may know the session before its address, so null first is right). States do not change in this step.

**pay-token.ts**: key = HKDF-SHA-256 of `SITES_SIGNING_KEY` (trimmed, at least 32 characters, else no key) under the label `erp.site_pay/v1`; token = HMAC-SHA-256 over `JSON.stringify([tenantId, paymentId])`, base64url (43 characters, as now); stored as SHA-256. The client app needs no key.

**seams.ts**, the one place later tracks fill, with a head that says so:

```ts
export type CountStranger = (key: string, rule: RateLimitRule) => Promise<RateLimitDecision>;
export type IsActiveSiteAddress = (tenantId: string, hostname: string) => Promise<boolean>;
export const countStranger: CountStranger;               // TWS18 puts `countDoor` here; until then: never allowed
export const isActiveSiteAddress: IsActiveSiteAddress;   // TWS1 puts its lookup here; until then: false
export function setPaymentSeamsForTests(...): void;      // refused unless APP_ENV=test, as setPaymentProviderForTests
```

So until both tracks are in, a hosted deployment starts no payment and opens no address. Never fall back to `countRequest`: its rows lie in the sign-in's table.

**preparePayment(tx, input)** with the types of the spec (`kind` in every line; `definePaymentPurpose` takes all six handlers, of which this step still calls three). In this order: 1. faults of the input, a `ValidationError` as now. 2. The same `commandId`: other purpose, reference, amount or currency → `key_reused`; else the **same** `payUrl`, before account, stage, feature or addresses are looked at. The derived hash is not the stored one (the key was changed meanwhile) → `pay_key_missing`, never an address that is a 404. 3. No key → `pay_key_missing`. 4. `billing_stage` is `restricted` or `shut` → `tenant_restricted`. 5. Feature off, no account or not `ready` → `account_not_ready`. 6. `successUrl` or `cancelUrl` not on an active address (host, no port, https; loopback in a local environment is asked too) → `ValidationError`, code `not_own_address`. Refusals 3 to 5 are `{ ok: false, code }` and write nothing.
`forgetPayer(tx, { purpose, referenceId })` empties `email`: the line `eraseSitePerson` calls for the order's payment. That the address is also emptied as soon as the payment leaves `started` stays.

**`GET /api/pay/:token`**: tenant from the host as now. First `countStranger`, so that guesses count too (60 a minute for sender and tenant; the key holds the sender's `addressKey` only as an HMAC with a key derived from `authSecret()` under a label with the UTC day), besides the limiter in the process. Then the token: a guessed one and one of another tenant are the same plain 404. Then:

| Found | Answer |
| --- | --- |
| `started`, before `pay_until`, page known | 303 to it; feature and account are not asked, as now |
| `started`, before `pay_until`, no page | the page is made as now (stored row alone, payment id as key), stored under the lock, then 303. Also while the tenant is `restricted` |
| `started` after `pay_until`; any other state; no page yet and the feature is off, the account not `ready` or not the payment's, no Stripe key, or Stripe refuses | a small page: one sentence for the case and a link to `cancel_url` |
| Stripe or the counter does not answer | the same kind of page, 503 or 429 with `retry-after` |

The states `waiting` and `differs` and their sentences come with TWS9S13; build the page so that a state is one more entry of the catalog, and a state without a sentence does not compile.
The page is plain HTML without style or script, text from a catalog (language of `accept-language`, `lang` and `dir` set, everything escaped), CSP `default-src 'none'`. The page at Stripe ends at `pay_until` + 35 minutes, computed from the row, because Stripe wants at least 30 and the request must be the same every time.
**Every** answer under the path, also the 404 of the host stage, the 429 of the limiter and a 500, has `cache-control: no-store` and `referrer-policy: no-referrer`: one middleware in app.ts for a list of paths, where TWS10 adds `/api/withdraw/*`. Log lines and errors of the route name it `/api/pay/:token`.

**A payment nobody opens** (look.ts): `started` without a session, `pay_until` + 5 minutes over → `expired` and the purpose's `expired`, under the row's lock. The route decides under the same lock **after** Stripe answered, because no transaction stays open during a call; a payment that ended meanwhile sends nobody to the page. The 5 minutes are longer than an opening can take. DECISIONS line: this keeps Q45.911.

## Done when

- prepare.test.ts: the order above, each code; the same command gives the same address, twice, from two connections, while the feature is off, the account closed and the tenant shut; another tenant's or payment's token never equals; a token under another label is refused; no token in the database; the imports of prepare.ts still do not reach the provider
- open.test.ts: each row of the table; A's token on B's host, the app host and a preview; a restricted tenant finishes; the killed processes of pay-child.ts still end with one session
- with the seams as shipped no address opens and none is accepted; with a counter that refuses, 429
- one run with a failing database, Stripe down, a refused token and a 404: the token is in no console line, no envelope of `reportError`, no audit row, event or answer, and every answer has both headers
- payments-tables.test.ts: `session_url`, `pay_token_hash` and `pay_until` cannot be changed as `erp_client`
- `pnpm test packages/db/test/payments-tables.test.ts packages/db/test/tenant-tables.test.ts packages/db/test/security packages/server/test/tenant-payments packages/server/test/isolation/tables.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/jobs.test.ts packages/server/test/request-path/route-limiter.test.ts packages/server/test/procedures/payments.test.ts tools/kpi/test/payments.test.ts` passes, and the dry run of KWS20 shows 0 for every count
- the gate's commands exit 0, and the report has `Verify: exit 0`, `Tests changed:`, `Seams:` (what TWS18 and TWS1 replace, by line) and `UI deferred:`

## Commands

`pg_ctlcluster 16 main start`, then `node autobuild/steps/tws9-db.mjs`, then the tests of this step. Then at the same time, as they share no database and no port:

```sh
bash autobuild/steps/tws9-par.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check' 'node tools/kpi/payments.mjs --only KWS20 --histories 150 --dry --gate'
```

Last, when every file is final, one full verify in the background, with nothing edited meanwhile (15 to 25 minutes): `bash autobuild/steps/tws9-verify.sh TWS9S12`. The same command again waits on, until `VERIFY-END` shows; `--new` starts another run.
With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of another track: run it once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You did not see the work. The pay address: guessed, used again, after a cancel, after an hour, on the host of another tenant, with a key that was changed. Is anything of the token's key or of the token in a log, an error report, a referrer? Can a page at Stripe be paid that our row does not know? Does a seam let anything through while it is empty? What does a stranger learn from the sentences?
If you changed a file, run this step's tests and the command with `tws9-par.sh` until they pass; you do not run the full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- New states and handlers (TWS9S13), refunds (TWS9S14), `countDoor` itself, the shop.
