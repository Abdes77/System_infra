# TINTS12 · Hardening: the attack cases of Q37.77

## Outcome

The track's isolation and permission promises are proven by attacks written apart from the code
(`autobuild/SPEC.md` Q37.77, KPIs K1, K2).

1. `packages/server/test/isolation/integrations.test.ts`, every case titled `TINT attack <n>: …`
   with a distinct number (the shape of `packages/server/test/isolation/inbox.test.ts`; tenant A
   the attacker, B the target, C a bystander with its own rule and connection), at least these
   twelve:
   1. a record event of A naming B's record id plans and pushes nothing; B's rules never run on
      A's events;
   2. a mapping, and a condition, naming a field hidden from the saver are refused, and so are
      ones naming a field hidden from the rule's role (`unknown_field`, the same answer as an
      unknown field);
   3. a field the role hides **after** the rule was saved is not in the next push (the fake
      vendor's request has no such key), and a condition on it no longer holds;
   4. A's rule naming B's connection id is refused on save; a journal row of A whose rule names
      B's connection (written directly) fails with `connection_missing` and calls nothing;
      `rules.update` cannot move a rule to another connection, object or type;
   5. `integrations.plan`, `integrations.deliver` and `integrations.sweep` run for A with real
      work and with events naming B's and C's ids: no row, record, call record or fake-vendor
      request of B or C changes or appears;
   6. no token: a planted token of A's connection appears in no procedure answer, audit row,
      outbox event, `connector_calls` row, journal row, job failure (`jobs.failures`) or log line
      (capture output as `packages/server/test/connectors/leak.test.ts` does);
   7. `integrations.events.list`, `.retry` and `integrations.rules.test` with B's ids are
      `NOT_FOUND`; a row of A whose record the member cannot read is never listed or retried;
   8. a saver without all of the role's rights cannot save a rule that runs as it
      (`run_as_exceeds`), both when the role has an action or field the saver lacks
      (`coverIssues`) and when only the role's conditions are wider (`conditionIssues` of
      `publish-check.ts`);
   9. a vendor answer that echoes the token or a header back is cleaned before anything is
      stored (the gate's and `callConnector`'s cleaning);
   10. a dry `rules.test` by a member who cannot see field F never answers F;
   11. a connection whose vendor feature is off: save refused, planning skips the rule, delivery
       calls nothing (`connector_off`);
   12. the call quota: at `workflows.callsPerMonth` a push ends `limit_calls` and calls nothing;
       an unchanged update, a skipped row and a refused one use no quota.
2. Run `pnpm kpi:k2 --gate`: rules read as a role through `buildServicePolicy`, which the
   workflow principal matrix (`packages/permissions/test/workflow-principal-matrix.test.ts`)
   already covers. If a case of this track's save check is not covered there, add a matrix file
   `packages/permissions/test/matrix/part-37-tint.test.ts` for it; otherwise say why none is
   needed.

The adapter cases of KINT2 are owned by TINTS05 to TINTS07 (their per-vendor counts); this step
does not add to them.

A defect found while writing an attack is repaired with the attack as its test. A defect you
rate medium or higher that you cannot repair here goes to `docs/security/findings.json` (format
of `docs/HOWTO.md` "Close a security finding", `"step": "open"`, with a `docs/HUMAN_TODO.md` item
and `node tools/checks/findings.mjs --report --write`).

## Rules for this step

- Reuse before port (builder rule 15): use the world and helpers of `packages/server/test/isolation/`
  (`world.ts`, `api.ts`, `faults.ts`) and the fake vendors; write no second harness. A duplicate of
  existing code is a MUST finding (TINTS13 reads this step's work as well; this step has no
  separate review). Builder rule 14; no own AI harness; no UI (rule 16); `e2e/**` untouched. Quote
  your `pnpm verify` wall time.

## Read

- `autobuild/SPEC.md` Q37.77; `docs/design/part-37.md` section 5 (TINT)
- `packages/server/test/isolation/inbox.test.ts` lines 1–120 (the shape), `world.ts` (exports)
- `packages/server/test/connectors/leak.test.ts` lines 1–60 and 110–140 (capturing output)
- `packages/server/test/integrations/{fake-vendors,deliver.test}.ts`

## Owns

- `packages/server/test/isolation/integrations.test.ts`
- `packages/permissions/test/matrix/part-37-tint.test.ts` (only if needed)
- repairs in `packages/server/src/integrations/**`, `packages/server/src/procedures/integrations.ts`, each with its attack
- `docs/security/findings.json`, `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only)

## Do not change

- Every frozen file; `tools/kpi/**`, `tools/checks/**`; `packages/server/test/isolation/world.ts`
  and the other isolation files; `packages/server/test/integrations/adapters.test.ts`; `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/isolation/integrations.test.ts` passes
- at least 12 distinct attack numbers in test titles: `grep -oE "(it|test)\(['\"\`]TINT attack [0-9]+:" packages/server/test/isolation/integrations.test.ts | grep -oE '[0-9]+:$' | sort -u | wc -l`
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass (run them in the background)
- `node tools/checks/findings.mjs --schema` exits 0
- the report maps each attack to the line of code it guards

## Out of scope

- The independent review (TINTS13); new features; adapter cases (TINTS05 to TINTS07).
