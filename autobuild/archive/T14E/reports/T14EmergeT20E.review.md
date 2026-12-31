# Review: T14E merges of main f5a3aaa66 (T11E, T20E) and main 691aa9aea (T13F, T14S)

Independent review (docs/REQUIREMENTS.md section 12) on `claude/final-build-c-t14e`, head 07219608e,
of two merges into track T14E (legal entities, currencies, exchange rates) and their readings:

- dfd11eb07: 827e731d0 + main f5a3aaa66 (T11E rollouts, T20E portal domains, T06C import-test
  repair, coordination files); readings e5e640201.
- 79ed24b99: e5e640201 + main 691aa9aea (T13F AI step in workflows, T14S, the plan of part 41);
  readings 07219608e.

I did not see the merging work. **I ran no tests**, no database command and no kpi command (a full
`pnpm verify` was running on the machine); everything below is read from git and the files, with
counts made by my own scripts. The KPI readings are checked for plausibility only.

I recomputed both raw merges (`git merge-tree --write-tree <p1> <p2>`) and compared the trees:

- dfd11eb07: 14 files conflicted, and exactly those 14 differ from the raw merge.
- 79ed24b99: 9 files conflicted, and exactly those 9 differ.

Every other file, `docs/contracts/tenancy.md`, `packages/server/src/procedures/index.ts`,
`packages/db/test/client-role.extras.json`, the isolation world and inputs and
`tools/accept/suites.json` among them, is git's own merge, untouched. e5e640201 and 07219608e change
only the K1 and K2 `detail` lines of `autobuild/kpi.json`. No file was changed under cover of a merge.

**Verdict: APPROVE.** Both sides are kept, the counts are the true totals, tenant isolation and
permissions hold, and the frozen-contract record is right. Nothing needs a change before the merge;
findings 9 and 10 are small text and record notes.

## Findings

1. **Nothing lost.** For every hand-merged `.md` and `.ts` file, each line of each parent is still
   there, in its order, except: `docs/DECISIONS.md:5601` (finding 6); the title of the feature-key
   case (`packages/api-contract/test/contract.test.ts:201`), a comment and the closing `ai.route_eu`
   line in the two test plans, and the reads list, all rewritten to name both sides; and
   `const expected = …`, which T14E had already replaced (finding 3). Both main parents and T14E's side
   had the T14S text in the second merge; it appears once, as it should. No conflict marker is left.
   Against main 691aa9aea no test file has fewer cases or assertions, and no file is deleted;
   against each T14E parent the only differences in tests are main's own.

2. **Counts, recounted.**
   - Restore tables 53 (`packages/db/test/tenant-tables.test.ts:104-105`): `restore: 'restore'` in
     `packages/db/src/tenant-tables.ts` is 50 at 25c73fd50, f5a3aaa66 and 691aa9aea, 53 at 827e731d0
     and at head; `keep` is 38 at all of them. Main brought platform tables only.
   - Feature keys 62 (`packages/config/src/features.ts`): 58 at the base, + `portal.domains`,
     `workflows.ai`, `money.entities`, `money.currencies`. No key twice. The list in
     `packages/api-contract/test/contract.test.ts` has the same 62 in the same order.
   - Billing-stage reads 95, all different (`packages/server/test/billing-stage/matrix.test.ts`):
     main's `portalDomains.list` and T14E's five money readers are in it.

3. **`packages/api-contract/test/contract.test.ts:99`: `AWAITING_SECTION_10` is empty**, so
   line 127 compares the contract with ARCHITECTURE section 10 alone, as main's line did; T14E's extra
   case against design part 14 only adds to it. Section 10 keeps all rows: four of `money` (12
   procedures), `portalDomains` (4), `limits`, the import row and `portalSettings`/`portalUsers`.

4. **Server entries and test plans.** `packages/server/src/index.ts:59-68` exports main's
   `STAFF_FEATURE` and T14E's money block. `packages/server/src/testing.ts:131-134` and
   `packages/server/test/billing/support.ts:82-85` leave out `portal.domains`, `ai.route_eu`,
   `money.entities` and `money.currencies`; `workflows.ai` falls under the `workflows.` rule. This is
   what each track did alone, and is right: a key that starts off belongs to no plan. It hides no
   test: `allFeaturesOn` of the billing-stage matrix (`matrix.test.ts:89`) switches on every key but
   `admin.core` from `FEATURE_KEYS`, and that suite fails for a procedure it did not cover; the K2
   cases of part 14 name their keys themselves (`packages/permissions/test/matrix/part-14.test.ts:34`).

5. **Tenant isolation and permissions.**
   - `packages/db/migrations/tenant/1410_money_legal_entities.sql:24,38-39`,
     `1411_money_currencies.sql:8,11`, `1412_money_exchange_rates.sql:15,23`: each key starts with
     `tenant_id`, each table is protected, and `DELETE` on `legal_entities` is revoked. Unchanged.
   - Migration numbers: platform `1115`, `2002` to `2004` (main), tenant `1410` to `1412`, online
     `1415` (T14E); no number is used twice within a folder.
   - `packages/db/test/client-role.extras.json` is main's plus T14E's three lines (141-143); no
     `DELETE` for `legal_entities`. T06C's `usage_now` and the import tables are there (3, 53-54);
     T20E's functions are covered by §3 of `tenancy.md`.
   - `packages/server/test/isolation/world.ts` is main's plus the default entity and a manual rate
     per tenant, on different days; `isolation-inputs/types.ts` has `entityId`, `entityVersion`,
     `manualRateDay`; `isolation-inputs/money.ts` has all 12 money procedures, `portal-domains.ts` and
     the `portal_domain_*` rows of `platform-api.ts` (285-314) are main's.
   - `packages/api-contract/src/contract/money.ts:29-82`: scope `tenant` on every procedure,
     features and `customize` as before; `money.context` alone is `core`. The router has both `money`
     and `portalDomains` (`packages/server/src/procedures/index.ts:75,78`).
   - The four keys start off: no plan, seed or migration names the money keys.

6. **Frozen contract `docs/contracts/tenancy.md`: all clauses kept, record right.** Hashes
   recomputed from git: 827e731d0 3c7d1a6a…, f5a3aaa66 and 691aa9aea 504beb48…, dfd11eb07 and head
   e71cd33e…, the last equal to `tools/contract-frozen.json`. Against main the only difference is
   T14E's §1.4 exception for `tenant.legal_entities`; against T14E only main's T20E text (§3
   `provision_tenant`, the six `portal_domain_*` rows, the `HOSTNAME_TAKEN` paragraph, §6.7).
   - `docs/DECISIONS.md:5604`, `merge of: 3c7d1a6a…, 504beb48…`, names the two true parent hashes
     of dfd11eb07.
   - `docs/DECISIONS.md:5601` was `merge of: 23bf21ae…, 6fb99a5e…`. Main's T20E line (5401) also
     names 6fb99a5e… as a parent, and `recordLineErrors` of `tools/checks/frozen.mjs` lets a hash be a
     merge parent once. The change record keeps the sha256, names the clause (§1.4 on top of T06C's
     file), says what the line was and names this report: the repair used by T20A, T11A, T10B, T19A and
     T14E's own line 5562. Its content is true: 6fb99a5e… → 3c7d1a6a… is the one §1.4 line that
     `autobuild/reports/T14ES01.review.md` reviewed. I approve 3c7d1a6a… and the merged file e71cd33e….
   - `tools/checks/frozen.mjs` is byte for byte main's (last change cc1a69bbd, P00S02); nothing in
     `tools/checks` and not the baseline changed. The second merge brought no frozen file.

7. **Caps.** `docs/acceptance/suites.json` and `tools/accept/suites.json` equal main 691aa9aea's
   exactly. Against T14E's side the caps only fell (`test:pwa` 240 to 60, `portal:signin` and
   `portal:containment` 60 to 40) and `minPassed` of `test:e2e` rose from 184 to 190, all main's.

8. **`autobuild/kpi.json`: main's entries, except the `detail` of K1 and K2, and those are
   plausible.** K1: tables 96 = 93 + 3; procedures 224 = 212 + 12 money procedures; jobs 49 = 49;
   cases 2504 = 2439 + 65, and 65 is also what T14E added before (2361 against main's 2296). K2: 13003 =
   12974 + 29 (matrix folder 5223 against 5194). The reading is the same after both merges, as
   expected: the second brought no tenant table, procedure, job, isolation or permission case.

9. **Note, `docs/HUMAN_TODO.md:1051-1052`: heading and one outdated fact.** T14E's two lines
   (like T13F's, 1050) stand under "Country pack: United States (track T14U)". They stood there on
   T14E's side already, and main placed T13F's line there too; standing before "Advertising (part 41)"
   they were not swept into the new section. A heading of their own would be clearer. The text says five
   suites, `kpi:ai` among them, have no entry in `docs/acceptance/suites.json` and that `main` does not
   record them either; main now records `kpi:ai` as passed, so four are left (`signin:takeover`,
   `signin:routes`, `signin:existing-sessions`, `signin:library-facts`). Correct it at closing; not
   blocking. `docs/BUILD_REPORT.md:4300,4325` say the same as history of the blocked step.

10. **Note, `autobuild/kpi.json`: K3 to K7 are main's readings, not of the merged tree.** K6 says
    317.25 kB, while T14E's own reading is 318.65 kB (kept in `docs/KPI_LOG.md`,
    `docs/BUILD_REPORT.md` and `docs/HUMAN_TODO.md`). `docs/DECISIONS.md` says plainly that only K1 and
    K2 were measured again, and the earlier merge (d6caf44fd) did the same. No action.

11. **Documents.** `docs/ARCHITECTURE.md:7179,7309,7321`, `docs/BUILD_REPORT.md:4212,4296`,
    `docs/RUNBOOK.md:2130-2235` and `docs/THREAT_MODEL.md` hold every section of both parents once, main's
    first. `autobuild/FABLE_OWED.md` and `docs/KPI_LOG.md` keep every row of both sides. The two merge
    lines in `docs/DECISIONS.md` (5603, 5605) state counts and file choices that match what I found.

## Checks run

- `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 52 frozen files match the manifest and are reviewed`, exit 0.
- `node tools/checks/quota-sites.mjs`: `quota-sites ok: 4 quota sites carry their meta.quota (0 listed procedures
  not in the contract yet)`, exit 0.
- No vitest, database or kpi command was run.
