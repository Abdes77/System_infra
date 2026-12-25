# Review of TS7AS11a

One defect found and fixed, one limit written down. No secret, stub, weakened test or duplicate implementation found. No frozen contract file changed, no file copied from elsewhere.

Verify: exit 0 in 751 s

(One full `pnpm verify` after `prune-test-tenants.mjs --all`, with the changes below in place; output in `.tmp/verify.log`. Only this report was written after it.)

## Problems found

1. **Medium, fixed: `accept-invitation` still answered 500 when a read of our own hooks lost the database.** The step notes failures of the library's adapters only. Before the library accepts, our hooks read the workspace's billing stage (`refuseForeignInvitation`) and its seat limit (`membershipLimit`) on another connection, and the library turned that failure into its own 500. Item 5 asks for 503 on this route, and nothing has changed at that point.
   - Change: `noting` in `packages/server/src/auth/unavailable.ts`, used around both reads in `instance.ts`. `notingAuthDb` now uses it too, instead of two copies of the same catch. The rule "never a 503 after a change" is untouched.
   - Test: two cases in `packages/server/test/request-path/service-unavailable.test.ts`. The billing-stage case failed with 500 before the fix; I did not run the seat-limit case without it. Both also check that the invitation can still be accepted afterwards.
2. **Low, written down: a second order of events with two writable databases (item 2).** The opening trusts the state file. If a planned switch is given up after `detach`, the old primary is opened again by hand (`grant connect`), and the same state file is resumed later while the old primary cannot be reached, the standby opens and both take writes. This is from reading the code, not from a run. The brief's rule allows it and the tool cannot see it, so I changed no code. `docs/DECISIONS.md` now says to delete the state file when a switch is given up; the runbook (TS7AS13) should repeat it.

## The brief's two questions

- **Two databases taking writes:** the order above, and the one the builder names (an old primary restored from before the fence). Otherwise the opening needs `fenced` in the state file. That is recorded only after the revoke is committed and the application connections have ended, and `readState` refuses a file that skips the final beat.
- **503 after a change, or 200 before one:** no route does this once a write is known to have succeeded or a transaction has started. What remains is a single write whose connection is lost before its answer; `isDbUnavailable` already treated that as a 503 elsewhere, and the brief freezes that rule. Sign-out answers 200 only when the delete succeeded or there was nothing to lose.

## Also read, no change needed

- `fence.mjs`, its callers, the stages from `fence` to `open`, `--resume`, the cleanup, and `standby:init` with its second emptying.
- The region check: before stage 1, planned only, also on `--dry-run`, never on a resume.
- The mark of `standby:migrate`, and the cleaning of the new lines.
- `ECONNRESET` counts as "no server answered". That follows the brief ("socket errors"), although something accepted the connection; in a disaster report such a primary is called `unreachable`.
- In the staff sign-in, the library's clean-up of expired codes counts as a change, so a connection lost after it can stay a 500. That errs on the safe side.

## Commands run

- `pnpm typecheck`: passed. Lint and the checks ran inside the full verify.
- `tools/standby/test`, `request-path`, `auth`, `isolation` and `contract` of `packages/server/test`, `gate` and `auth` of `packages/server-admin/test`: 79 files, 2,116 tests passed.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test`: 21 files, 326 tests passed.
- `pnpm rehearse:standby --gate`: exit 0; KSB1 0 s, KSB2 0.7 s, KSB3 0.2 s, no acknowledged write lost. It rewrote KSB2 and KSB3 in `autobuild/kpi.json`.
- `.tmp/standby` is empty and no private cluster is running.

## Files changed

- `packages/server/src/auth/unavailable.ts`
- `packages/server/src/auth/instance.ts`
- `packages/server/test/request-path/service-unavailable.test.ts`
- `docs/DECISIONS.md` (two lines at the end)
- `autobuild/kpi.json` (by the rehearsal)
