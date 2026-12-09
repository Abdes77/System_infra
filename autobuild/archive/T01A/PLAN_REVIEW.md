# Plan review, track T01A

## Harden

- Validator warning "no step of kind harden": fixed by T01AS23 (kind `harden`, opus high, Fable high review), a pass over every function `erp_client` may execute and the chain from `sweep_tenants`, after T01AS15 and before the acceptance run.

## Round 1 (8 December 2026)

Three read-only critics: completeness and architecture (fable, high), step design (opus, high),
model, effort and cost (opus, high). 9 MUST and 18 SHOULD findings after merging duplicates; all
27 sent to the planning agent and applied, three of them in an adapted form:

- The online step `0100` throws without `TENANT_DOMAIN` only on a non-local database (a local
  `pnpm kpi:k3` runs `pnpm db:online --target perf` without it); the checks of T01AS18, T01AS09
  and T01AS15 delete its progress row and run it twice with both variables, then assert every
  active tenant has its new host.
- The grep for SQL on `auth` tables is repeated in the checks of later steps instead of
  tightening `tools/checks/auth-imports.mjs`.
- The reserved-name migration check compares the function bodies of the files `0105` and
  `0003`, not `pg_get_functiondef`.

Resolutions between critics: T01AS02, T01AS07, T01AS08 and T01AS10 split (new T01AS19 to
T01AS22); the opus reviews of T01AS12 and T01AS13 kept (quality first); T01AS09 reviewed on
Fable; T01AS15 protects the reviewed core; T01AS16 reviewed on opus; harden step T01AS23 built on
opus, reviewed on Fable. Result: 23 steps, `node autobuild/ab.mjs validate` valid, no errors,
no warnings. No second round: every finding was applied and the validator is clean.
