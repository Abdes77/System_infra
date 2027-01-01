VERDICT: APPROVED

Independent review, 29 December 2026, of merge commit bf88ec572 (main 5067f0a71 into TUI02) and the commits after it up to 43ac76fe3. The reviewer did not see the work. No code was changed.

## Findings

No finding of medium severity or higher. Nothing has to be repaired before the track goes on.

1. **Info**, `packages/server/src/config-edit-rules.ts:286-298`. With both keys off, one issue per object or operation is given and it names `access.rules` first, so staff who switch that key on can then be refused once more, for `access.tags`. The refusal is the same either way. It is recorded in `docs/DECISIONS.md` and tested in `builder-rollback-features.test.ts`. No repair.
2. **Info**, `packages/config/src/access-rules.ts` (`accessTagUnits`). At a rollback or a restore a role's `tagRules` are compared tag by tag, the `tags` of a type rule as a whole. A target version with one more tag on the same type rule is therefore refused where one more entry in `tagRules` passes. This is the stricter side, and it is the track's behaviour from before the merge. No repair.
3. **Info**, `packages/builder/src/condition/values.tsx:22`. `Named` does for children what `named` of `@erp/blocks` does for a component. The selects use main's; the value controls keep the track's. A small overlap, not a second editor. No repair.

## 1. Permission code

- One rule. Against main, `config-edit-rules.ts` gains only: the constant, `accessTagsOff`, its entry in `differs`, its branch in `takesAway`, the key in `ACCESS_FEATURES`, and comments. `procedures/builder.ts` differs from main by one export and one comment.
- `packages/config/src/server/{contract,tenant-store,object-store}.ts`, `procedures/publishing.ts`, `ai/builder-help.ts` and all of `packages/permissions/src` and `packages/server-admin/src` are byte for byte main's.
- Paths followed, with `access.rules` and `access.tags` on and off in all four combinations:
  - **Save**: `builder.draftApply` is the only caller of `applyDraftOps` in product code. Platform staff reach the same handler through `tenantConfig.draftApply` with the workspace's own features.
  - **Publish** and **discard** ask no feature key in either parent, and still do not (what is drafted with the key may be published; design).
  - **Roll back**: members, support sessions and staff without a user are all asked for both keys (TUI02-F3). The track's earlier exemption of staff is gone, as main rules.
  - **Assistant**: a proposal is judged by the same `featureIssue`, writes nothing, and what the person applies goes through `draftApply`. Staff proposals for templates get every key, as in main.
  - **Import and others**: no import writes a configuration. `commitVersion` is called by provisioning and template upgrades only; both files are main's.
- `portal` stands in for `access.rules` on a portal role as in main, and never for `access.tags`.

## 2. Tests that changed

- `publish-hidden-back.test.ts`, `publish-hidden-new.test.ts`: honest. One key is switched on in the setup because the tests change tags through a draft; no operation and no expectation changed.
- `e2e/access-rules.spec.ts`: honest. The button stands in the title row since TUI01, main's own specs find it with the same locator, and the assertions after it are unchanged.
- `server-admin/test/overrides/publish-check.test.ts`, `builder-rollback-features.test.ts`, `builder-last-known.cases.ts`: main's cases, now for both keys, assertions kept, the named key asserted.
- `builder/test/forms/expr-editor.test.tsx`: honest. One control more (the box "Not"); its visible words are asserted, every other control as before.
- Test titles of both parents compared with the result: what is gone was renamed or replaced by main, except the track's "a rollback by staff is not judged by the features", which TUI02-F3 reverses.

## 3. Builder and blocks

- One condition editor. `ExprEditor` draws its lines with `ConditionLines`; main's own `QueryBuilder` there is gone, and the list's filter stays main's.
- Carried over from main: names on every control, amounts in the language's decimal sign, the sentence on two readings, the re-reading when the language changes, `operation-inputs`, spacing and break point of the schema editor. Every caller of `fromLines`, `toLines` and `sentenceOf` in product code passes the language.

## 4. Documents and lists

- `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`: no line of main and no line the track had added is missing. Both catalogs: no key and no changed text of either side is missing.
- `docs/contracts/configuration.md`: main's text; only 2.3, 2.8 and 7.15 differ, by the `access.tags` sentences. The manifest matches and the `merge of` line names both parents.
- `access.tags` stands last in `feature-keys.ts`, `features.ts` and the contract test, starts off, and is left out of the test plans.

## What was run

| Run | Result |
| --- | --- |
| Temporary comparison of the merged rule with both parents' own files on random drafts, versions, histories and operations (210,000 cases in two runs, the four combinations, with and without `portal` and `builder.role_apps`; deleted afterwards) | With `access.tags` on: equal to main, key included. In every combination: refuses where the track refused, at the same operation or objects, and everything main refuses. No case became allowed |
| 10 files: access tags, access rules, rollback, block roles, portal roles, publish-hidden back and new, staff publish check, builder help, access units | 403 tests passed |
| 20 files: webhooks closing, access explain, harden-t12d, preview tags, t12d flow, config server, tag rules | 214 tests passed |
| 7 files or folders: publish delegation, hidden fields, check parts, formulas, staff tenant access | 168 tests passed |
| builder, blocks (fields, list, units), runtime data, config access rules, api contract | 105 files, 3,084 tests passed |
| `e2e/access-rules.spec.ts`, `e2e/builder-roles.spec.ts` | 3 passed |
| `pnpm check`; `tsc` in server, server-admin, config, builder, blocks, runtime; `frozen.mjs --reviewed` | exit 0 each |

Not run: the full `pnpm verify`, the whole browser suite, and the first-load measurement (its numbers are taken from the merge report).
