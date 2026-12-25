# T15K, review of the applier guard for `hosting.enter`

**Verdict: approved, nothing blocks.** The guard now refuses the new function in every ordinary spelling, the proof is honest
and today's applier is clean. Three low findings: findings 1 and 2 are one line each and best taken with this change.

Reviewed by an agent that did not see the change being made. Commit 16f6c407b (reviewed before it was committed; same content): `packages/server/src/packs/apply.ts`
(comment), `packages/server/test/packs/hardening.test.ts`, the last line of `docs/DECISIONS.md`. Nothing but this file was changed.

## Findings

### 1. Low: a few spellings that change the tenant still pass the pattern

`packages/server/test/packs/hardening.test.ts:246`. Each was run in SQL as `erp_client` in a rolled-back transaction; each
changed (the last: emptied) `app.tenant_id`, and the pattern matches none of them:

- `set local search_path to hosting`, then `select enter(...)` (new with `hosting.enter`)
- `set local "app"."tenant_id" = ...` and `set local app . tenant_id = ...` (older gap)
- `reset all` (older gap; the tenant becomes empty, so rows disappear rather than leak)

The pattern also refuses an honest `import ... from '../adapters/hosting.ts'`. It fails loudly and no applier needs it today.

Fix, checked against all these texts, the present bad examples and both applier modules:

    'the tenant of the transaction':
      /\bset_config\b|\bapp\b["\s]*\.["\s]*tenant_id\b|\bhosting\b["\s]*\.(?!ts\b)|\bsearch_path\b|\breset\s+all\b/i,

and in `bad`, each with the name `the tenant of the transaction`:

    'tx.query(`set local search_path to hosting`)'
    'tx.query(`set local "app"."tenant_id" = x`)'
    'tx.query(`reset all`)'

If taken, add `search_path` and `reset all` to the list in the comment of `apply.ts`. Not worth catching: `hosting/**/.enter`,
`U&"\0068osting".enter`, a schema name put together from a variable. They work in SQL, but nobody writes them by mistake, and
the guard is documented as a rule for platform code, not a barrier.

### 2. Low: the list in THREAT_MODEL row TK-3 is no longer complete

`docs/THREAT_MODEL.md:1016` lists what such a file may not name and ends `set_config`, `app.tenant_id`. Nothing in it is
false, and its admitted rest (an applier can change its tenant) still holds, but a reader takes the list as whole.

Fix: after `` `app.tenant_id` `` insert `` , the database schema `hosting` (`hosting.enter` sets the tenant too) ``.

### 3. Low, older than this change: ARCHITECTURE says the list of appliers is empty

`docs/ARCHITECTURE.md:8793`: "The list is empty today: part 15 adds `tax` (T15K), part 18 `chart` (T18L)."
`packs/appliers.ts` imports `./tax.ts` in this branch.

Fix: "The list has `tax` (T15K); part 18 adds `chart` (T18L)." It may wait for the track's closing documents.
The sentence about the guard (line 8797) says "names such as" and stays true; this change needs nothing there.

## What was checked

- **Pattern.** Caught: any case, quotes, spaces and line breaks round the dot, `set local "app.tenant_id"`. Not refused:
  `hostingSettings.x`, `app.tenantId`.
- **Other functions**, from the migrations and from the catalog of `erp_test` (what each role may execute):
  - `erp_client`: `hosting.enter` is the only one that sets `app.tenant_id`. `feed.expire()` runs dynamic SQL, but only
    empties the coming change-feed partitions. The `platform_api` functions set no configuration.
  - `erp_admin` also has `tenant_fn.purge_tenant`, `restore_stage_put`, `restore_stage_clear` and `restore_swap`. They set the
    tenant and put it back before they return, but act on the tenant they are given. The guard does not name `tenant_fn`.
    No finding: `erp_client` may not call them, and the only caller of `applyPack` is the client API (`procedures/money.ts`).
  - `hosting.set_state` is granted to neither role.
  - Role: none of the app roles is a member of another role, so `set role` gives them nothing. Transaction: `tx.query` uses the
    extended protocol, so one text cannot carry a second statement such as `...; commit`.
- **Proof test.** It calls the real function through `getTenantDb(...).read`, whose default role is `client`, and compares the
  tenant before and after. It cannot leak: `enter` sets the value for the transaction only, the transaction is read-only,
  `p_write` is false (no lock, no row), and every pooled transaction sets its tenant first. Both tenants are its own and
  are purged in `afterAll`. The id `main` is where `createTestTenant` puts them.
- **Present applier.** `packs/tax.ts` and the one module it calls, `finance/tax-settings.ts`, name none of the forbidden things.
  Their three statements touch only `tenant.tax_entity_settings`, with `tx.tenantId`.
- **Comment in `apply.ts`:** true. **DECISIONS line:** true in what it says of the code. Its last sentence ("Found by the review
  of T14K's merge of main") could not be confirmed: no report of that review was found in this repository.
- **Run:** `pnpm test packages/server/test/packs/hardening.test.ts`, once: 16 of 16 passed. The split variant and
  `pnpm verify` were not run, as asked.

## What became of the findings (orchestrator)

1 and 2: taken, with the pattern as proposed. 3: T15KS10 corrects the sentence. The point itself came as a message of the
chain session, from the independent review of T14K's merge; that report is on T14K's branch, not here.
