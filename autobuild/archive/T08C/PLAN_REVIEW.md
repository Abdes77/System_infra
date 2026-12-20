# Plan review of track T08C

## Round 1

Three read-only critics in parallel, each on Opus at `high` (completeness and architecture, step
design, model/effort/cost). The completeness critic runs on Opus instead of Fable: no agent runs on
Fable (`autobuild/CHAIN.md`, "Fable reviews wait for the owner", 9 December 2026). The coordinator
sent 22 findings to the planning agent, who applied them as follows.

### Models

1. **Applied.** `models` is `["haiku", "sonnet", "opus"]`, so no retry or rescue climbs to Fable.
   Every Fable review (T08CS05 to T08CS09 in the new numbering) is Opus at `high` by an agent that
   did not see the work; each `why` says so and names `autobuild/FABLE_OWED.md`. Re-judged on their
   own merits, T08CS01 (kind, frozen clauses, the grant row) and T08CS04 (formula checks, the
   hidden option) keep an independent Opus review at `high`.
2. **Applied.** `autobuild/FABLE_OWED.md` was written by the planner: one line each for T08CS05 to
   T08CS09, plus T08CS01's `grantOfKind` row under T08CS06; commits are filled at closing.
3. **Applied.** The `user.id` rewrite is fixed in the T08CS05 brief and in the wording of §2.11.
   Every comparison, list or `empty` node with operand `{ var: 'user.id' }` becomes "never true"
   (`{ op: 'empty', arg: { field: 'id' } }`) under an even number of `not` nodes and "always true"
   (its `not`) under an odd number. The condition language has no literal true or false; `id` is
   never empty. §2.12 now also covers a holder condition that is an `or` holding a deep-equal of the
   role's root among its direct arguments, with the test "the role plus a second conditional role
   gives `[]`".
4. **Applied.** Harden is Opus at `xhigh`; the check procedure is Opus at `high`; the documents
   review is Opus at `medium`.

### Correctness

5. **Applied.** T08CS01 owns `packages/api-contract/src/schemas/config.ts` (and `test/types.ts`):
   - `workflow` joins `kinds`, the live and new object schemas, and `objectBodySchema` (before
     the theme schema). The body schema comes from a schema `@erp/config` exports, because
     api-contract may not import `@erp/workflow`.
   - The `actionSchema` form of `runWorkflow` moved to T08CS02, with the action split (item 12).
   - Tests: draft output validation and a granted add reaching the handler (`builder.test.ts`),
     resolved output with a `runWorkflow` page (T08CS02, `config.test.ts`).
   - Checks `pnpm test packages/api-contract` and `pnpm check:contract`.
6. **Applied.** The frozen clauses of `configuration.md` §7 now change in the steps that change
   the behaviour:
   - T08CS01 appends the `workflow` row of the grant list to §7.3.
   - T08CS07 appends the caller's publish/rollback check to §7.3, §7.14 and §7.15, with a
     record-line check naming `autobuild/reports/T08CS07.review.md`.
   - The wrong plan line ("no clause of §7 changes") is corrected in `T08CS01-decisions.txt`.
7. **Applied.** The staff path, in T08CS07:
   - A staff actor (`actor.staffId` set) skips the cover and hidden-field checks; `too_many_active`
     still applies.
   - The user comes from `t.actor.userId`, never `ctx.user.id`.
   - It is tested through `tenantConfig.publish` and `tenantConfig.rollback`.
   - T08CS09 lists `tenantConfig.draftApply`, `publish`, `rollback` and `upgrades.rollback` in its
     paths.
8. **Applied.** One predicate `hiddenFor(holder)(typeId, fieldId)` lives in `publish-check.ts`
   (T08CS07) and is used by T08CS08. It is true for:
   - a type with no entry and no `all`;
   - a type whose `read.allow` is not `true`;
   - a hidden field.

   Tests: a trigger on an unreadable type gives `invalid_formula`. `workflows.check` answers a
   hidden field (in a formula, in `trigger.fields`, in `values` keys) and an unreadable type exactly
   like a nonexistent one, with the same code and path. T08CS09 checks it.
9. **Applied.** `workflow-kind.test.ts` asserts stack issues by code (`filter` or `toContainEqual`)
   and asserts no patch or unit shape, so the later steps that protect it are not blocked.
10. **Applied.** Acceptance (now T08CS10):
    - The suite command lists the eight files explicitly, the same in the brief and the check.
    - The fast `suites.json` checks and `--check --extras` come before the long run.
    - `mkdir -p .tmp` comes first.
    - A check requires that when the record index is not fully ready (or `RECORD_INDEX=off`),
      `kpi.json` K3 equals `HEAD`'s and the K3 row says "not measured".

### Should

11. **Applied.** The spec names exist:
    - T08CS01 runs `pnpm test:e2e e2e/builder-flow.spec.ts e2e/connections.spec.ts`;
    - T08CS06 runs `pnpm test:e2e e2e/connections.spec.ts e2e/a11y/connections.spec.ts`.
12. **Applied.** The action is its own step, T08CS02 (Sonnet at `high`, Opus review at `high`; a
    fully specified union member that typecheck and named tests catch). The rest is renumbered:
    - T08CS03 units, T08CS04 formula checks, T08CS05 service policy and cover;
    - T08CS06 editing, T08CS07 publish check, T08CS08 `workflows.check`;
    - T08CS09 harden, T08CS10 acceptance, T08CS11 documents.
13. **Applied.** T08CS06 owns `builder-grants.test.ts` and gives its workspace `workflows.core`.
    T08CS01's `freshBody` workflow needs only that key.
14. **Applied, the first option.** In `upgrade-merge.test.ts` and `workflow-units.test.ts`, T08CS03
    builds only bodies that stay valid under T08CS04's checks: no step another step names is
    removed, and no member points at a missing step.
15. **Applied.**
    - The trigger scope is `scopeAt(body, 'trigger')` (an id that names no step gives the trigger's
      variables). `triggerScope` is not exported.
    - Sort order: path, code, then `from`, with an issue without `from` first.
    - A typeless trigger gets an environment without fields.
    - Connector-fixed outputs are deferred to T08E/T08D, with a plan line. The comment in
      `packages/workflow` (T08B's, protected) is left alone, and the plan line records why.
16. **Applied.** The cache has two levels:
    - the schema digest, computed once per `stackIssues` call;
    - then the body and the hidden set, 500 entries in all.

    A test proves two hidden sets never share an entry. SHA-256 is not used: `@erp/config` is
    browser-safe and Web Crypto is asynchronous, so the canonical JSON string is the key.
17. **Applied.**
    - T08CS04 adds a `.dependency-cruiser.cjs` rule: config imports `parse` and `check` only from
      `src/workflow-check.ts`. A grep check backs it.
    - `tools/bundle/report.mjs` refuses, for good, a client shell that holds the parser, with a test
      (`tools/bundle/test/report.test.ts`).
18. **Applied.**
    - T08CS03 owns `fixtures/v2/tenant-patches-all-kinds.json` (a workflow patch entry with a
      `/steps/<id>` unit) and adds a conversion fixture with workflows.
    - T08CS01 checks K7 for at least 66 cases, T08CS03 for at least 67, acceptance for 67.
19. **Applied.** In T08CS07:
    - "Nothing written" includes no `audit_log` row and no outbox event, on both storages.
    - The role ids are read in the publish transaction, through `roleIdsOf` of the check.
    - The conservative consequence for draft-only record types is recorded (plan line) and pinned
      by a test.
20. **Applied.** T08CS01 owns `en.json` (`admin.upgradesPage.kind.workflow`) and the generated
    `ar-XB.json`. Its check regenerates `ar-XB.json` with `pnpm i18n:test-language` and compares it.
21. **Applied.**
    - The documents step allows no heading inside its subsection, and its check ends the section at
      `^#{2,3} `.
    - It fixes the T08A line "scope tenant, grant `customize`" (a check makes sure none is left).
    - T08CS06 and T08CS11 each add a `- T08CS0x:` line naming the other tracks' lines they rewrite.
22. **Applied:** this file.

Nothing was rejected. Two findings were applied in a different form, each giving the reason above:
- item 15: the protected comment in `packages/workflow` is left as it is;
- item 16: the cache key is a string, not a SHA-256.

## Validator warnings

- "the last step should be kind `accept`": the order is required. `autobuild/CHAIN.md` (track
  session, step 3) puts the acceptance run of the track first and the refresh of the documents
  after it, and the documents step (T08CS11) copies the readings that acceptance (T08CS10) records.
  The documents step depends only on hardening, so it still runs, with "not run" rows, if
  acceptance is blocked.
