STATUS: DONE

The five known defects are fixed, each with a test, and the switch reads the mark of an unfinished `standby:migrate` run.

Verify: exit 0 in 818 s

(One full `pnpm verify`, after `prune-test-tenants.mjs --all`; output in `.tmp/verify.log`. Nothing but this report changed after it.)

## Done when

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0, 0, 0.
- `pnpm test tools/standby/test`: 12 files, 279 tests passed.
- `request-path`, `auth`, `isolation` and `contract` of `packages/server/test`, `gate` and `auth` of `packages/server-admin/test`, in one run: 67 files, 1,835 tests passed.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test`: 21 files, 326 tests passed in 42 s. Afterwards `.tmp/standby` is empty and `pgrep -fa '[.]tmp/standby/'` prints nothing.
- `pnpm rehearse:standby --gate`: exit 0; KSB1 0 s, KSB2 0.7 s, KSB3 0.2 s, no acknowledged write lost. It rewrote KSB2 and KSB3 in `autobuild/kpi.json`.
- `docs/DECISIONS.md` has lines for each item; no line was removed under `docs`.

## The items

1. **One fence.** `tools/standby/fence.mjs` holds the statements; `setup.mjs` and `switch.mjs` import it. `fence.test.ts` checks that `revoke connect on database` is in that file alone and that the standby tools have no import cycle. `standby:init` ends open application connections before the copy starts. The new case in `setup.slow.test.ts` covers one open connection, a missing `pg_signal_backend` with one open, and the same with none open; the existing cases are unchanged.
2. **A primary lost after `detach`.** `switch-lost-primary.slow.test.ts` (a): stopped after `detach`, `a` killed, `--resume` exits 0, `b` is primary, no acknowledged write is missing, `recheck` is `unreachable`; `a` started again refuses `erp_client` and `erp_admin` with `42501`, and `standby:cleanup` then takes it. The same test shows that an `a` that answers and lets a role in refuses the opening. `switch.test.ts`: a state file without `fenced`, or with `failed` or `unreachable`, refuses.
3. **A failed fence.** `fence.test.ts`: refused, unknown name, connect timeout and deadline are `unreachable`; a server's error and any failure after a first answer are `failed`. The slow test (b), with `erp_admin` a member of `erp_backup`, records `failed`. The stage line, the report and the KSB2 row say to stop the writers now.
4. **The function region.** `hosting.test.ts`: a switch to `lhr1` and back with `fra1` ends with both projects at `["fra1"]`, the region of `apps/*/vercel.json`; the switch back with `lhr1` is refused with no stage called. An API error refuses; an answer without regions prints a line and goes on. A resume, a disaster switch, a plan and the driver `manual` never ask. `@vercel/sdk@1.28.78` has the path and the field `regions`.
5. **Sign-in while fenced.** New `packages/server/src/auth/unavailable.ts`, used by both instances. The two `service-unavailable` files have a case for a call with a session, `get-session`, both email-code routes, `sign-out`, `accept-invitation`, and the staff routes including `verify-totp` and `enable`. Each answers 503 with `Retry-After: 60` and is reported once, and the session or code still works afterwards. A failure inside a started transaction is still 500. I checked the tests by switching the code off: 9 cases failed without it, 4 without the rule on changes.

**The mark of TS7AS04b.** The slow test (b) sets a `purged` mark: the planned switch refuses and names `pnpm standby:migrate`, also on `--dry-run`; the disaster switch goes on and its report names the file.

## For the reviewer

- **Item 2, two writable databases:** I found one order of events. The old primary is brought back from a backup or replica older than the fence, so the revoke is missing. The report asks for `standby:cleanup --old-primary` before it serves again.
- **Item 5, a 503 after a change:** once a write of the call succeeded, or a transaction of it started, the library's own answer stays (tests: a used-up code is still 500, a sign-out that deleted the session is still 200). A single write whose connection is lost before its answer can still be a 503; that is the existing rule of `isDbUnavailable`.
- **A `failed` fence that found a way in rolls its revoke back**, as before, so every application role can still write there, not only the one named.
- **Second emptying in `standby:init`:** the test proves that the connection is ended and both sides are equal, not the race itself (a write between the first truncate and the end of the connection).

## Deviations

Each has its line in `docs/DECISIONS.md`.
- **401 as well as 5xx:** `POST /two-factor/enable` and the attempts of `verify-totp` turn a lost session read into 401, the same swallowing as sign-out's success, so a noted failure becomes 503 there too.
- **The mark:** a planned switch refuses on phase `migrating` too, not only `purged`; a mark that cannot be read does not stop a disaster switch.
- **The region check** also refuses when a project has no ready production deployment. A planned switch between two databases next to the same hosting region is refused by the brief's rule; `--driver manual` is the way.
- **Outside "Owns":** one export line in `packages/server/package.json`, the comment of `STANDBY_HOSTING_REGION` in `.env.example`, the test helper `packages/server/test/request-path/fencing-relay.ts`, and `tools/standby/test/fake-vercel.ts` (it now remembers each project's production deployment).
- **Left as they are:** the Stripe webhook stays 500 when its own reads fail (Stripe sends it again); the library still answers 200 when a stored code could not be emailed.

Rule 14: no search for other code was made; this is platform-specific code. `@vercel/sdk` was read in a scratch folder, not added.

Skipped: the region field against a live Vercel project, `docs/HUMAN_TODO.md` item `9.TS7A-2`.

UI deferred: none.
