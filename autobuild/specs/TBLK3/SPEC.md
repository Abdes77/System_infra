# Spec of track TBLK3: the action that runs a module's operation

Part 60, order 935. Design: `docs/design/part-60.md` (2 D3, D5, D7, D12; 4.1, 4.3 "run", 4.4, 4.5; 5; 6). Steps `TBLK3S01` to `TBLK3S13`. No migration, no online step. Branch `claude/final-build-tblk3`. Needs: `TBLK1`; `TUI08` (the field controls `@erp/ui/setting-field`).

Words: an *operation* is a named description over one existing procedure. An *arg* is one value it needs. A *bound* arg gets its value from the page; an *asked* arg is asked in a small form.

## Where the track starts

- `TBLK1` brought `defineOperation`, the catalogue, `ModulesAccess.operation` and `.run` as shapes, `RuntimeApi.call`, the key `blocks.general` (off).
- Seven actions: `ACTION_KINDS` and `Action` in `packages/config/src/contract.ts`, `actionSchema` in `format/schema.ts`, `actionRefs` in `format/refs.ts`, `runAction` and `ActionEnv` in `packages/runtime/src/actions.ts`, `ACTION_DOS` in `packages/builder/src/forms/ActionEditor.tsx`. `runWorkflow` was added without raising the format and is the example, with its record line in `docs/DECISIONS.md`.
- `packages/runtime/src/render/OpenPageProvider.tsx` guards `runWorkflow` against a double press and makes its `commandId`.
- `events` of a block is a fixed list (`packages/blocks/src/contract.ts`); the builder reads it in `puck/config.tsx` and `page-editor/BlockPanel.tsx`.
- `featureIssue` in `packages/server/src/config-edit-rules.ts` refuses in a draft what a tenant's features do not allow.

## Requirements

- **Q60.40 The action.** `runOperation` with the members of design 4.4 in the type, the schema, `actionRefs` (the reference inside `then`) and the resolver; format stays 2; a document of today parses to the same bytes; an operation nobody knows is valid and does nothing but say "not available".
- **Q60.41 The run.** `ModulesAccess.run` does the nine things of design 4.3 in that order. One `commandId` per press, the same one for *Try again* after a lost answer. Never kept for later without a connection. Nothing runs in a preview or in `AnswerScreen`.
- **Q60.42 The small form.** `OperationForm` (`packages/runtime/src/render/OperationForm.tsx`) draws args with `SettingField`, puts a refusal at its field (`issues[].path`), keeps what was typed, and opens as a dialog, on a phone as a whole screen.
- **Q60.43 Asking first.** `confirm` with title, text, tone, `typed` and `preview` (a view of kind `one` drawn as rows of label and value). `quiet: true` marks an operation nobody could regret. On a page that is not a standard page of ours (`RuntimeShared.ours` is absent, which is every page until `TBLK4`), every operation that is not `quiet` is asked first: with its `confirm`, else with its label and the row's title. The words of the question come from the operation, never from the page. A test builds a page whose button is labelled "Open" and runs `members.remove` with the args fixed by `value`: the question names the member and the removal, and nothing is called before the answer (design section 5).
- **Q60.44 What comes back.** `none`, `secret` (shown once, *Copy*, gone when closed, never in a log or a query cache), `redirect` (`https` only, and only the host the operation names), `file` (a download as `records` exports do), `row` (given to `then`).
- **Q60.45 Buttons.** `BlockAction`, `ActionBar`, `BlockDefinition.eventsOf?`, `BlockProps.can?` as design 4.5. A button without a bound action, or whose operation this person may not run, is not drawn.
- **Q60.46 Builder.** The action editor offers operations by module and name with the state "not in this plan", binds each arg to a value, a variable, a member of the event or "ask", and shows what is still missing. The event list shows `eventsOf`.
- **Q60.47 The key.** While `blocks.general` is off a draft with `runOperation` is refused by `featureIssue` with the issue of a block whose key is off; a page that has it already draws no button.
- **Q60.48 First operations.** `members.invite`, `members.setRoles`, `members.remove`, `members.revokeInvitation` over the procedures `members.*`.
- **Q60.49 No new right.** A test runs every operation of the catalogue as each role of the matrix and finds the same answer as the procedure called by hand.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KB5 once only | 1 effect in 500 random runs per operation: double press, lost answer, two tabs, *Try again* | `pnpm test packages/runtime/test/modules/run.test.ts` |
| KB3 | 0 leaks, 100 % | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| Old documents | every fixture of `packages/config/test` parses to the same bytes | `pnpm test packages/config` |

## What changes for people using the app

With `blocks.general` on, a button of a page can run an operation. Off, which is how it ships, nothing changes.

## Frozen clauses changed

`docs/contracts/configuration.md` 2.7 (first sentence and table) and 4.3 with the wording of design section 6; `packages/config/test/contract/format.test.ts` and `resolve.test.ts` follow; `packages/blocks/test/contract/define.test.ts` and `boundary.test.tsx` get cases for `eventsOf` and `can`. Record line in `docs/DECISIONS.md`, `pnpm contract:record`, independent review.

## Out of scope

Row, ticked-row and head buttons inside `list` (`TBLK5`); the field `pick`: roles are given as ids by whoever binds the arg until `TBLK5` turns them into picks (no page uses these operations before); workflows calling operations.

## Decisions taken by default

- `then` is one action, not a list.
- A press while the same button runs is ignored without a message.
- The button of a danger operation is never the first one that `Enter` reaches.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBLK3S01 | The action in the configuration | build | types, schema, refs, resolver, contract text, frozen cases, record line. `pnpm test packages/config`, `node tools/checks/frozen.mjs` | opus, high | opus, high | Q60.40 |
| TBLK3S02 | The run | build | `run` in `packages/runtime/src/data/modules-run.ts`, `ActionEnv.runOperation`, the guard shared with `runWorkflow`. `pnpm test packages/runtime/test/modules/run.test.ts` | opus, high | opus, high | Q60.41 |
| TBLK3S03 | The small form | build | `OperationForm`, texts of `modules` in the catalog. `pnpm test packages/runtime/test/modules/form.test.tsx`, `pnpm i18n:test-language` | opus, high | opus, high | Q60.42 |
| TBLK3S04 | Asking first | build | `confirm`, `typed`, `preview`. The same test folder | sonnet, medium | opus, high | Q60.43 |
| TBLK3S05 | What comes back | build | the five results. The same test folder | opus, high | opus, high | Q60.44 |
| TBLK3S06 | Buttons a block offers | build | `packages/blocks/src/actions/`, `eventsOf`, `can`, frozen cases. `pnpm test packages/blocks` | opus, high | opus, high | Q60.45 |
| TBLK3S07 | In the builder | build | `ActionEditor`, event lists. `pnpm test packages/builder`, `pnpm test:e2e e2e/builder-page.spec.ts` | opus, high | opus, high | Q60.46 |
| TBLK3S08 | The key | build | `featureIssue`, history cases. `pnpm test packages/server/test/procedures` | opus, high | opus, high | Q60.47 |
| TBLK3S09 | First operations, no new right | build | `members.*`, the test over the matrix, attack cases of design 5 that name `runOperation`. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q60.48, Q60.49 |
| TBLK3S10 | Break it | harden | an agent that did not see the work: lost answers, two tabs, a right taken away, a session that ended, hostile texts in answers. The test folders above | opus, high | opus, high | all |
| TBLK3S11 | Integration | integrate | gallery page `operations.json`, `e2e/blocks-operations.spec.ts` (ask, confirm, refuse, secret, phone), a11y entry. `pnpm verify`, `pnpm test:e2e e2e/blocks-operations.spec.ts`, `pnpm test:a11y` | opus, medium | opus, high | all |
| TBLK3S12 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict` | sonnet, medium | none | all |
| TBLK3S13 | Documents | docs | `docs/HOWTO.md` "Let a button run a module's operation", `docs/BLOCKS.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md` | sonnet, medium | sonnet, medium | all |

Order: S01, S02, S03; S04, S05 after S03; S06 beside them; S07, S08, S09; S10 to S13.
