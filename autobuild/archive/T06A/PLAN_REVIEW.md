# Plan review of track T06A (live updates, the change feed)

Three read-only critics read `autobuild/PLANNING.md`, the spec, `docs/design/part-06.md`, the plan
and every brief (17 December 2026). All three ran on Opus at high; the completeness and
architecture critic would have run on Fable (owner, 9 December 2026: no Fable until the owner
says so), so it has a row in `autobuild/FABLE_OWED.md`.

| Critic | Model | MUST | SHOULD |
| --- | --- | --- | --- |
| Completeness and architecture | opus, high (Fable owed) | 4 | 8 |
| Step design | opus, high | 4 | 10 |
| Model, effort and cost | opus, high | 4 | 9 |

## Round 1: what changed

- Polls answered from memory no longer build access: `ProcedureMeta.access: 'lazy'` for
  `changes.since` only, versions remembered per tenant and user; independent permissions review of
  T06AS05 (Fable owed). KFD1 and KFD3 are measured through the HTTP request path with real sessions.
- The totals memory key covers everything `totalsParts` builds (with every parameter, so
  `$user.id` and `now`), the cap flag, the configuration version and the hidden fields; previews
  get no memory.
- `bumpFeedEpoch` writes through `commitChange` as the migrator (`feed.epoch_bumped`).
- `feed.ticks` gets forced row-level security (insert only with the tenant set and the
  transaction's own `txid`), not column grants (tenancy §1.5 forbids those to `erp_client`).
- `tenantDatabaseIds` reads `loadDbEnv('client')`, not the dispatch URLs.
- Poll-wait helpers (`waitForHorizonPast`, `pollUntil`) so tests never assert on the first poll
  after a commit; a 20 s per-file budget is checked for new test files.
- `kpi:feed` is run directly, not added to `tools/accept/suites.json` (the extras total sits at
  16,180 of the 16,200 s cap in a protected test; the cap is not raised). T06AS10 measures without
  `--gate`; a new optimize step T06AS10b gates.
- The acceptance gate checks recorded results instead of running 2-3 hours of suites again;
  K5-K7 are compared with the start within stated margins.
- Splits: T06AS04b (the restore swap carries `feed.all`), T06AS07a/T06AS07b (poller, provider
  wiring). One opus-high review covers 07a+07b+08. Dependencies loosened so a blocked browser step
  does not skip hardening, measurements, acceptance and documents.
- Runtime: cross-type re-reads (`dependentsOf`), `me.get` at once after a refused poll, lock and
  channel named per tenant and user, no 30 s re-read for queries mounted before `me` resolves.
- Checks that `pnpm verify` already runs were dropped; vacuous checks were made exact.

## Rejected

- `max_attempts` 3 (cost SHOULD 5): CHAIN.md fixes it at 4.

## Precondition

The build starts its first gate only after TVSP is merged into `main` and `main` into this branch
(verify is over its 1,000 s limit before). Each step's report states verify's wall time.

Every choice is a line in `docs/DECISIONS.md` (prefix "T06A plan review round 1:"). A second round
was not run: every finding was applied or rejected with a reason, and the steps that carry the
riskiest changes (T06AS01-T06AS06, T06AS09, T06AS10, T06AS10b) each have an independent opus-high
review during the build.
