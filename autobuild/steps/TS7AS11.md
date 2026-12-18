# TS7AS11 · Hardening: roles, publication, fence, switch order, secrets

## Outcome

The standby engine is safe to hand to the owner: the role requirements are the smallest that work,
the publication copies exactly what it should, the fence and the order of the switch cannot let two
databases take writes, and no command prints a URL or a password (KSB5: 0). What the reviews of
TS7AS03, TS7AS06 and TS7AS09 left open is closed or written down with a reason, and
`docs/THREAT_MODEL.md` describes the new credential and the fence.

## Read

- `docs/design/part-31.md` sections 2.2, 2.3, 2.7, 2.9, 5.1, 8
- `autobuild/reports/TS7AS03.review.md`, `TS7AS06.review.md`, `TS7AS09.review.md`, `TS7AS10.md`
  ("Plan changes needed", deviations)
- All of `tools/standby/*.mjs`, `tools/standby/targets.json`, `tools/standby/Dockerfile`,
  `tools/rehearse/standby.mjs`, `tools/standby/test/no-leak.test.ts`
- `docs/THREAT_MODEL.md` sections "Assets", "Boundaries", "What is accepted" (for the format)
- `tools/backup/restore.mjs` (`restoreCopy`: what a restored nightly copy carries)

## Owns

- Fixes in `tools/standby/**` and `tools/rehearse/standby.mjs`, each with a test
- `tools/standby/test/no-leak.test.ts` (completed) and `tools/standby/test/no-leak.slow.test.ts` (new)
- `docs/THREAT_MODEL.md`: one added section "Standby copy and switch-over (track TS7A)"
- `docs/DECISIONS.md`: new lines at its end

## Do not change

- The assertions of the tests of TS7AS01 to TS7AS10 (a wrong one is corrected with a reason, never
  loosened); `packages/**` except a defect named in a review report; migrations; `docs/contracts/**`.

## What to examine and settle (each: fixed with a test, or a DECISIONS line saying why it stays)

1. Roles: `erp_replicator`'s attributes on each side are what design 2.3 needs and no more; the tool
   creates none; `standby:check` names every missing one.
2. Publication: `STANDBY_SKIP` is right for every schema in main (`pgboss`, `jobs.due`, `jobs.workers`,
   `meta.schema_migrations`, `standby.state`); sessions (`auth.*`) are copied, so nobody is signed out;
   `meta.online_steps` is copied (online steps run on the primary only); KSB4's test would catch a later
   table without a key.
3. The fence: application roles are ended and refused on a fenced database; disaster mode fences what it
   can reach and the report says what it could not; a returned old primary is fenced by cleanup before
   anything else; `standby.state` cannot be set by an application role; `standby.beat()` is
   `security definer` with a fixed `search_path` and executable only by `erp_replicator`.
4. Order: planned mode cannot open the standby before the fence and the final beat; `--resume` cannot
   skip a stage; the state file of another mode or names is refused.
5. A restored nightly copy (`tools/backup`) carries `standby.state` of the database it came from:
   decide what the restored database's role must be and how the runbook says to set it (a DECISIONS
   line; the runbook text is TS7AS13's).
6. Secrets: the subscription's stored connection string (`pg_subscription.subconninfo`) is readable by
   no application role; the state file, log lines, JSON output, thrown errors (`cause`, `stack`), the KPI
   rows and the Dockerfile hold no secret; the replicator credential is never a hosting-project variable.

## KSB5: the no-leak test over every command

- `no-leak.test.ts` (fast, in verify): every command (`standby:check`, `init`, `migrate`, `status`,
  `watch --once`, `resume`, `switch` with and without `--confirm`, `cleanup`, `rehearse:standby` option
  errors) run in process with a run-time marker password in every URL variable, a `SWITCH_` value, the
  heartbeat URL and `VERCEL_TOKEN`, against refused and unresolvable addresses: stdout, stderr, log
  lines and thrown messages hold no marker and no `postgres://` text.
- `no-leak.slow.test.ts` (acceptance suite `standby`): the same marker as the passwords of
  `erp_replicator` and `erp_migrator` on a real pair (`startPair({ passwords })`), through `init`,
  `status`, `watch --once`, a planned switch with the `local` driver and `cleanup`: no marker in any
  output, the state file or the rows written to a temporary KPI log.

## `docs/THREAT_MODEL.md`

An added section: the new asset (`erp_replicator` reads every tenant; held only by the watcher's and the
operator's environment, never by a hosting project; stored by PostgreSQL in the subscription), the
fence as a boundary, split brain and how the switch prevents it, data lost after `dataUpTo` in a disaster
(accepted, design 2.7), and the residual risks you accepted.

## Track rules (every TS7A step)

- Work with targeted `pnpm test <paths>` and `pnpm typecheck`; run `pnpm verify` once at the end, in the
  background with its output in `.tmp/verify.log`, waiting with sleeps of at most about 9 minutes (verify
  takes about 800 s, longer than one shell call). Reviewers do the same.
- Every replication wait is a deadline-polled condition (`waitFor` of `pg-local.mjs`), never a fixed sleep.
- Fast tests reach a refused address as `127.0.0.1:1`; an unresolvable host (`*.invalid`) only in
  `no-leak.slow.test.ts` if it can stall; inject `connect_timeout` of at most 2 s and short heartbeat
  limits. `no-leak.test.ts` stays under 20 s in all; report its duration from `.tmp/verify/vitest.json`.
- `pg_ctlcluster 16 main start` before any database command.
- Reuse before port: DECISIONS lines `- TS7AS11: reuse existing <thing> instead of port (<why>)` for
  anything you replace by existing code. A duplicate of existing code is a MUST finding.
- Report the seconds the fast tests add to verify (about 800 s of 1,000 s; near it run
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`) and the wall time of
  `ERP_SLOW_TESTS=1 pnpm test tools/standby/test`. Never raise a limit or loosen a test.
- Stop every cluster: `pgrep -fa '[.]tmp/standby/'` prints nothing and `.tmp/standby` holds nothing.

## For the reviewer (independent review: tenant isolation and secrets)

Read the role requirements, the publication list, the fence, the order of the switch and the secret
handling end to end, as design 5.1 asks. Orchestrator note: the spec gave this review to Fable; it runs
on Opus at high, and the orchestrator writes the line for TS7AS11 into `autobuild/FABLE_OWED.md`.

## Done when

- `pnpm verify` exits 0.
- `pnpm test tools/standby` passes (KSB5 fast part: `pnpm test tools/standby/test/no-leak.test.ts`).
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test` passes (with `no-leak.slow.test.ts`); nothing left
  under `.tmp/standby`.
- `pnpm rehearse:standby --gate` exits 0.
- `docs/THREAT_MODEL.md` has the section; `docs/DECISIONS.md` a line for each item 1 to 6 left as it is;
  `git diff --numstat HEAD -- docs` shows no removed line.

## Out of scope

The acceptance suites (TS7AS12); the runbook and the other documents (TS7AS13).
