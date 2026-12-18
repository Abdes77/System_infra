# TS7AS09 · Cleanup of the old primary and the switch back

## Outcome

After a disaster the old primary may come back. It must not keep a replication slot (a slot keeps every
write-ahead file on its host until dropped), must not accept application connections, and must be
rebuilt as the standby of the new primary before anyone switches back (design 2.9). After this step
`pnpm standby:cleanup --old-primary <name>` does that on a returned database, a planned switch does the
same to its old primary at once, and the whole round trip (disaster, cleanup, rebuild, planned switch
back) loses no acknowledged row. The fence and the role of a database change here: independent review.

## Read

- `docs/design/part-31.md` sections 2.7, 2.9, 5.1
- `tools/standby/switch.mjs` (stages, state file, `runSwitch`), `setup.mjs` (`standbyInit`, the guard,
  `--rebuild`), `config.mjs`, `secrets.mjs`, `status.mjs`, `pg-local.mjs` (`kill`, `restart`),
  `test/support.ts`, `test/switch.slow.test.ts` (the writer of acknowledged ids)

## Owns

- `tools/standby/cleanup.mjs` (new); `package.json` script `standby:cleanup`
- `tools/standby/switch.mjs`: the planned switch's cleanup of its old primary, inside stage `open` and
  recorded in that stage's result (no new stage: TS7AS06's resume test must keep its stage list)
- `tools/standby/setup.mjs`: only if the rebuild of a cleaned database needs it (see the decision below)
- `tools/standby/test/cleanup.test.ts` (fast), `switch-back.slow.test.ts`; additions to `no-leak.test.ts`
- `docs/DECISIONS.md`: new lines at its end

## Do not change

- The tests of TS7AS03 and TS7AS06 (`setup.slow.test.ts`, `sync.slow.test.ts`, `switch.slow.test.ts`,
  `switch.test.ts`): they must pass unchanged. Migrations; `packages/**`.

## Interfaces

- `standbyCleanup({ name, url, log })` and `pnpm standby:cleanup --old-primary <name>` (the database is
  the primary of that name in the current environment, which is the old primary before the variables
  are swapped): the database fenced as in stage 2 (`revoke connect … from public`, `grant connect` to
  `erp_migrator`, `erp_replicator`, `erp_backup`, application backends ended), publication `erp_standby`
  dropped, the slot `erp_standby_<name>` dropped when present (and only that slot), `standby.state`
  set. Repeat-safe: a second run changes nothing and says so.
- The planned switch does the same to its old primary right after the standby is open (in stage `open`).
- Tests call `runSwitch` with explicit `targets: []` (or a `local`-driver target), the driver and
  `STANDBY_AFTER_SWITCH` set explicitly: never `targets.json`, Vercel or `pnpm jobs:rebuild` by default.
- Decision to write into DECISIONS (the design disagrees with itself): design 2.9 says cleanup "sets
  its role to none", but `standby:init`'s guard lets a database with tenant rows be rebuilt only with
  `--rebuild` and role `standby`, so a cleaned old primary at `none` could never become the standby of
  the switch back. Set the role to `standby` (meaning: fenced and to be rebuilt as a standby) and keep
  the guard as it is; the alternative (accepting `none` under `--rebuild` when the database is fenced
  and its `pair` matches) loosens the guard against wiping a live database, so it is not taken. If you
  find a better reading of the design, keep the guard at least as strict and say why.
- Switch back, as the runbook will describe it: `standby:cleanup` on the returned database; the
  variables swapped (the old primary is now the standby of the new primary); `standby:init --rebuild`;
  `standby:switch --planned` at a quiet hour.

## Track rules (every TS7A step)

- Work with targeted `pnpm test <paths>` and `pnpm typecheck`; run `pnpm verify` once at the end, in the
  background with its output in `.tmp/verify.log`, waiting with sleeps of at most about 9 minutes (verify
  takes about 800 s, longer than one shell call). Reviewers do the same.
- Every replication wait is a deadline-polled condition (`waitFor` of `pg-local.mjs`), never a fixed sleep.
- Fast tests reach a refused address as `127.0.0.1:1`; an unresolvable host (`*.invalid`) only in
  `no-leak.slow.test.ts` if it can stall; inject `connect_timeout` of at most 2 s and short heartbeat
  limits. `no-leak.test.ts` stays under 20 s in all; report its duration from `.tmp/verify/vitest.json`.
- `pg_ctlcluster 16 main start` before any database command.
- Reuse before port: the fence of stage 2 and the init's rebuild are reused, never copied; DECISIONS
  lines `- TS7AS09: reuse existing <thing> instead of port (<why>)`. A duplicate is a MUST finding.
- Cluster tests are `*.slow.test.ts` (acceptance suite `standby`). Report each slow file's wall time and
  the seconds added to verify (about 800 s of 1,000 s; near it run
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`). Never raise a limit or loosen a test.
- No credential value in the repository or output. Stop every cluster.

## Tests

- `cleanup.test.ts` (fast): argument checks; a name that is not a pair is refused without a connection.
- `switch-back.slow.test.ts`: a pair with a writer recording acknowledged ids; disaster switch after
  `a.kill()`; `a.restart()`; before cleanup `erp_client` can still connect to `a` (the danger), after
  `standby:cleanup` it gets `42501`, `a` has no publication and no `erp_standby_` slot, a second cleanup
  changes nothing; `a` rebuilt with `standby:init --rebuild` as the standby of `b` (variables swapped)
  and streaming; writes on `b`; planned switch back to `a`; every id acknowledged on `b` before the
  fence is on `a`; afterwards `b` is fenced, has no publication and no slot, and its role is `standby`.

## For the reviewer (independent review: tenant isolation)

Check a returned old primary can never serve application roles after cleanup, the rebuild guard is not
weakened, only the track's own slot and publication are dropped, and no output carries a secret.

## Done when

- `pnpm verify` exits 0.
- `pnpm test tools/standby/test` passes.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/switch-back.slow.test.ts tools/standby/test/switch.slow.test.ts tools/standby/test/setup.slow.test.ts`
  passes; nothing left under `.tmp/standby`.
- `pnpm standby:cleanup` exists in `package.json`.
- `docs/DECISIONS.md` has the role decision and the reuse lines.

## Out of scope

The timed rehearsal (TS7AS10); the runbook text (TS7AS13).
