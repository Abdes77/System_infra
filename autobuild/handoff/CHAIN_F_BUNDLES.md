# Chain F's bundles of repairs

State of 25 December 2026, 04:43 UTC. Whoever goes on with chain F reads this first.

## Bundle 1: `claude/chain-f-bundle-1` at 96f13ec54 (main 8bd90d915 merged; 98622e46c, a repaired test of chain D, and the lock that a plan never switches automatic deletion on)

Holds: chain D's bundle 9a597e0b9 (208, 189, 233, 215); repairs 2 (pull request 222, with one more SCIM test); repairs 3, sign-in (pull request 223, 4497b69a6); lifecycle S1 and S2 (pull request 227, 70c29a7c1 and f70c17902). Every part has its independent review. Typecheck, lint, check, frozen and e2e-gate `--reviewed` exit 0. K1 `--gate`, one full verify and the sign-in browser specs run since 04:30 UTC in the session "Repairs 3".

It lands through pull request 222's place: push it once to `claude/chain-f-repairs-2` when it is among the next three of the lane, after merging the main of that moment; 223 and 227 then close as merged.

Deploy lines for its text:

- No migration of its own, no new variable. `TRUSTED_PROXY_HOPS` (default 1) and `CLIENT_IP_HEADER` now also decide the sign-in limits, on the admin project too; hosted check 12.T12F-1 after the release; `/api/health/ready` can answer not ready with `client-address-missing`; a console page opened before the release needs one reload before "Sign in as".
- Automatic deletion is off for every account after the release; `lifecycle.auto_delete` is given to NO account and no plan until the check for posted documents (lifecycle S4, after T15D) is in main. `pnpm seed:platform` after the release makes the key known.
- `OPS_S3_BUCKET` is not set on a hosted app before lifecycle S3 is in main.
- The script dispatch Worker is deployed again when script steps go online.

## Bundle 2: `claude/chain-f-bundle-2`

Bundle 1 and: repairs 8 (approved), repairs 6 (approved; the pieces N1 and N2 after the approval wait for a short look). To join when reviewed: repairs 1, 4, 5 with 10, 7, 9, 12, 13, and the lifecycle session's last head. Join with real merge commits; `pnpm contract:record` after each merge that touches a frozen contract; then ONE full verify, K1 `--gate`, one independent reading of the joins.

Repairs 7 and TIMPVG (pull request 234) both touch `packages/server/src/connectors/call.ts`: 234 first, then the one retry of repairs 7 by hand. Repairs 12 stands on the keeper's repairs 3, repairs 13 on the keeper's repairs 6: both land after chain C's bundle.

Deploy lines so far:

- Repairs 8: tenant migrations 0622 and 0826, additive. The order is fixed: the new code on every instance first, then `pnpm seed:templates --new-build-serves`, then the tenants' upgrades; the way back is in `docs/RUNBOOK.md`. Older code refuses a whole document that holds the new rule form.
- Repairs 6: with `FILES_S3_BUCKET` set, `FILES_SCAN=guardduty`; the scanner is switched on before the first customer uploads.
- Repairs 4: tenant migration 1124.
- Repairs 1: run `tools/config/hidden-reads.ts` after the release (it only reads).

## For tracks chain F has not started yet

- TIP8 and TIP2: take TIP1's words from 09fc4efdec5 (`claude/final-build-tip1`), not a678d6452. Count a published text with `[...text].length`. `wordsIn` also lists `$t( words:...` with `known: false`: refuse every use that is not known.
- Repairs 14 (a paid sign-up whose webhook fails) and repairs 15 (two tests red at random) are begun in local worktrees; the plan of 14 is in `autobuild/handoff/chain-f-repairs-10.md` on `claude/chain-f-repairs-10`.
