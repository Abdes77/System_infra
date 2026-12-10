# Review of TFX2S06

Problems found:

1. **Minor correctness: two snapshots could read looser than the T08C query.** `read()` in
   `tools/kpi/k3-ready.mjs` took the ready/total counts in one `psql` call and the T08C test
   (`count(*) filter (where ready) = count(*) and count(*) > 0`) in a second. When the T08C test
   said `f`, the verdict used the counts from the first call, so a not-ready row added between
   the two calls could give "ready" while the T08C test said not ready, which the brief forbids
   ("the T08C query, never looser"). Fixed: one statement now returns the ready count, the total
   and the T08C test, so all three come from the same snapshot. A race between two calls cannot
   be reproduced reliably in a test. The existing cases cover the rewritten query: ready,
   one not ready, no rows, missing marker or field, off, absent database, sh -c.
2. **Test gap: the T08C rule over all rows was not tested.** Case 2 only made a K3 field not
   ready, so a check limited to the K3 tenant and type would still have passed it. Added to
   case 2 (title unchanged): with all K3 rows ready, one more not-ready row for another tenant
   gives exit 1 with `k3-ready: not ready: 1 of 4 index fields are not ready`.

Checked and found right: exit codes 0/1/2 and their line prefixes; `RECORD_INDEX=off` handled
before any query; the database name is checked against `^[a-z_][a-z0-9_]*$`; no shell, every
query goes through `psql` of `tools/db/lib.mjs`; the marker ids are checked as UUIDs before they
go into SQL (no injection); the absent database gives exit 2 and never prints `ready (`; the
eight case titles are exact, with no timeout, sleep, retry or skip; `MARKER_ID` and `INDEXED_KEYS`
are equal to those of `tools/perf/model.ts`; the only files changed are the owned ones. No
frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row (small glue,
rule 14).

Commands run after the fixes:
- `pnpm test tools/kpi/test/k3-ready.test.ts`: `Tests  8 passed (8)`.
- `node tools/kpi/k3-ready.mjs --db erp_k3ready_absent`: exit 2.
- `node tools/kpi/k3-ready.mjs`: `k3-ready: ready (3003 of 3003 index fields ready, fields status, amount, day)`, exit 0;
  `RECORD_INDEX=off node tools/kpi/k3-ready.mjs`: `k3-ready: not ready: RECORD_INDEX=off`, exit 1.
- `node autobuild/steps/tfx2-proof.mjs owned|loosen|kept|report TFX2S06`: all exit 0.
- `pnpm verify`: `verify: ok`, exit 0 (580 files passed, 13 skipped; 22136 tests passed).

Changed: `tools/kpi/k3-ready.mjs` (one-statement read), `tools/kpi/test/k3-ready.test.ts`
(an assertion added to case 2).
