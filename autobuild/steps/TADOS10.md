Mark: **after TADS (with TADH)**. Needs `packages/server-admin/src/advertising/switch.ts` with `platformSwitch`,
`tools/ads/platform-switch.mjs`, `platform.ads_platforms`, `ads_due`, `ads_routes`, `ads_exposure`. Merged code wins over the names
here and in the spec (contract section 3).

# TADOS10 · The switches

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1920 Q41.1921 Q41.1923 Q41.1924 Q41.1925`
- After: TADOS01, TADOS02b, TADOS03

## Outcome

Command and procedures share one implementation of stop, start, seal, unseal, breaker and ceiling; a stop and its wakes exist
together or not at all; nobody ends a newer stop with an old page or a retry.

## Read

- `autobuild/steps/TADO-contract.md`
- `packages/server-admin/test/advertising/overview/cases/switches.ts`
- TADS's `packages/server-admin/src/advertising/switch.ts`, `tools/ads/platform-switch.mjs`,
  `tools/test/ads-platform-switch.test.ts`
- the SQL of `ads_due_put`, `ads_due_tenants`, `ads_exposure_put`, `ads_platform_state`, `ads_breaker_open`; where a claim calls
  them (TADS's core)
- `packages/server-admin/src/audit.ts` (`staffAudit`), and `context.audit.record` in a changing procedure such as
  `packages/server-admin/src/procedures/limits.ts`

## Owns

- `packages/server-admin/src/advertising/switch.ts` (TADS's module, additions), `tools/ads/platform-switch.mjs` (what it must pass
  on)
- `packages/server-admin/test/advertising/overview/switches.test.ts`
- `docs/DECISIONS.md`: new lines

## Do not change

- `tools/test/ads-platform-switch.test.ts`: it passes unchanged. If it still says that a tenant without a row of `ads_exposure`
  ranks smallest (N17; asked of TADS), the session took it out of `protect`, and you change exactly that assertion, with a line in
  `docs/DECISIONS.md`. The cases. TADS's handlers and `platform_api`.

## Interfaces and what is settled

- Settled on 23 December 2026: (a) TADS keeps a budget hint beside the exposure (TADSS05b, written by TADSS12b) and TADSS19b ranks by the
  greater of the two; take the columns and the rule from the merged code and write the assertion against them, instead of reading
  `budget_usd_cents` of the overview row. (b) Sealing what is sealed already is `changed: false`, also with live routes. (c) `events`
  and `public` with a platform other than `all`: `VALIDATION`.
- Provides the functions of the table in Q41.1920 and `setSwitch` (Q41.1924), each `(tx, { staffId, …, audit })`, answering
  `changed`, the number woken, or a refusal `stale`, `still_running`, `large_change`. `renewTenant` is not called here.
- The wake first, the row of `ads_platforms` last, then audit and commit (Q41.1921). The rank by the higher of exposure and, with a
  connected account, `budget_usd_cents` of the overview row; neither known: first.
- `stopped_at` is `clock_timestamp()` when the row is written; every write sets `updated_at`; times compare with their microseconds
  as text.
- `setSwitch` knows the columns that are in `main` (`leads`, `events`, `public`, `results`); a missing one gives a `Hand-over:` line
  with the one place to change.
- Two points to check in the merged code and to report: whether each write to `ads_platforms`, `ads_breaker_open` too, sets
  `updated_at`; whether a claim's `platform_api` calls commit on their own. If the latter is not so, stop with `STATUS: BLOCKED` and
  the lock order.
- The chain session's own list of Fable reviews named this step; the spec's outline counts: opus here, Fable with TADOS11.

## Done when

- every case of `switches.ts` runs against real rows in a scratch database
- a kill (a connection ended) at each statement of a stop: stop, wakes and audit row are all there or none
- the wake writes the rows `ads_due_put` would write; order of the hand-out as the cases say; a closed tenant is not woken; a
  repeated stop changes no stored value and wakes again
- 5,000 tenants: the transaction at most 2 seconds, the row `all` held at most 50 ms, both in the report; a stop beside
  `deleteTenant` and beside a claim: no deadlock in 200 tries
- a search over the source finds SQL that writes `ads_platforms` nowhere else but in tests, migrations and definer functions
- TADS's own test passes unchanged
- the gate's other commands exit 0 (contract section 1), and last, builder only, `node autobuild/steps/tado-checks.mjs save
  TADOS10`: the full `pnpm verify` ended with exit 0 and its line `Verify: exit 0 in <s> s` is in the report

## Out of scope

- The procedures (TADOS14), how far a stop is (TADOS11).

## Review

By an agent that did not see the work, on Opus at high. Lock order against the claim, `ads_exposure_put` and `deleteTenant`; an old
value that passes as fresh (microseconds, `infinity`, null); a stop that commits while its wake is short of a tenant. No full `pnpm
verify` unless you changed product code.
