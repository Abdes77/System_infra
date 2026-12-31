# TWS9S09 · Independent review: attacks on the whole track

## Outcome

Someone who built none of it has attacked the track as a whole: the account and its tenant, foreign events, two refunds at once, the amount, the pay address (guessed, used again, after a cancel, on the host of another tenant), and what an administrator of one tenant can do with an id of another.
What was found is repaired, and each attack stays as a test in K1 or K2.

## Read

- autobuild/SPEC.md (all); docs/design/part-45.md section 13 (rows on payment events, amounts and tokens); autobuild/PLAN_REVIEW.md "Replan of 23 December 2026"
- the track's whole change: `base=$(git log --reverse --format=%H --grep="^autobuild: plan for erp-final-TWS9" | head -1); git diff --stat $base` and then its product files: packages/server/src/tenant-payments/**, routes/payments-*.ts, procedures/payments.ts, migrations 4530 to 4533 (the briefs and reports of TWS9S01 to S08 describe an older shape: the code counts)
- packages/server/test/isolation/schedule.test.ts lines 1 to 60 (how a track's attack file is written: `TSCH attack 1`, the line of code each guards), packages/server/test/isolation/{world,api}.ts
- tools/kpi/k2.mjs (every `packages/permissions/test/matrix/*.test.ts` counts), packages/permissions/test/matrix/part-06a.test.ts (a matrix that calls the server); docs/security/findings.json (form), docs/THREAT_MODEL.md last section
- TWS9S17 repaired the order of overlapping looks at refunds (`isBehind` in facts.ts, two columns of 4531). It moves money and had an Opus review only.
- TWS9S16 filled `countStranger` with TWS18's `countDoor` (reviewed in that track). The use of it at the pay address is part of this review; the code merged from TWS18 and TWS7 (packages/server/src/sites, packages/server/src/images, `door_*`) is not. The seam that is still empty is `isActiveSiteAddress` alone.

## Owns

- packages/server/test/isolation/payments.test.ts; packages/permissions/test/matrix/part-45-payments.test.ts with part-45-payments-oracle.ts (this name, because other tracks of part 45 add files of their own)
- repairs in the track's files, each with a test; a repair in SQL changes 4530 to 4533 in place (rules below); docs/security/{findings.json,findings.lock.json}, and the finding's row and the `- Security:` line of docs/BUILD_REPORT.md, written by `node tools/checks/findings.mjs --report --write`; docs/THREAT_MODEL.md: a last section `## Payments by a tenant's own customers (track TWS9)`; docs/DECISIONS.md

## Rules of this track

- TWS9S11 to S15 rebuilt what TWS9S01 to S08 had built against an older spec. The spec that counts is autobuild/SPEC.md; the table in autobuild/PLAN_REVIEW.md, "Replan of 23 December 2026", says what is kept. Code and tests that still fit stay as they are; a test that states an old rule is changed to the new one and named under `Tests changed:` with the requirement that changed it. No other test is removed or loosened.
- The tenant comes from the host, the connected account or the job, never from an input. Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange` (at least one event); ids from `newId()`; times in UTC; money in whole minor units with a currency.
- No card data, key, pay token, address of a payment page or provider event in a log, an audit row, an outbox event or an answer. What a stranger or Stripe causes leaves **only ids and codes** in the audit row and the event: no amount, no name, no e-mail address. Errors are logged only through `scrubError`.
- Never send `application_fee_amount`, `application_fee_percent`, `transfer_data` or `on_behalf_of`. No call to a real provider, no real key; a missing variable switches the feature off and never throws at start-up.
- Every lock on a payment row is `for no key update`, never `for update`; the payment is locked before anything else of it. No call to Stripe while a transaction is open.
- No screen and no browser test. The check `no-crm-code` refuses the words company, contact and deal in `src`.
- Migrations 4530 to 4533 were never merged or applied to a hosted database: change their files **in place**, no 4534. After every change of them: `node autobuild/steps/tws9-db.mjs` (drops what the old files made in the local databases and migrates again, about a second; safe to repeat). Without it the migrator stops with `MigrationChangedError`.
- Decisions: lines `- TWS9S09: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md. A line that an older one contradicts says "replaces ...". Remove no line of a shared document.

## What to do

**K1**, cases titled `TWS9 attack <n>: ...`, through the whole app with tenants A (the attacker, its administrator signed in just now), B and C, each naming the guard it tests:

1. A's account event about B's payment, by session, by intent and by claim; B's row, events and effects unchanged. 2. A pays its own session that claims B's payment id. 3. A makes a session by hand for its own payment with a smaller amount, another currency, in test mode: at most `differs`, nothing delivered. 4. The body of a signed event changed; the billing secret's signature; an old signature sent again.
5. B's pay address on A's host, on the app host, with a preview tenant; guessed tokens (20 through the app, 1,000 through `openPayment`); the address after cancel, after payment, after its hour, and after the account was disconnected or replaced; a token made for another purpose or with another key; the seams as shipped and with a counter that refuses. 6. `payments.refund` and `acceptPayment` with B's payment id, with B's command, with C's payment, by A. 7. A's administrator connects and names B's account wherever an input could carry it. 8. Disconnect, connect again, then a late event of the old account: A's old payment is worked off, nobody else's; after A is deleted, nobody's.
9. Two refunds at once by two administrators, and one by hand; the same refund command after the stand-in forgot its keys; an acceptance beside a refund, twice at once, and after the money went back in Stripe with the event lost; an old look stored last, a failed look between two good ones. A wrong platform key and a revoked account: no other tenant's account changes. 10. A support session (`payments.account.get` answers it, as `billing.status` does; `connect`, `disconnect` and `refund` are `FORBIDDEN`), a sign-in of 16 minutes (`connect` and `refund` refuse it), a member without `customize` (all four refuse). 11. As `erp_client` in plain SQL: change an amount, what came in, a token's hash or a page's address, delete an event, free a refund; as `erp_admin`: move an account. 12. Logs, error reports, audit rows, outbox and answers of a whole run hold no key, signature, token, page address, card data or e-mail address (search the captured text for planted marks), and what a stranger or Stripe caused holds ids and codes only.

**K2**, `part-45-payments.test.ts`: the four procedures × grant (`customize`, other builder grants, none) × sign-in (fresh, old) × session (member, support) × feature (on, off), and `payments.refund` also × stage (open, restricted, shut), against an oracle written from this list, not from the code: at least 96 cases. `payments.refund` names feature `core`, so it answers with `payments.tenant` off, and is `lockExempt`, so it answers in `restricted` and `shut` (Q45.909). With `payments.tenant` off the three `account` procedures are `NOT_FOUND`; in `restricted` and `shut` they follow their effect, as every procedure. `account.get` answers a support session, the others refuse it. `get` and `disconnect` take an old sign-in, `connect` and `refund` do not.

**Time.** The acceptance suite `kpi:k1` has 240 s and last took 218.8; `kpi:k2` 100 s and 68.7. The attack file makes one world, shares it, and takes at most 15 s; the matrix signs in once per role and session kind and takes at most 10 s. The gate runs both through `accept:run` with those limits, so an overrun shows here. Over it: make this track's own cases cheaper (shared world, fewer sign-ins, parallel reads), without fewer of them. Never raise the limit of `kpi:k1` or `kpi:k2` (`autobuild/COORDINATION.md` section 10, point 3). If the suite is still over its limit with this track's cases at their cheapest, write both measured times (with and without this track's cases) in the report and stop as BLOCKED.

**The money path read as a whole**: every place where a result of Stripe is treated as proof; every place where an exception could leave a row that says less or more than what happened; the lock order; deployment while a payment is open (old and new code at once).

Each finding goes into docs/security/findings.json when it is one of isolation, sign-in, permission or money (ids as autobuild/CHAIN.md rule 2 says: the next free `F-<nn>`), is repaired here and closed with its test. The report lists every attack with its result, and what you looked at and found right.

## Done when

- `pnpm test packages/server/test/isolation/payments.test.ts packages/permissions/test/matrix/part-45-payments.test.ts packages/server/test/tenant-payments` passes; at least 12 passed cases are titled `TWS9 attack <n>:` and the matrix has at least 96
- after the last repair, once: `pnpm accept:run --only kpi:k1,kpi:k2,kpi:payments --strict` exits 0: every tenant table, tenant procedure and job of the track is covered, inside the suites' limits
- `node tools/checks/findings.mjs --schema`, `--report` and `--closed TWS9S09` exit 0; no finding of the track is open at high
- docs/THREAT_MODEL.md has the section: each threat, its guard, its test, what remains (a tenant's administrator can mark their own orders paid with their own money; a stolen platform key reaches every connected account)
- the gate's commands exit 0, the full verify ran to its end, and the report has `Verify: exit 0` and `Attacks:`

## Commands

`pg_ctlcluster 16 main start`, then `node autobuild/steps/tws9-db.mjs`, then the tests of this step. Then at the same time, as they share no database and no port:

```sh
bash autobuild/steps/tws9-par.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check'
```

Last, when every file is final, one full verify in the background, with nothing edited meanwhile (15 to 25 minutes): `bash autobuild/steps/tws9-verify.sh TWS9S09`. The same command again waits on, until `VERIFY-END` shows; `--new` starts another run.
With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of another track: run it once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You are the second independent reader, and the last before the merge. **This is the review that autobuild/COORDINATION.md section 13 requires on Fable for what is left of TWS9S01b (the adapter), S03 (the procedures of the account) and S06 (the jobs), and for the repairs of S08b, S17 and S09**: charges, tenant isolation, sign-in and permissions, none of which had it yet. **It also covers what S11 to S14 kept of TWS9S02, S02b and S04**, which had an Opus review only: the locks and functions of 4530, table 4532, the guards of 4531 and 4533 that did not change, the opening of the page (`decided`, `keepPage`, `noPage` in open.ts), the checks of the input. S11 to S14 had a Fable review of what they changed; read how it fits together. Do not start from the list above: read `git diff` of the track from its plan commit, then ask what is missing. Account and tenant, foreign events, two refunds at once, the amount, the pay address, an id of another tenant, the grant `customize`, the fresh sign-in, support sessions. Compare the attack tests with the code they claim to guard: remove a guard, see the test fail, put it back.
Write in your report what you read and which guards you removed for a moment. Run `accept:run` again only when you changed code.
If you changed a file, run this step's tests and the three `node tools/verify.mjs --only ...` phases until they pass; you do not run the
full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- New features, screens, refactoring for taste, other tracks' code (report it instead under `For the chain session:`).
