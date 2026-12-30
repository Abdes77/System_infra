# TS10B.merge6: merge of origin/main (b7b7de539b) into claude/final-build-ts10b-e-a

Parents `fd985678f7` and `b7b7de539b`; merge base `287ac68c80`; 976 files, among them TSI1 (versions of automations), TIP1 (industry packs), TUI08 (plan and billing
screens), TVSP2 and the keeper's repairs 18. No new migration and no product code beyond the merge itself.

## The conflicted files

| File | How it was resolved |
|---|---|
| `vitest.config.ts` | Our target `moved` beside `split`, and main's `NODE_COMPILE_CACHE`; `root` stands above both, as in main. |
| `autobuild/FINDINGS.md` | Both sides. |
| `autobuild/{PLAN_REVIEW.md,SPEC.md,plan.json,state.json}` | Ours, unchanged against `fd985678f7`. Main carries the run files of TUI08 there. |

Nothing of ours under `autobuild/steps`, `reports`, `failed` or `handoff/TS10B` was changed or replaced by main; its extra files stay as in main. `autobuild/kpi.json` and
`docs/acceptance/suites.json` are main's. `pnpm contract:record`: nothing to record; the security line of `docs/BUILD_REPORT.md` was written again, unchanged. In every file both
sides changed, each side's added lines were compared with the result: only the lines rewritten in `vitest.config.ts` differ.

## Conflicts git did not see

None that needed a repair in code. Looked at:

- **Readers and writers.** No added line in the source, tests or tools of `packages`, `apps`, `tools` and `e2e` names a record or index table or calls the record store. The one registered
  automation (`knowledge.extract`) writes facts, not records.
- **`RECORD_TYPE_MOVING`.** `withVersion` throws the error of a run on and counts no failure of the version for it. `automations.results` catches what an automation's `results` throws,
  but `results` only reads, and a read is not refused during a move. The new lists of refusals in the screens (`REFUSALS` in `apps/admin/src/views/page-parts.tsx`, `REFUSED` in
  `apps/client/src/views/billing/change-plan.tsx`) belong to procedures that write no records.
- **Restore.** `automation_units` (4402) is `keep` in the manifest and stands in `export-columns.ts`; `rule.test.ts` passes, so 3815 needs no successor.
- **Migrations.** Main brings 4400 to 4402 and 5980 to 5989: no clash with 3300 to 3302, 3310 and 3811 to 3815. None was edited.
- **Procedures.** Main's carry their own rule rows and isolation inputs; this track added none.
- **Tests on records.** Main's new tests write no record rows; its changed isolation files pass on the moved type.

## For later steps (in the briefs now)

| What | Step |
|---|---|
| Every schedule must stand in `packages/server/src/automations/exceptions.json` (new check `automations-registered`) | TS10BS26 |
| Fifteen rules in `FLEET_RULES`; the new alerts are not closed by hand (`CLOSED_BY_PERSON`) | TS10BS28a |
| This merge's list beside that of the fifth | TS10BS33a |

## Commands

| Command | Exit | Result |
|---|---|---|
| `pnpm install`; `pnpm db:setup`; `pnpm db:migrate`; `--target test`; `--target moved --no-generated` | 0 | 13 files each |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | 0, 0, 0 | `check` again on the final documents |
| `node autobuild/ab.mjs validate` | 0 | no errors |
| `ERP_CONTRACT=1 pnpm vitest run` on `packages/{db,builder,i18n,api-contract,automations}`, eight folders or files of `packages/server/test` (isolation, automations, background, knowledge, export, portal, procedures, `lead-scope`), four of `packages/server-admin/test` (restore, automations, export-delete, `coverage`), `tools/{db,test}`, `shared-list.test.tsx`, `media.test.ts` | **1** | 17,866 passed, 1 failed (below); 862 s |
| the failed file alone, three times | 0, 0, 0 | 9 passed each |
| the restore folder of server-admin with `trials/lock-order.test.ts` | 0 | 282 passed |
| `pnpm test:moved packages/server/test/isolation/ packages/records/test/raw-records.test.ts` | 0 | 4,804 passed |

The failure: `packages/server-admin/test/restore/kept-again.test.ts`, "grows with the number of deletions, not with its square" (`expected 9207897 to be less than 180000`). Test and queries are
main's, unchanged by this track. The cause is not proven (probably the planner's statistics) and it is **not repaired**: TS10B-F5. The wide run was not repeated.

## Full verify of e78e63b52d, before this merge

`pnpm verify`: **exit 1**; 150,256 passed, 2 failed, both main's tests. This run was made by the session, not by this merge.

| Failed test | State after this merge |
|---|---|
| `packages/ads-wire-google/test/media.test.ts` (TS10B-F4) | repaired in main (`2f9211af86`, `07869bd262`); finding closed |
| `packages/server-admin/test/trials/lock-order.test.ts`, "a staff change that waits for a pass of the meter…" (422 for 200) | **open**, not repaired; sighting added to TSI1-merge2-F1; can fail again |

TS10B-F3 (`shared-list.test.tsx`) is repaired in main too (`1aa30cc459`); finding closed.

## Not done

A full `pnpm verify` (the session runs it next), a whole `pnpm test:moved`, `test:legacy`, `test:split`, `test:contract:indexed`, browser suites, KPIs, and an independent review of the merge.
