# TS7AS11a · Hardening, the known defects: one fence, a lost primary, the function region, sign-in while fenced

## Outcome

The five defects the reviews of TS7AS06, TS7AS07 and TS7AS10 left open are fixed, each with a test: the
fence exists once; a planned switch finishes when the old primary is lost after `detach`; a fence that
failed is not called `unreachable`; the switch back brings the hosting projects' function region back; and
sign-in answers 503, not 500, while the database is fenced. The audit of the whole engine is TS7AS11b.

## Read

- `docs/design/part-31.md` sections 2.7 to 2.10, 5.1
- `autobuild/reports/TS7AS06.review.md` ("Findings left"), `TS7AS07.md` ("Deviations"), `TS7AS04b.md`;
  the lines TS7AS06 to TS7AS09 and TS7AS04b of `docs/DECISIONS.md`
- `tools/standby/switch.mjs`, `setup.mjs`, `hosting.mjs` (`vercelDriver`), `seeds.mjs` (`pendingSeeds`);
  tests `switch.test.ts`, `switch.slow.test.ts`, `hosting.test.ts`, `fake-vercel.ts`
- `packages/db/src/connection-failure.ts`; `packages/server/src/auth/` (`instance.ts` from
  `createClientAuth`, `router.ts`, `index.ts`, `adapter-functions.ts` from `functionAdapter`) and its
  middleware `errors.ts`; `packages/server-admin/src/auth/` (`instance.ts`, `session.ts`, `index.ts`);
  `packages/server/test/request-path/service-unavailable.test.ts` and the staff file of that name

## Owns

- `tools/standby/fence.mjs` (new), `setup.mjs`, `switch.mjs`, `hosting.mjs`; tests `fence.test.ts` and
  `switch-lost-primary.slow.test.ts` (new); additions to the tests named above and to `no-leak.test.ts`
- In `packages/server/src/auth` and `packages/server-admin/src/auth`: item 5 only, in as few lines as
  possible and a new file where one is needed (`main`, merged after TS7AS11b, rewrote much of these folders)
- `docs/DECISIONS.md` and `docs/HUMAN_TODO.md`: new lines at their end (an item id is `9.TS7A-<n>`)

## Do not change

The assertions of the tests of TS7AS01 to TS7AS10; `isDbUnavailable` and its rule (it never looks at
`cause`; a failure inside a started transaction stays a 500, design 2.10); migrations; contracts.

## The five items (each has its own "done")

1. **One fence.** `setup.mjs` (`fenceAndEmpty`) repeats the statements of `fenceDatabase`, and `switch.mjs`
   imports from `setup.mjs`, so calling it there would be a cycle. Move `FENCE_ALLOWED`, `APPLICATION_ROLES`,
   `SWITCH_APPLICATION_ROLES`, `fenceDatabase`, `openApplicationRoles` and `endApplicationBackends` to
   `fence.mjs`, which imports neither file; both use it, and names other files import stay exported.
   `standbyInit` also ends the application connections open on the standby, after its transaction (with
   none open it signals nothing, so `erp_migrator` needs `pg_signal_backend` there only when one is).
   Done: the gate finds `revoke connect on database` in `fence.mjs` alone and no import cycle;
   `setup.slow.test.ts` unchanged and green, plus a case with an open application connection.
2. **The old primary lost after `detach`.** Stage `open` of a planned switch connects to the old primary
   again; when that fails the switch is stuck for good: `--resume` repeats it, and a disaster run finds no
   subscription. When the state file records `fenced` for the pair and nothing answers at the old primary,
   open the standby: the revoke is a committed catalog change and the final beat arrived after it. Record
   `recheck: 'unreachable'`; the report says to run `standby:cleanup --old-primary` before it serves again.
   An old primary that answers is judged as today, and one that lets an application role connect refuses
   the opening. Done: a slow test stops the switch with `stopAfter: 'detach'`, kills `a`, resumes: exit 0, `b`
   is primary, no acknowledged write lost, and `a` restarted still refuses `erp_client` with `42501`; a
   fast test with a state file without `fenced` still refuses.
3. **A failed fence is not `unreachable`.** In disaster mode `fence` returns `unreachable` for every error.
   Say `unreachable` only when no server answered (socket and name errors, a connect timeout), else
   `failed` with the cleaned reason; the switch goes on (design 2.7, best effort). The report and the KSB2
   row say it: the old primary is up and may still take writes, so its writers must be stopped now. Done:
   fast tests for each kind of error, a slow one with an old primary whose `erp_admin` keeps a way in
   (for example through a membership): `failed`, never `fenced` or `unreachable`.
4. **The function region.** Checked: TS7AS09 resets nothing. The `vercel` driver sets the function region
   to `STANDBY_HOSTING_REGION` on every switch, so the switch back restores it only if the operator
   changed that variable; with the first switch's value still set, the database goes back to Frankfurt
   and the functions stay away from it, silently. Before stage 1 of a planned switch with the driver
   `vercel` (not on `--resume`; also on `--dry-run`), read where each project's production deployment runs
   (`GET /v7/deployments`, then `GET /v13/deployments/{id}`, `regions`). If it is already exactly
   `STANDBY_HOSTING_REGION`, refuse, naming the variable: nothing changed. An API error refuses too; an
   answer without regions prints a line and goes on. A disaster switch never waits for this. Done: in
   `hosting.test.ts` a switch to `lhr1` and the switch back with `fra1` end with both projects of the
   stand-in at `["fra1"]`, the region of `apps/*/vercel.json`; the switch back with `lhr1` is refused, no
   stage called. Check the field in `@vercel/sdk@1.28.78` as TS7AS07 did (scratch folder, no dependency);
   what stays unchecked is a new HUMAN_TODO item.
5. **Sign-in while fenced.** Tried on 22 December with a server that answers `57P01` once the statement
   names an `auth_` function: a call with a session is 500 (the library wraps the driver error, so
   `onError` sees an `APIError`); `GET /get-session`, `POST /email-otp/send-verification-otp` and
   `/sign-in/email-otp` are the library's own 500; `POST /sign-out` is 200 "success" with the session not
   deleted. Wanted: 503 `SERVICE_UNAVAILABLE` with `Retry-After: 60` for each, in both APIs. Way: where
   the adapters see the raw driver error, note it in the scope of the request when `isDbUnavailable` says
   so; when the library then throws or answers 5xx, or `sign-out` answers success, throw the noted error,
   so the existing `onError` maps and reports it once. Read the other allowed routes for the same
   swallowing. Any other answer of the library stays as it is. Done: a case per route above and the staff
   sign-in in the two `service-unavailable` files, with a stand-in that lets the host stage through; a
   failure inside a started transaction is still 500; sign-in, isolation and contract tests pass unchanged.

Also read the mark of TS7AS04b in the preflight (`pendingSeeds`): phase `purged` means the standby lacks
rows its applied migrations seed. A planned switch refuses, naming `pnpm standby:migrate`; a disaster
switch goes on and its report names the files.

## Track rules

- Targeted tests and `pnpm typecheck` while working. At the end one full `pnpm verify` to its end, in the
  background with output in `.tmp/verify.log`, waiting in sleeps of at most 9 minutes, after
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`. The report has a line of its own that starts
  `Verify: exit 0 in <n> s`, written only after a run that ended so; the gate does not run it again. A red
  test outside the track: name it in the report as finding `TS7A-F<n>` and run again. The reviewer does the same.
- Waits are `waitFor` conditions. Fast tests start no cluster. Never raise a limit or loosen a test.
- Reuse before port, with DECISIONS lines `- TS7AS11a: reuse existing <thing> instead of port (<why>)`.
- Every line and error goes through the cleaner. Stop every cluster; `.tmp/standby` ends empty.

## For the reviewer (independent review: tenant isolation and sign-in, REQUIREMENTS section 12)

Read the fence end to end: `fence.mjs`, its three callers, the stages `fence`, `final-beat`, `detach`,
`open`, `--resume` and the cleanup. Ask of item 2 in which order of events two databases could take writes,
and of item 5 whether any route could now answer 503 after a change was made, or 200 before.

## Done when

- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0, and the report has the
  line `Verify: exit 0 in <n> s` of one full `pnpm verify`.
- Each of the five items holds as its "Done" says, and the mark is read as above.
- `pnpm test tools/standby/test` passes, and so do the folders `request-path`, `auth` and `isolation` of
  `packages/server/test` and `gate` and `auth` of `packages/server-admin/test`.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test` passes; nothing left running.
- `pnpm rehearse:standby --gate` exits 0.
- `docs/DECISIONS.md` has a line per item; no line removed under `docs`.

## Out of scope

The audit, KSB5 over every command, the threat model (TS7AS11b); the runbook (TS7AS13).
