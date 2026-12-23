# TWS9S09 · Independent review: attacks on the whole track

## Outcome

Someone who built none of it has attacked the track as a whole: the account and its tenant, foreign events, two refunds at once, the amount, the pay address (guessed, used again, after a cancel), and what an administrator of one tenant can do with an id of another.
What was found is repaired, and each attack stays as a test in K1 or K2.

## Read

- autobuild/SPEC.md (all); docs/design/part-45.md section 13 (rows on payment events, amounts and tokens)
- the track's whole change: `base=$(git log --reverse --format=%H --grep="^autobuild: plan for erp-final-TWS9" | head -1); git diff --stat $base` and then its product files: packages/server/src/tenant-payments/**, routes/payments-*.ts, procedures/payments.ts, migrations 4530 to 4533
- packages/server/test/isolation/schedule.test.ts lines 1 to 60 (how a track's attack file is written: `TSCH attack 1`, the line of code each guards), packages/server/test/isolation/{world,api}.ts
- tools/kpi/k2.mjs (every `packages/permissions/test/matrix/*.test.ts` counts), packages/permissions/test/matrix/part-06a.test.ts (a matrix that calls the server); docs/security/findings.json (form), docs/THREAT_MODEL.md last section

## Owns

- packages/server/test/isolation/payments.test.ts; packages/permissions/test/matrix/part-45-payments.test.ts with part-45-payments-oracle.ts (this name, because other tracks of part 45 add files of their own)
- repairs in the track's files, each with a test; a repair in SQL is the new migration 4534 (when TWS9S08b used it already: `STATUS: BLOCKED`, naming the repair); docs/security/{findings.json,findings.lock.json}, and the finding's row and the `- Security:` line of docs/BUILD_REPORT.md, written by `node tools/checks/findings.mjs --report --write`; docs/THREAT_MODEL.md: a last section `## Payments by a tenant's own customers (track TWS9)`; docs/DECISIONS.md

## Rules of this track

- The tenant comes from the host, the connected account, the handle or the job, never from an input. Tenant rows only through
  `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`
  (at least one event); ids from `newId()` of `@erp/db/id`; times in UTC; money in whole minor units with a currency code.
- No card data, no key, no pay token, no address of a payment page and no provider event or answer in a log, an audit row, an
  outbox event or an answer. Errors are logged only through `scrubError` (`packages/server/src/adapters/scrub.ts`).
- Never send `application_fee_amount`, `application_fee_percent`, `transfer_data` or `on_behalf_of`: the owner's company takes no fee.
- No call to a real provider, no real key. A missing `STRIPE_CONNECT_*` variable switches the feature off; it never throws at start-up.
- Every lock on a payment row is `for no key update`, never `for update`.
- No screen and no browser test. The check `no-crm-code` refuses the words company, contact and deal in `src`.
- Lists several tracks add to get one line each. Tracks TWS5, TWS7 and TWS18 are built at the same time on other branches: touch only what "Owns" names.
- Decisions: lines `- TWS9S09: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md (make the section at the end of the file if it is missing). Remove no line of a shared document.


## What to do

**K1**, cases titled `TWS9 attack <n>: ...`, through the whole app with tenants A (the attacker, its administrator signed in just now), B and C, each naming the guard it tests:

1. A's account event about B's payment, by session, by intent and by claim; B's row, events and effects unchanged. 2. A pays its own session that claims B's payment id. 3. A makes a session by hand for its own payment with a smaller amount, another currency, in test mode. 4. The body of a signed event changed; the billing secret's signature; an old signature sent again.
5. B's pay address on A's host, on the app host, with a preview tenant; guessed tokens (20 through the app, 1,000 through `openPayment`); the address after cancel, after payment, after expiry, and after the account was disconnected or replaced. 6. `payments.refund` with B's payment id, with B's refund command, with C's payment, by A. 7. A's administrator connects and names B's account wherever an input could carry it. 8. Disconnect, connect again, then a late event of the old account: A's old payment is worked off, nobody else's.
9. Two refunds at once by two administrators, and one by hand; the same refund command after the stand-in forgot its keys. A wrong platform key and a revoked account: no other tenant's account changes. 10. A support session (`payments.account.get` answers it, as `billing.status` does; `connect`, `disconnect` and `refund` are `FORBIDDEN`), a sign-in of 16 minutes (`connect` and `refund` refuse it), a member without `customize` (all four refuse). 11. As `erp_client` in plain SQL: change an amount, delete an event, free a refund. 12. Logs, error reports, audit rows, outbox and answers of a whole run hold no key, signature, token, page address, card data or e-mail address (search the captured text for planted marks).

**K2**, `part-45-payments.test.ts`: the four procedures × grant (`customize`, other builder grants, none) × sign-in (fresh, old) × session (member, support) × feature (on, off), against an oracle written from this list, not from the code: at least 96 cases. `payments.refund` names feature `core`, so it answers with `payments.tenant` off (Q45.909 stops new payments only); the three `account` procedures are `NOT_FOUND` then. `account.get` answers a support session, the others refuse it. `get` and `disconnect` take an old sign-in, `connect` and `refund` do not.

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

First the tests of this step, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate runs these again).
`pg_ctlcluster 16 main start` before any database command; after a new migration `pnpm db:setup && pnpm db:migrate`.
Last, when every file is final, one full verify to its end, in the background, with nothing edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tws9; cat > .tmp/tws9/verify.sh <<'SH'
L=.tmp/tws9/verify-$1; rm -f $L.json; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?; cp .tmp/verify/vitest.json $L.json
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tws9/verify.sh TWS9S09 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tws9/verify-TWS9S09.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tws9/verify-TWS9S09.log
```

Repeat the last line until `VERIFY-END` shows. With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of
another track: run the full verify once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You are the second independent reader, and the last before the merge. **This is the review that autobuild/COORDINATION.md section 13 requires on Fable for TWS9S01b, S02, S02b, S03 and S04 and for the repairs of S06, S08b and S09**: charges, tenant isolation, sign-in and permissions, none of which had it yet. Do not start from the list above: read `git diff` of the track from its plan commit, then ask what is missing. Account and tenant, foreign events, two refunds at once, the amount, the pay address, an id of another tenant, the grant `customize`, the fresh sign-in, support sessions. Compare the attack tests with the code they claim to guard: remove a guard, see the test fail, put it back.
Write in your report what you read and which guards you removed for a moment. Run `accept:run` again only when you changed code.
If you changed a file, run this step's tests and the three `node tools/verify.mjs --only ...` phases until they pass; you do not run the
full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- New features, screens, refactoring for taste, other tracks' code (report it instead under `For the chain session:`).
