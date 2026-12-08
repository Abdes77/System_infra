# Plan review of track T11B

One round, three read-only critics in parallel (8 December 2026):

- Completeness and architecture (fable, high): 1 MUST, 11 SHOULD.
- Step design (opus, high): 1 MUST, 13 SHOULD.
- Model, effort and cost (opus, high): 2 MUST, 9 SHOULD.

Applied by the planning agent (all MUST, nearly all SHOULD): the `@erp/db` export guard
(`exports.test.ts`) opened for exactly `probeIsolation` and `isolation-probe.ts`; browser-test
tenants older than the seed and removed afterwards, more browser files in T11BS02's check, an
opus review for T11BS02; T11BS01 reviewed at opus high, K4 measured right after the migrations,
index validity asserted, cursor and filter tests made exact; `kpi:fleet` cleans leftover fleet
tenants first and on signals, a check for leftovers, a 190 s check limit, an index-use proof at
50,000 tenants, a note on the nearly used suite-time cap; T11BS03 protects all other sign-in files
and runs the sign-in and members browser tests, Fable reviews only judgment questions;
T11BS04 checks role membership and only relkinds r, p, v, m, f, cleans scratch objects first,
proves no pooled connection keeps a tenant; T11BS06 repairs tests only (source changes =
BLOCKED), K3 at most 20 % above its start reading, KPI rows logged under T11BS06; T11BS07 may
replace generated report rows and adds one HUMAN_TODO line for the hosted probe.

Rejected: splitting T11BS01 into a separate test step, and splitting T11BS03 (more agents for
little gain; the protect list keeps the Fable review focused).

Rule of the track session: Fable stays in `models` only for the independent review of T11BS03
(sign-in email callers). Any other build, retry or review that `ab.mjs` issues on `fable` is
started on `opus` at `high` instead ("Fable builds nothing", autobuild/CHAIN.md).
