# Review of TWS9S16

## Found and changed

1. **Should: one IPv6 sender could still close the address for everybody else in a process.** The limit of 10 requests counted at once took an IPv6 sender by its /64. One rented server can hold a /48; ten of its /64 networks take all 100 waiting places of the door, and everybody else gets 503. The limiter in memory does not stop this, since it also counts by /64. The turns are now taken by /48 (packages/server/src/routes/payments-pay.ts, `turnsOf`), as the door's own counters look at an IPv6 sender. The rule of 60 in 60 seconds still counts by /64. Test: open.test.ts, "take those 10 turns together from all networks of one IPv6 /48". Decision line `TWS9S16 (review)` in docs/DECISIONS.md. Many senders with unrelated addresses can still fill the places.
2. **Minor: a comment out of date** in test/tenant-payments/support.ts (`testSeams`: "What TWS18 and TWS1 will give"). Corrected.

## Checked, no change needed

- Headers: `clientIp` takes the entry the trusted proxy wrote, never one further left. The key holds the tenant id and not the hostname, so another spelling of the host gives no new count.
- Many tenants: a count of its own for each, as the brief asks; the turns at once are shared over all tenants.
- Errors and a slow table: every error of the counter, a missing secret included, ends in 503 before `openPayment`. The slow-table test holds a real row lock.
- Preview tenant and app host: 404 before the count, and nothing is opened.
- Table and log: the table gets an HMAC of a key in which the address is already an HMAC. The log line has the route's pattern, the request id and the kind of failure.
- Tests: the 60th and 61st request, two processes, another sender and another tenant run against the shipped counter and the real table. The renamed test in open.test.ts is right: the old one described the empty seam.
- Only the door's public module is imported by the shipped code; nothing under src/sites or src/images changed. No frozen contract file changed, no file was copied.

## Left as it is

- An address written with a port (`1.2.3.4:5678`) would count anew for each port. The door strips it, but in `senderOf`, which its public module does not export; the shared limiter has the same gap. No such proxy is known in our hosting (`clientIp` is written for Vercel). It matters if the hosting changes.
- The build's first test run failed once in notices.test.ts ("differs: each admin gets one mail ..."): its pattern `987` matched a random payment id (`...b98720b2de7d`). The mail is right and the test is not part of this step, so I did not change it. It will fail again now and then until the id is taken out of the text before the match.

## Commands, after the changes

- `npx vitest run packages/server/test/tenant-payments packages/server/test/sites tools/kpi/test/payments.test.ts`: 25 files, 643 tests passed.
- `tws9-par.sh` with typecheck, lint, check and `payments.mjs --only KWS20 --histories 150 --dry --gate`: all four ok.
- The full verify was not run again; the brief leaves it out for the reviewer. The build's run (exit 0) was before these changes.
