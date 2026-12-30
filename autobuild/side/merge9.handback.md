# T15I merge 9: main 13d894911 into the track

Merge commit 216b6e601 in the worktree `m9` (detached, not pushed). Parents 5fb60eb01 (temporary: branch plus T15IS16) and 13d894911; merge base 5067f0a71.
**`origin/main` moved while this ran**: it is 18e051dd6 now (pull request 234, TIMPVG joined with TIMPVM; 167 files, intake sources, Google and Microsoft). I merged 13d894911 as ordered; 18e051dd6 is NOT in it.
**The first parent is temporary.** When T15IS16 is really committed, the merge has to be made on that commit (git's rerere has recorded the 17 resolutions; `resolve9.py`, `count9.py` stand beside this file; `contract:record` and the DECISIONS lines come again only if the hashes differ).

## Conflicts (17 files) and how they were joined
- **FINDINGS, KPI_LOG, DECISIONS:** main's block, then ours; the T15I section stays last in DECISIONS. FABLE_OWED joined by git itself.
- **OPEN_QUESTIONS:** main counts 97 with C46-1, we counted 97 with C15I-1: now 98, both named.
- **kpi.json, suites.json:** main's, byte for byte.
- **contract.test.ts:** main's title with `invoicing.core` after `finance.periods`; the key list has both.
- **tenant-tables.test.ts:** 66 restore, 69 keep (74 in all), 2 counter, 9 transient, 8 guard. The counts of `TENANT_TABLES` itself, read by a script, are the same.
- **client-role.extras.json, en.json, ar-XB.json, assistant en.json:** both sets of lines; no JSON key twice.
- **card.ts (`IDS_SHOWN`), testing.ts, billing/support.ts:** both lines.
- **crm-seed.test.ts:** both import blocks; main's fresh-modules block came by git.
- **contract-frozen.json:** by `contract:record`; two merge lines in DECISIONS (permissions.md, tenancy.md). pnpm-lock.yaml by install (three lines beside main's).
- Proof: for 47 of the 50 files both sides changed (not kpi.json, suites.json, the lock) ours + main's - base was counted per line; the only differences are the counts, titles, commas and hashes above. Counted before the DECISIONS lines below were added.

## Silent repairs (no conflict from git)
1. **DECISIONS, the CONTRACT line a96925a0 of our merge 7** was a merge line with parent 5d1f92e1; main's line 9e639797 names that parent now, and a hash may be a merge parent once. It is a change record now, as merge 7 did with two others; its review is `T15Imerge6.review.md`, which judged merges 6 and 7. The hash is unchanged.
2. A line `T15I merge 9:` in DECISIONS.

No product code had to be changed outside the conflicts, as far as reading shows. Nothing was compiled.

## Looked for, nothing needed
- **Kept tables, `changed`:** `RETAINED_ON_DELETION` is still empty, so nothing of ours lacks the column.
- **Jobs:** `invoicing.recalc` stays `records` (`settles` is a closed list for money owed). No sweep over tenants or databases in our code; check `region-sweeps` ok.
- **Regions (TS7B):** our code opens data by `getTenantDb` only and has no open route or cron job.
- **Undo blocks (TVSP2):** none is required. `vitest.config.ts` puts a file that does not undo its state into `node-isolated` by itself; 9 of our server test files run there (calculate, credit, gap-free, integration, post, recalc, settings, tax-context, tax-engine), and `crm-invoice-reach`. A block would only save seconds.
- **Count baseline, shard durations:** used by hand only / a missing file counts as the median. Left as main's.
- **Assistant:** `Record<IdKind>` has our and main's kinds; `screens.*` rows are main's. Feature lists: 110 keys, same order in both files; both test filters leave out `invoicing.core` and `intake.*`.
- **Export columns, restore classes, tenant rows:** both sides present. **Migrations:** ours 1520 and 1521; 1522 is still free on every fetched branch.
- **System importers:** twelve entries; main added none.

## Ran here
`frozen` and `frozen --reviewed` exit 0 (54 files); 38 more scripts of `tools/checks` one by one, plus `pending` and `findings`: all ok; biome on the 38 code and JSON files both sides changed: ok. NOT run: typecheck, any test, `selftest`, script-sandbox, url-can-parse, deploy-config, deploy-build, ci-workflow, all database commands.

## Must be run, and what is likeliest to turn red
1. `pnpm install`, `pnpm typecheck`, `pnpm lint`, `pnpm check`. Migrations are pending for the local databases: main's platform 0646_limits_text, 3110 to 3114, 4534 and tenant 4640.
2. `packages/server/test/assistant` and `assistant-files`: most joined by git without a conflict (card, rules, run, grounds, attacks); `run` and `attacks` now run with fresh modules while they load our helpers.
3. `packages/server/test/isolation`: `world.ts` has main's shared screens and our invoices; new `regions.test.ts`, `reports-copy.test.ts`. K1's time was already 289 s on main.
4. `packages/server-admin/test` restore, lifecycle, crm-upgrade, invoicing-upgrade; `packages/db/test` tenant-tables, tenant-rows, contract.
5. `api-contract`, `i18n`, `tools/seed`, `tools/test/vitest-projects.test.ts`, billing-stage, jobs/accounts, `packages/intake`, `packages/server/test/{intake,share,invoicing,finance}`, `packages/permissions`.
6. `t15i-checks.mjs retention` exits 1 until T15IS17b: expected.

## For the independent reviewer
1. Repair 1: is the change record right, and is `T15Imerge6.review.md` its review?
2. The two joined contract files: permissions.md 6.1 and 6.2 (twelve files), tenancy.md 1.4.
3. OPEN_QUESTIONS: 98, and C46-1 and C15I-1 each named once in the list.
4. **The brief of T15IS17b is overtaken** and must be corrected before it is issued. By reading: main solved F1 (a), (b) and (d) for every entry of the list (`kept-tables.ts`; files `-rows-<pass>`; three passes, then `failed` `kept_rows_changed`, not `documents_incomplete`); `endWritesOnceKept` is `endWritesUnless`. Left are the entry, migration 1522 and (c) the years: `delete.ts:1254` still counts them from the end of the month.
5. For that entry, `changed: 'voided_at'` looks sufficient without a new column: a row without a void adds null, which the sum leaves out, a new row changes the count, a void changes the sum, and nothing deletes or voids twice. To be proven by T15IS17b's tests.
6. Until T15IS17b a deletion still loses payments: no account with payments is deleted by hand.
