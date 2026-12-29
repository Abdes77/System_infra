# T20D, merge of T20C (96e388662): independent review

Commit reviewed: `96e388662` (parents `b069e2035`, main, and `a503f53ed`, track T20C). Read by an
agent that had not seen the work (Fable, 24 December 2026). Read-only: `git show --cc`, `git diff`
against each parent and the files of the merge commit. No test was run, because a full `pnpm verify`
was running in the checkout; every finding below comes from reading and none was reproduced.

**Verdict: PASS.** No MUST. Three SHOULD (one of documents, two of missing tests where the two sides
meet) and four NOTE. No test is weaker than in either parent.

## Findings

1. **SHOULD. `docs/THREAT_MODEL.md` says four things the merged code no longer does.** The row
   "What a refusal tells" (line 782) was rewritten in the merge and is right; these were left:
   - line 515 to 517 (T20C-F7): "answers 500 (the start before its floor)". After the merge
     `startSignIn` waits for the floor before it throws (`packages/server/src/portal/signin.ts`
     274 to 279), as the section "T20D: merge of T20C before it lands" of `docs/DECISIONS.md` says
     itself. Repair: "answers 500, after the floor", and keep the rest (only a known address under its
     limits reaches that write).
   - line 483 (main's row "Enumeration of portal users"): "a refused write (`TENANT_MOVING`,
     `TENANT_BUSY`) is the same answer after the same floor". The sign-in no longer answers
     `TENANT_BUSY`: the cap is answered `200 { challengeId }` or `400 CODE_INVALID`
     (`signin.ts` 245 and 496). Repair: name `TENANT_MOVING` and `SERVICE_UNAVAILABLE` there and point
     to line 782 for the cap.
   - line 785 ("The ceiling of portal users"): "one advisory lock of the tenant, taken first". With
     `roleIds` the lock of role assignments is taken before it
     (`packages/server/src/procedures/portal-users.ts` 447 to 452). Repair: "taken after the lock of
     role assignments, before the row".
   - line 800 to 802: "The answer of a known address may also come later than the floor then". The
     place is now asked for before the address is looked up, so every address waits (up to 2 s) alike.
   The same in one comment: `packages/server/src/portal/app.ts` 154 to 156 names "a sign-in route"
   among the places whose cap refusal reaches `onError`; of that file only the sign-out still does.

2. **SHOULD. No case proves the cap's answer for an address nobody has, which is the new part of
   the merged behaviour.** Request: tenant with `limits.enforce` 1 and `db.concurrent` 1, its one place
   held (`holdPlace`), then `POST /api/portal/signin/start { email: <unknown> }` and
   `POST /api/portal/signin/verify { challengeId: <invented>, code }`. By reading they answer 200 and
   400 like a known address and a real challenge, after the same floor, because `takeTenantWorkPlace`
   runs before `authorize`. In `packages/server/test/portal/signin.test.ts` attacks 10 and 11 (lines
   1350 and 1376) only one of two *known* senders is refused; the unknown one is the request that ran.
   Their titles still say "after it found its user" and "after it found its challenge", which is no
   longer the order. `tenant-moving.test.ts` and `service-unavailable.test.ts` have this comparison
   for the other two refusals, not for the cap. Repair: one case in the form of the `it.each` of
   `tenant-moving.test.ts` (known, unknown, disabled, over its limit and unstorable address; real
   challenge with the right and a wrong code, invented challenge): one status, body and header set
   per route with `fullBuckets`, one wait, one hit, nothing written, nothing reported; and new titles
   for 10 and 11.

3. **SHOULD. No case sends an invitation with `roleIds` against the ceiling.** The two sides meet in
   `apply` of `portalUsers.invite` (`portal-users.ts` 446 to 452): main's role judgement, then T20C's
   `underCeiling`. `test/portal/quota.test.ts` never names a role and
   `test/procedures/portal-users-roles.test.ts` never sets `portal.users`. Requests to add, on a
   tenant at its ceiling with limits enforced: `portalUsers.invite` with a role the caller does not
   cover (expected `VALIDATION`, `roleIds.<id>` `exceeds_own_rights`, not 402); with a role they
   cover (expected `402 QUOTA_EXCEEDED { key: 'portal.users', used, limit }`, no row, no audit row, no
   mail); and two at once with one place left, one with a role and one without (expected one made,
   one refused, no deadlock). By reading all three hold.

4. **NOTE. `fullBuckets` (`packages/server/test/portal/limits-support.ts` 121 to 139) proves less
   than its comment says.** A fresh full bucket per hit gives the same three headers for any key with
   the same limit, so the headers differ by limit, not by bucket; the cases assert only the number of
   hits (`tenant-moving.test.ts` 345 and 374, `service-unavailable.test.ts` 147). A sign-in charged
   to one other bucket of the same limit would pass. Repair: `expect(hits).toEqual([rateKey(tenantId)])`
   in those three places and the comment corrected. This is not a weakening: main had no such headers,
   and the helper is stronger than leaving them out of the comparison.

5. **NOTE. A refusal of the gate's settings read that is not the cap is charged to nobody.** With the
   settings entry older than 30 s and the tenant `incoming`, `restored` or `moved`, or its database
   down, `portalStateStage` (`packages/server/src/portal/state.ts` 157 to 166) passes the error on:
   `503 TENANT_MOVING` or `SERVICE_UNAVAILABLE` without `RateLimit-*` headers, not counted in usage,
   while the same refusal one stage later (entry still kept) is charged and counted. It comes before
   the body is read, so it tells nothing about an address; while it lasts `rate.tenant` does not bound
   a stranger's requests, only the database cap does. The T20CS01 line of `docs/DECISIONS.md` covers
   "a 500 of a settings read"; after the merge it is these two 503s as well. Repair: say so there and
   in the "Not charged" list of `docs/THREAT_MODEL.md` (line 765).

6. **NOTE (older than the merge, T20C-F7, open).** A start whose write fails after `authorize` found
   the user (a wait of 5 s for the settings row, a lost connection inside the transaction) answers
   500, an unknown address 200. The merge closes the time half (the floor); the status half stays.

7. **NOTE.** In `observe`, `over.portal.users` is counted inside `apply`; when `withDelegation` runs
   the write again after a publish, one invitation counts twice. A counter only.

## The changed tests: what each proved and proves now

- `signin.test.ts`, attack 23, second half. Before (T20C): a spy on `db.read`; exactly one read per
  start and the challenge id older than the id made at that read, for a known, unknown, disabled and
  spent address. Now: a getter on the handle's `tenantId`, which `runWriteTransaction` reads once
  before it asks for a place or a connection (`packages/db/src/tenant-db.ts`, unchanged by the merge);
  exactly one opening per start, the challenge id older than it, and `db.read` never called. An id
  made in `authorize`, in `apply` or after the transaction still fails it. Not weaker; it now also
  proves that no address gets a read of its own. First half unchanged.
- `signin.test.ts`, attacks 10 and 11: code unchanged, one comment. Before: a known address whose
  read had run and whose write the cap refused answers like an unknown one. Now: a known address
  whose one transaction the cap refused answers like an unknown one that ran. Both still fail without
  the `TenantBusyError` branch (429 against 200, 429 against 400). See finding 2.
- `signin.test.ts`, attacks 7, 8 and 9: unchanged, and still fail without their repairs (8: a NUL
  would reach the `select` and answer 500).
- `tenant-moving.test.ts`: every assertion of main is kept (37 `expect` before and after). The two
  floored cases get `rateStore: fullBuckets()` and ask one hit per request beside one wait. Main
  proved one status, body and header set for six senders in four states; it proves the same with the
  `RateLimit-*` headers inside the comparison.
- `service-unavailable.test.ts`: the same store in the one comparing case, one `expect` more (one
  hit), none less.
- `limits-support.ts`: `fullBuckets` added, nothing else changed against T20C.
- `limits/status.test.ts`: both exact lists (`toEqual`) end with `portal.users`, `portal.links`;
  main's case with `api.keys` gained the two keys. Nothing loosened.
- `isolation/portal.test.ts`: the merged file is T20C's plus exactly main's 59 added and 3 changed
  lines; only the imports were joined by hand.
- `fair-use.test.ts`: the exact list is main's sixteen keys plus T20C's two, in the order of
  `FAIR_USE`; the title says eighteen, and the file has eighteen.
- `rate.test.ts`, `quota.test.ts`: byte for byte T20C's. No test file is deleted against either parent.

## What was checked and found right

- `signin.ts`: one `commitChange` for every well-formed start and verify. The challenge id is made
  before it (271); `unstorable` sits inside `authorize` (157), so an address the database cannot hold
  opens the same transaction and meets `hosting.enter` and the cap like any other; `StartRefused` and
  `VerifyRefused` roll everything back; `TenantBusyError` comes from `takeTenantWorkPlace`, before the
  transaction and before anything is known of the address, so the 200 or 400 it becomes is the same
  for everybody. Refusals of `hosting.enter` and a lost database are thrown after the floor for every
  address. Known, unknown, disabled and over-limit addresses and an invented challenge: same status,
  body, header names, floor and one charge of `rate.tenant`; only an issued code writes (code row,
  audit, event, pointer, feed), and only a counted try writes on the verify.
- Guessing: 5 tries a code (guarded `update`), 5 codes a user and 200 a tenant an hour by rows and by
  events, both under the settings row's lock; a try refused by the cap or by the database compares
  nothing and counts nothing.
- `app.ts`: the order is request id, headers, origin, body limit, settings refusal, build check, open
  routes, host, the app's rate store, gate, usage, cap counter, tenant bucket, `shut`, host routes,
  rpc, 404. Every stage of both sides is there once. `onError` keeps T20C's headers on the cap's 429
  and main's `TENANT_MOVING`, mismatch line and `SERVICE_UNAVAILABLE`; an error of a route is caught
  at the route (hono 4.13.23 `compose`), so the rate stage still sets its headers and usage still
  counts it.
- `rpc.ts`: unknown path, session read in the host's tenant, the subject's bucket
  (`[tenant, 'portal', 'u:<id>']`), state and feature, stage, then `withPortalAccess` and main's
  `procedureErrors` and `withRetryAfter`. Tenant id, limits and subject all come from the host stage,
  the gate and the session row; nothing is charged or written for another tenant.
- `portal-users.ts` and `limits/quota.ts`: the role judgement, the ceiling lock, the count and the
  insert are in the one `apply`; the locks go roles, ceiling, row and nothing takes them the other
  way (`tenant.user_roles:` and `tenant.portal_users:` are different advisory keys; `update` never
  takes the ceiling lock); no second transaction of the tenant is opened under them. `ceilingRefusal`,
  `reached` and `void over(...)` are as both sides wrote them.
- `fair-use.ts`: eighteen keys, the two new ones with default 1,000 and in `orDefault`; no other list
  of limit keys in the code lacks them.
- `docs/DECISIONS.md`, "T20D: merge of T20C before it lands": each line was held against the code and
  is true (the core limits of `tools/accept/suites.json` add up to 12,594 s and `portal:rate` is not
  in it; `KL3` is the one reading from T20C; the item in `docs/HUMAN_TODO.md` is number 8).
- `packages/db` is main's, untouched by the merge.

## Commands

- `git show --cc 96e388662`, `git diff` of the merge against each parent and of each parent against
  the merge base `3d3529be0`, per file; `git show 96e388662:<file>` for the files named above.
- No test, no `pnpm verify`, no edit, no commit.

## Left open

- The three SHOULD above; none blocks the merge.
- Not read beyond their conflict hunks: `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`,
  `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md`, `tools/kpi/limits-child.ts`.
- The result of the full `pnpm verify` that was running is not part of this review.
