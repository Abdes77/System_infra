Mark: **after TADH, TADS, TADM**. Needs `advertising.manage` and TADS's handlers of `tenant.stop` and `tenant.start`. Merged code
wins over the names here and in the spec (contract section 3).

# TADOS14 · Changing procedures

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1913 Q41.1920 Q41.1923 Q41.1924 Q41.1925 Q41.1940 Q41.1950`
- After: TADOS02b, TADOS13

## Outcome

Staff with the right permission can stop, start, seal, unseal, close a breaker, set the ceiling, flip the smaller switches, enter
version facts and switch the overview off; everybody else is refused, and each use is in the staff audit.

## Read

- `autobuild/steps/TADO-contract.md`
- `packages/server-admin/test/advertising/overview/cases/permissions.ts` and `switches.ts`
- `packages/server-admin/src/advertising/{switch,write-tenant}.ts`,
  `packages/server-admin/src/procedures/advertising/{overview,platforms,tenant}.ts`
- `packages/server-admin/test/staff-roles/matrix.test.ts` and `coverage.test.ts` (they walk the contract)
- `docs/THREAT_MODEL.md`: the rows on staff

## Owns

- `packages/api-contract-admin/src/advertising/{overview,platforms}.ts`
- `packages/server-admin/src/procedures/advertising/{overview,platforms}.ts`; one call each in `tenant.ts` after `tenant.stop` and
  `tenant.start`
- `packages/server-admin/test/advertising/overview/{change-procedures,permissions}.test.ts`
- added lines: `contract.ts`, `index.ts` of both packages, the rows of `matrix.test.ts`

## Do not change

- Any other handler of TADS; `switch.ts` but for a fault found here, which the report names. No permission is added.

## Interfaces and what is settled

- The eight: `overview.switch`, `platforms.stop`, `.start`, `.seal`, `.closeBreaker`, `.setSwitch`, `.setFacts`, `exposure.set`.
  Each is a thin call in one transaction with `context.audit.record`; `stale`, `still_running`, `large_change` are `CONFLICT` with
  that reason. The contracts take the five platforms and refuse `amazon`. `setFacts` and `dailyLimit`: contract section 2, "One
  number with TADR".
- The member `what` of `setSwitch` lists only the switches whose column is in `main`.
- `renewTenant` runs after the commit and never fails its caller.

## Done when

- `permissions.test.ts`: the thirteen procedures over all callers of the cases; `manage` cannot seal, close a breaker or set the
  ceiling; `money` alone cannot stop; a tenant's user and an API key reach none
- each procedure once, twice and with an old value: the answer, the stored row, one audit row with reason, before, after and the
  number woken
- `tenant.stop` shows in the overview at once; with the overview row locked, its database slow or the pass off, `tenant.stop`
  answers all the same
- marks (Q41.1904) in no answer and no audit row
- `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` pass
- the gate's other commands exit 0 (contract section 1), and last, builder only, `node autobuild/steps/tado-checks.mjs save
  TADOS14`: the full `pnpm verify` ended with exit 0 and its line `Verify: exit 0 in <s> s` is in the report

## Out of scope

- Alert rules (TADOS15).

## Review

Read exactly: `src/procedures/advertising/{overview,platforms}.ts` and the two lines in `tenant.ts`;
`packages/api-contract-admin/src/advertising/{overview,platforms}.ts`; the lines of this track in `src/audit.ts`;
`src/advertising/{read-tenant,write-tenant,change-index,improve}.ts`, with TADOS12's lines in `read-tenant.ts`;
`src/fleet/ads-overview.ts`; `T/{permissions,change-procedures,read-procedures}.test.ts` and `T/cases/permissions.ts`;
`src/gate.ts`; Q41.1904, Q41.1940, Q41.1942, Q41.1950. (`src/` and `T/` as in the contract.)

**The session starts this review on fable, high** (contract section 7), over TADOS13, TADOS14 and what TADOS07 to TADOS09, TADOS11
and TADOS12 read and write, on these questions and nothing else: who can call each of the thirteen with one right short; what an
answer shows of a tenant that `advertising.read` should not; does a staff page or the pass write or read under a wrong tenant.
(TADOS18 reads this step's diff for ordinary correctness.) No full `pnpm verify` unless you changed product code.
