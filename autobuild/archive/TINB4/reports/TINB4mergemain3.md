STATUS: DONE


# TINB4: second merge of main (3e7bada168) and the first tests of both merges

HEAD b0d4e44337 (the merge of 44bf6a0d12, until now only read) with `git merge --no-commit origin/main` (3e7bada168) on top. Nothing is committed.

## Conflicts

| File | Decided, and why |
|---|---|
| `autobuild/FINDINGS.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md` | Both sides, ours first, nothing dropped |
| `docs/OPEN_QUESTIONS.md` | Main's new text (the owner's answers of 26 December) with our C36-1: ninety-seven, and C36-1 named as not answered yet |
| `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts` | Main's keys first (`intake.documents`), `inbox.ai.leads` last |
| `packages/db/test/tenant-tables.test.ts` | Counted in the joined `tenant-tables.ts`: 73 keep, 67 restore, 9 transient, 7 guard, 2 counter |
| `packages/server/src/inbox/sweep.ts` | Both sets of imports. Main's record reaction of the inbox stays; it covers the lead type too |
| `packages/server/src/procedures/csv-import.ts` | Both: our defaults of every field with the record's id, main's system fields and document checks. The defaults are filled for the type without its system fields, because the store drops those after its defaults |
| `packages/server/test/jobs/accounts.test.ts` | Both sides had made the same repair (the lists come from the registered jobs); kept once, in main's wording. Main's two `intake.*` jobs and our `inbox.leads.assess` are all in the list |

Both sides changed these without a conflict. The two diffs were read side by side (of `schema/tenant.ts` and `tenant-rows.ts` only the first part of each) and add different things: `quota.ts`, `schemas/config.ts`, `db/src/contract.ts`, `schema/tenant.ts`, `client-role.extras.json`, `tenant-rows.ts`, `records/src/index.ts`, `store/history.ts`, `export-columns.ts`, `export-secrets.test.ts`, `isolation-inputs/types.ts`. `matrix.test.ts` of the billing stages and `world.ts` were not compared line by line; their tests ran.

Migrations 3630 to 3638 and 3734: none of these numbers is in main. Lock file: main's; `pnpm install --frozen-lockfile` passed. `pnpm contract:record`: nothing to record, so no record line was needed.

## Repairs, with the cause

1. `packages/config/src/feature-keys.ts` is new in main and lists every key: `inbox.ai.leads` added at its end.
2. Main asks a row of the assistant for every procedure: nine rows in `packages/server/src/assistant/rules/inbox.ts`, titles and labels in both catalogs, the test language made anew, and a new kind of name, `suggestion`, in `assistant/names.ts` and `rules/types.ts`. Three lines in `docs/DECISIONS.md`.
3. Typecheck of `@erp/server-admin`: our restore test imports `packages/server/test/inbox/support.ts`, which is type-checked only from there. Two values got their types. Broken by the first merge, which nobody had run.
4. `packages/server/test/isolation-inputs/inbox.ts`: left `peopleKey` in the input as `undefined`, which no JSON input can hold; now it is left out.

Test expectations that changed, all because one side's list did not know the other's entries:
- `assistant/beyond.test.ts` and `limits/beyond.test.ts`: `inbox.leads.assessNow` also spends `ai.tokens_month`.
- `assistant/grounds.test.ts`: two lists that are rightly empty, each with its reason; the world has two leads now, so the cursor of the empty page holds the other one.
- `assistant/rules.test.ts`: the new rows added to the lists it pins.
- `assistant/card.test.ts`: new case, a merge names both leads and says when nobody proved that they are one person.

No test was removed, skipped or loosened, and no limit was raised.

## Tests

Databases: `erp_test` dropped and built anew, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test` (271 files applied). `erp` was migrated, not dropped.

| Command | Result |
|---|---|
| `pnpm test` on `inbox/leads/{merge,write}`, `jobs/accounts`, `server-admin/test/restore/inbox-leads`, `records/test/history/command-id`, `tools/seed/crm-{profiles,exports}`, `packages/server/test/assistant`, `packages/i18n/test/i18n`, `packages/{api-contract,config,db}/test` | 8,723 passed, 7 failed, all in `assistant` (repairs 2 and the lists above) |
| `pnpm test packages/server/test/assistant` | 1,463 passed, 1 failed (repair 4) |
| `pnpm test` on `assistant/card`, `packages/server/test/{inbox,schedule,procedures,jobs,background,billing-stage,limits,notifications,export,csv,import-schedules,knowledge,ai,binding,intake}`, `packages/{server-admin,records,jobs,permissions}` | 39,589 passed, 15 skipped by their own conditions, 1 failed (`limits/beyond`) in 3,144 s |
| `pnpm test packages/server/test/limits/beyond.test.ts` | 80 passed |
| `pnpm kpi:k1 --gate` | 0 leaks: 4,592 cases, 0 failed; tables 158 of 158, procedures 358 of 358, jobs 79 of 79 |
| `pnpm kpi:k2 --gate` | 100 %: 24,546 of 24,546 |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each, after the last change of code |

Full `pnpm verify`, first run: exit 1 in 7,323 s; 144,354 passed, 86 skipped, 1 failed: `packages/server/test/sites/door/review-order41.test.ts`, "a wrong proof is checked ...", which compares two measured times. Main's file and code, unchanged here; alone it passed 3 of 3 (F-TINB4-mergemain-8). So the full verify was run again.

Every file that failed was run again after its repair, `card.test.ts` in the third row.

## For the reviewer: isolation, permissions, hidden fields

- `packages/server/src/assistant/names.ts`, `suggestion`: it reads through `inbox.leads.suggestions.list` as the caller, and each name through the caller's record store. A lead the caller may not read, or a dismissed suggestion, gives no name and so no card.
- `packages/server/src/assistant/rules/inbox.ts`: is every class strict enough? The doubtful one is mine: a merge with `strangersConfirmed: true` can be confirmed on the assistant's card. The person sees both names and the line "Merge although nobody proved that they are one person", not the two conversations. I first hid that card; main's tests ask a card for every row with its full input. The other way is class `never` for `accept` and `merge`. The card also shows `peopleKey`, a hash that says nothing to a person.
- `inbox.leads.assessment.get` is `overflow`, because its answer does not name the lead's record type; `leads.suggestions.list` names both leads of each pair.
- `dryCheck` in `csv-import.ts`: the order of `refuseSystemRows`, the rights, the locked fields and the defaults, against `create` in `packages/records/src/store/write.ts`.
- The record reaction in `sweep.ts` answers yes for leads, so the assistant asks before it saves one.

## Findings

`autobuild/FINDINGS.md`: added F-TINB4-mergemain-7 and -8 and F-TINB4-S08i-6 to -9; F-TINB4-mergemain-6 with its wider scope; F-TINB4-S08e-5 to -8, S08f-3 to -5, S08i-4 and S08i-5 marked repaired by TINB4S08i.

SHARED WITH TEVL2: none in this merge: `extractLeadFacts`, `assessLead`, the lead settings, `decideTurn` and `ReplyContext` are as in HEAD.

Deviations: none from the order.

Skipped: the inbox browser tests and `pnpm test:a11y` of the earlier report's list, point 8, which this order did not name.

The second full run, on the merge before the repairs of its review (84778f4dd1): 144,355 passed, 86 skipped, 0 failed; `review-order41` green. The repairs' own tests are in `TINB4mergemain3.repair.md`; the next full run is TINB4S08g's.

Verify: exit 0 in 7008 s
