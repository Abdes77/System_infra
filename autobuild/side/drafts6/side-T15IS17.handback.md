# T15IS17

## On merge 6 (d96691a59, 25 December 2026)

This section counts where it differs from what follows.

Applies after T15IS16b, without a conflict; `hardening.test.ts` and the threat model are unchanged. Lines in `side-T15IS17.lines`, the row the brief asks for in `side-T15IS17.owed`.

- **The faults of the table below are no patches any more:** 04a-1, 04a-2 and 06-1 stand in T15IS09, 16b-1 in T15IS16b, each with its test. Their DECISIONS lines moved there. This step changes no product code.
- **No `- CONTRACT` line:** the join it recorded is in the lines of T15IS10 and T15IS16b now, and this step changes no frozen file.
- **Two new lines** the brief and `t15i-checks.mjs retention` ask for: what waits for S5a of T15D, and what is owed to T12I (neither is in the tree). The check passes with them.

## The whole stack on d96691a59 (T15IS07 to T15IS17)

Port 5438, two workers, one run at a time; no time-out.

| What | Result |
|---|---|
| typecheck, lint, check, `frozen` | 0 (`check` with `.env.test` pointing at 5438; not in a patch) |
| `packages/server/test/invoicing`, `packages/api-contract`, `packages/permissions/test/contract` | 1,710 passed, 1 skipped (KINV1's measured run) |
| isolation `part-15*`, `procedures*`, `jobs`, `not-compared`; matrix `part-15*`; billing matrix; `callers`; `crm-template` | 1,467 passed |
| `packages/i18n`; invoicing of blocks and runtime; `packages/records/test/documents`; `invoicing-upgrade`; the `crm-*` upgrades; `packages/config/test/templates` | 396 passed |
| `packages/server-admin/test/lifecycle/export*`, `export-delete`; `packages/server/test/crm-*` | 112 passed |
| `balance`, `retention` | 0 |
| `frozen --reviewed` | complains only of the reviews that are not written yet: T15Imerge6, T15IS10, T15IS16b |

- **Compared with the old stack:** every file that differs between the two ends was changed by merge 6, and differs by the same lines; `billing-stage/matrix.test.ts`, whose one line both sides changed, holds both.
- **Order proved:** the nine patches applied one after another to d96691a59 give the tree that was tested, `docs/DECISIONS.md` and `autobuild/FABLE_OWED.md` aside.
- **Not run:** the full verify, K1, K2, K4, K6, the browser suites.

---

# T15IS17, side draft: hardening of the track

No step report was written; no gate, K1, browser suite or full verify was run. Point 1 (reviews), point 4 (retention) and the merge of main are left to the step.

Local commits on the detached head: 6bb0b63251 (drafts to T15IS16b), **13deb812bd** (the reviewed T15IS06, 757f402829, joined with them), then the faults, then 2bb365f023 (tests and threat model).

## Faults, heaviest first

| Patch | Weight and consequence | Base it applies on |
| --- | --- | --- |
| `fault-T15IS04a-2.patch` | **medium**: a buyer's country that is no country (`EL`, `UK`, `EU`, `XX`), also with a Greek VAT number, counted as a country outside the EU: goods were posted as an export with 0 % VAT. Now `invalid_country` | 757f402829, 6bb0b63251, 13deb812bd |
| `fault-T15IS16b-1.patch` | **medium**: a posting that must write 1,000 places itself took 10.2 s. Cause: 1,000 changes of about 10 ms, one after another. Now one change with one batch write; the whole call stays under 5 s with the limit on | 13deb812bd only (T15IS16b on top of the reviewed T15IS06) |
| `fault-T15IS04a-1.patch` | **low**: net, tax and total of a credit were added as floating numbers. Past 2^53 on the way (about 65 trillion in two rows beside a discount) the credit was one minor unit off and its invoice was left open by it. Now exact, or `out_of_range` | the same three as 04a-2; order 1, then 2 |
| `fault-T15IS06-1.patch` | **low**: a tenant that maps `seller_address` (or another written column) with a field of one line got an internal error at posting, without a word; nothing was written. Now an issue at the column, and `hidden_field` when that column is hidden from the poster | 13deb812bd, and after fault-T15IS16b-1 |
| `fault-T15IS06-1.on-757f402829.patch` | the same for the built T15IS06, before the later drafts | 757f402829 only |

Each has a test that failed before the repair. On the built state 757f402829 the three (04a-1, 04a-2, 06-1) were applied together: `post.test.ts` and `compute.test.ts` 123 passed, typecheck exit 0.

## For the orchestrator to decide

1. **fault-T15IS16b-1 changes `packages/records/src/store/documents.ts`**, which the brief of T15IS16b lists under "Do not change". No batch write of a person's field exists without it: the option `overDefault` of `writeSystemRows`, only for a column with a registry default, only on lines of a draft. It widens what a system write may do, so the independent review must look at it.
2. **What it does not repair**: where a workspace has rules on the line type, places are still saved line by line, because system writes ask no rule. Such a workspace stays as slow as before for a very long invoice.
3. 04a-2 refuses `EL` instead of reading it as `GR`. A customer imported with `EL` cannot be invoiced until its country is corrected.
4. The CONTRACT line in `side-T15IS17.lines` belongs to the joined `docs/contracts/permissions.md` (64a039a2...). When the steps are built one after another, run `pnpm contract:record` and write each step's own line instead.

## Built

- `packages/server/test/invoicing/hardening.test.ts`, 26 tests: 20 calls at once on one invoice beside a period lock, the archiving of the company and the job (4 rounds); a full pool; an answer lost after the commit; a role taken away while a call waits; the edge of the safe range; hostile text; malformed ids, days, amounts, rates and versions; `sales` as attacker; a column taken away; the statements of a posting of 5 and of 50 lines; guard tables; the bank account.
- `docs/THREAT_MODEL.md`, "Invoices: posting, credits, payments (track T15I)", TI-1 to TI-15, each with its tests. Every test title quoted there was looked up in the test files.

Reused, not written again: `finance` of another tenant (isolation cases 8 to 11), hidden fields and rows (roles, cases 4 to 6), a changed invoice at a restore (`swap.test.ts`, cases V).

## Checks

| What | Result |
| --- | --- |
| `packages/server/test/invoicing` with `packages/permissions/test/contract` | 1,313 passed, 1 skipped (the latency reading, as before). After it only `hardening.test.ts` changed (postings through the helper) |
| `hardening.test.ts` as delivered | 26 of 26 |
| `part-15-invoicing` of isolation and of the roles | 36 of 36 |
| `packages/records/test/documents` | 287 of 288 at the fault 16b-1; the one was my new test, corrected, then `system-batch` with `service-place` 82 of 82. The whole folder was not run again: a later run was cut off by my own time limit |
| typecheck, lint | exit 0; after the last change of `hardening.test.ts` typecheck of `packages/server` and lint again |
| `pnpm check` | exit 1 for `frozen` alone, for want of the CONTRACT line; with the line `check:frozen` exits 0. The whole check was not run again |
| `t15i-checks.mjs balance` | exit 1 at first (my file posted past the helper), corrected, exit 0 |

Planted faults, all taken out again: a credit forgotten in the open amount, text no table holds let through, a second connection inside the change, a query for each line. All four were caught. The first was caught by the edge test, not by the 20 calls; those now end with a payment, but were not tried against it again. A fifth (`isDay` always true) changed nothing: `dueDate` refuses such days itself.

## Looked at, no fault

- A right taken away reaches a server after at most 30 s (`permissions.md` 7.5). My first test took this for a fault: a viewer still posted. It is the written rule, now in TI-1.
- Statements: none for each line, but two for each event, and each changed row has an event. A batch of events in `packages/db` would save them; it is not this track's.
- The settings, the products and the rate of the day are those of a moment before the lock (judged in the review of T15IS06).

## Not done

- Retention (T15D) and erasure (T12I) beside a posting: neither is in this state.
- "Restore": the test here only holds the four tables to `guard`. That a changed **payment** refuses a restore is not run anywhere; `swap.test.ts` does it for `rt_invoice` alone.
- "Process stopped" is played by a store that fails after the commit for the posting; for credit and payment only the repeated command is tested.
- `.env.test` points at port 5438 locally; it is in no patch.
