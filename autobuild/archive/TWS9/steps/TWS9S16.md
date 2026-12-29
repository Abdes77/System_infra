# TWS9S16 · Strangers at the pay address are counted for real

## Outcome

The seam `countStranger` holds TWS18's `countDoor`, so `/api/pay/:token` counts its strangers over all processes. When nobody can count, nobody is let through.

## Read

- packages/server/src/tenant-payments/seams.ts; packages/server/src/routes/payments-pay.ts (`strangerKey`, `refusedSender`); packages/server/src/sites/door/index.ts (its head: what a caller owes) and `countDoor`, `DoorUnavailable`, `WindowRule`, `DoorDecision` in table.ts
- packages/server/test/tenant-payments/open.test.ts and the other tests that call `setPaymentSeamsForTests` (`grep -rln setPaymentSeamsForTests packages tools`); autobuild/SPEC.md Q45.904 and Q45.908

## Owns

- seams.ts, payments-pay.ts, their tests, new packages/server/test/tenant-payments/stranger.test.ts; in tools/kpi/payments* only what this breaks; docs/DECISIONS.md

## Rules of this track

- Import from the door's public module (`sites/door/index.ts`) only; change nothing under packages/server/src/sites or packages/server/src/images: they are track TWS18's.
- `isActiveSiteAddress` stays as it is, empty, until TWS1 fills it. Bring the head of seams.ts up to date: one seam is filled, one is not.
- Never fall back to `countRequest`: its rows lie in the table every sign-in needs.
- No pay token, address of a visitor or key in a log, an audit row or an answer; errors only through `scrubError`.
- No sign-in, migration, feature key, screen or browser test. No check, limit or test is loosened.
- Decisions: lines `- TWS9S16: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md. Remove no line of a shared document.

## Interfaces

- `countStranger` keeps its name and meaning. The shipped function is `countDoor`; take the door's types where they fit, and keep the rule of 60 requests in 60 seconds for one sender at one tenant.
- `countDoor` throws `DoorUnavailable` within 2 seconds when its table is slow or away. The route answers 503 with `retry-after` and the sentence for `unavailable`, and opens nothing: no page at Stripe is made and no payment is looked up.
- `countDoor` keeps only an HMAC of the key it is given. Say in a DECISIONS line whether `strangerKey` still needs its own HMAC of the visitor's address. Keep it unless something else already guarantees that the address never leaves the process.
- The client app has no `SITES_SIGNING_KEY`; `countDoor` then uses `AUTH_SECRET`. The route must work without the first.

## Done when

- stranger.test.ts, with the seams as shipped (no `setPaymentSeamsForTests` for the counter) and the real table: the 60th request in a window passes and the 61st gets 429 with `retry-after`; another sender, and the same sender at another tenant, are not affected; two processes, or two separate module instances with their own connections, share one count; `platform.door_marks` holds neither the address nor the token
- `DoorUnavailable`, and a table that answers too slowly: 503, nothing opened, the stand-in for Stripe received no call, and the log line has no token
- the test that says "with the seams as shipped no address opens" now says it for the address of the site only; it is named under `Tests changed:` with Q45.904
- the gate's commands exit 0. The report has these lines, each at the very start of a line, in plain text without `#`, `-` or `**` before it: `Verify: exit 0`, `Tests changed:`, `Seams:`

## Commands

`pg_ctlcluster 16 main start`, then `node autobuild/steps/tws9-db.mjs`, then the tests of this step. Then at the same time, as they share no database and no port:

```sh
bash autobuild/steps/tws9-par.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check' 'node tools/kpi/payments.mjs --only KWS20 --histories 150 --dry --gate'
```

Last, when every file is final, one full verify in the background, with nothing edited meanwhile (15 to 25 minutes): `bash autobuild/steps/tws9-verify.sh TWS9S16`. The same command again waits on, until `VERIFY-END` shows; `--new` starts another run. With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of another track: run it once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You did not see the work. Can a stranger get past the count: by headers that name another address, by many tenants, by an error, by a slow table, by a preview host? Can one sender close the address for everybody else? What is written to the table and to the log? You need not run the full verify.

## Out of scope

`isActiveSiteAddress` (TWS1); `openDoor` and forms; the limits of other routes.
