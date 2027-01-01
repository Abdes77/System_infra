# TBLK3S08 · The key: which draft may gain the action

## Outcome

While `blocks.general` is off for a workspace, the server refuses a draft that gains a `runOperation` action. A draft is the only place where the server holds this key for the action, so the step also shows, for every way a configuration is written, whether it passes the rule.

**What is not claimed.** The server does not refuse to *run* an operation because `blocks.general` is off, and nobody writes that it does: the procedure checks its own feature and grant and nothing else (design part 60, 2 D3 and D12). With the key off the browser draws no button and starts nothing (TBLK3S02b, S06); that is comfort, not a wall.

## Read

- autobuild/SPEC.md Q60.47; docs/design/part-60.md 2 D3, D12 and 4.4 (last sentence)
- packages/server/src/config-edit-rules.ts: lines 1 to 60, 116 to 231 (the keys, `addsFormula`, `liveObjects`), 303 to 392 (the words that explain each rule: eight, ours is the ninth), 393 to 559 (`featureRefusal`; `formulaOff` at 513, `offOf` at 534), 562 to 569 (`featureIssue`), 613 to 705 (`ACCESS_FEATURES`, `historyIds`, `featureIssueWithHistory`, `rollbackFeatureIssues`)
- packages/server/test/procedures/builder-formulas.test.ts (the pattern of the tests), builder-rollback-features.test.ts (head)
- the ways, each at the place named in the table below; packages/runtime/test/modules/can.test.tsx

## Owns

- packages/server/src/operation-actions.ts (new); one rule in packages/server/src/config-edit-rules.ts with its words; packages/server/test/procedures/{operation-actions.test.ts,builder-operations.test.ts} (new); cases for the staff ways beside packages/server-admin/test/overrides/publish-check.test.ts; one line in docs/HOWTO.md, "Name a module's view or operation"; docs/DECISIONS.md; for TBLK3-F1 only: packages/config/src/format/schema.ts and a new test file in packages/config/test/format/

## Do not change

- packages/config/** beyond TBLK3-F1, packages/blocks/**, packages/runtime/src/**, packages/builder/**; packages/server/src/procedures/**; any other rule of config-edit-rules.ts. **packages/server/src/general-blocks.ts belongs to TBLK4**, whose step S07b writes the same key's rule for the blocks: if it is in the tree, its call and ours stand beside each other; nothing of ours goes into that file, and nothing waits for it.

## Interfaces

**The finder**, pure, in a file of its own, reads any value and never throws:

```ts
export interface OperationAction { nodeId: string; event: string; operation: string }
/** The `runOperation` actions the page `to` holds and `from` (the same object before the call; undefined: none) does not. */
export function newOperationActions(kind: string, from: unknown, to: unknown): readonly OperationAction[]
```

`[]` for every kind but `page`. Blocks in `children` and in every slot count, at any depth. *Held* is an action on the same node id and the same event with the same operation; so its args, `ask` and `then` may change, the node may move inside the page and its settings may change, while a copy (a new node id), another event or another operation is new. TBLK4 counts a block as held by node id and type; this is the same rule for an action.

**The line in docs/HOWTO.md**, at the end of "Name a module's view or operation" (TBLK3S13 keeps it): with `blocks.general` off a page keeps what it holds and gains nothing; an action counts as held by its node, event and operation, a general block by its node and type (TBLK4).

**The one call**, in `featureRefusal`, built as the rule of `records.formulas` is and explained in the same comment: `OPERATIONS_FEATURE = 'blocks.general'`; without it an `add`, an `update` or a `restore` may not leave a page with an action that `newOperationActions` names, compared with the object live in the draft over the layers below **before the call**, patch entries applied, never with an earlier operation of the same call. `remove` passes; so does every page that only keeps, changes or loses what it holds. The refusal is the one every key has: `VALIDATION`, `feature_off` at `ops.<index>`, the key as message.
*The spec says "as it refuses a block whose key is off"; the code has no such rule on main.*

**Every way a draft or a published configuration is written.** The table is from the code of 31 December 2026, looked through again after the merge of main a41261b5da; go through it again (`grep` for `applyDraftOps`, `commitVersion`, `publish(`, `rollback(`, `saveTemplateDraft`, and for writes to `tenant.config_*` and `platform.template_versions`) and add what is missing. The report has it, completed, under `Ways:`, one row each: the way, its place, passes the rule yes or no, the test that shows it.

| Way | Place | What the plan expects |
| --- | --- | --- |
| `builder.draftApply`: `add`, `update`, `restore`, `remove`, a patch entry | packages/server/src/procedures/builder.ts (`featureIssueWithHistory`; before it `opsWithNewSteps`, which touches workflows only) | judged |
| the same by staff for a customer (`tenantConfig.draftApply`) | packages/server-admin/src/procedures/tenant-config.ts | judged: it calls the same handler with the customer's features |
| a proposal of the builder's assistant | packages/server/src/ai/builder-help.ts (`featureIssue`); applied through `builder.draftApply` | judged twice |
| `builder.draftDiscard` | builder.ts | adds nothing |
| `builder.publish`, by a member and by staff | packages/server/src/procedures/publishing.ts | not judged: publishes a draft that was judged when it was written, perhaps while the key was on |
| `builder.rollback`, by a member and by staff | publishing.ts, `rollbackFeatureIssues` | see below |
| the first configuration of a new workspace | packages/server/src/provision.ts (`commitVersion`) | not judged: a template of ours |
| a template's upgrade, its roll-out in waves and its taking back | packages/server-admin/src/config/upgrade.ts, fleet/rollouts/waves.ts | not judged: a template of ours over the customer's own document |
| a template's draft and version, change sets, the templates' assistant | packages/server-admin/src/config/{template-store,change-sets}.ts, procedures/templates-ai.ts | not judged: staff only, and a template has no features of its own |
| restoring a workspace; moving a workspace between storage forms | packages/server-admin/src/restore/swap.ts; packages/config/src/server/convert.ts | copies what was there |
| a person's own pages (`personal.pages.create`, `update`), in main since the merge; the assistant's screens and the shared ones | packages/server/src/procedures/personal/pages.ts, packages/server/src/personal/pages.ts (`tenant.personal_pages`), packages/server/src/assistant/screens.ts (`checkScreen`), packages/api-contract/src/schemas/screen.ts | not the configuration, so no draft rule reaches them: the node of a screen is a strict object without `on`, so it can hold no action at all. Show it with a test that hands in a node with `on` and a `runOperation` |
| a page a customer's shared link opens | packages/config/src/link-config.ts (`LINK_ACTIONS`) | writes nothing and leaves the action out (TBLK3S01) |
| an API key or the public API; the import of a configuration or a pack; the general assistant | find out | no way to write a page was found on 31 December: show it |
| `pnpm seed`, the rehearsal, speed and KPI tools | tools/seed/{index,portal,templates}.mjs, tools/rehearse/overrides.ts, tools/perf, tools/kpi | local only |

A way by which a workspace's own people can gain the action without the key, and that is not in this table as "not judged", is a **finding**: repair it when the repair is one call of this rule, else report it; never explain it away.

**Rollback and templates: the choice.** Two rules exist. `access.rules` and, new in main, `access.tags` govern access, so a rollback is judged by them (`ACCESS_FEATURES`, `rollbackFeatureIssues`); by no other key. `records.formulas` governs what a plan offers, so publishing, a rollback and a template are not judged by it (read again in main after the merge: unchanged, "Publishing and evaluation never look at the key"; the new checks of publishing.ts are about the publisher's own rights and hidden fields). `blocks.general` is of the second sort: it gives nobody a right, what a rollback brings back was allowed when it was written, and while the key is off it is not drawn. So a rollback, a publish and a template pass, and `rollbackFeatureIssues` stays as it is. TBLK4's rule for the blocks does the same; the only difference is what counts as held (above). Write the choice, its reason and that difference into docs/DECISIONS.md and the report (`Choice:`), for the reviewer to judge.

## TBLK3-F1

Configuration format, severity low; ordered by the chain session on 31 December 2026. What it is stands in the prompt of the builder and of the reviewer, never in a file, a commit or a test's title beyond number, area and severity, until the repair is in main. The repair is one shared check, used by the actions of today and by `runOperation`. Saving refuses; **reading never does**: a stored configuration still opens, and templates, gallery and seeds are searched first. A format clause that changes gets its record line (docs/HOWTO.md, "How to change a frozen contract"). If refusing on save and opening on read cannot both hold by one small change, the step stops this part, reports it and builds the rest.

## Done when

- TBLK3-F1: a test for each member concerned, one that a stored document still opens, one that every old document parses to the same bytes

- operation-actions.test.ts: every shape of a page (nested, slots, several events, malformed nodes, no body, another kind), held and new as above, 1,000 random pairs of pages against a slow plain count
- builder-operations.test.ts through `builder.draftApply` in both storages, with the key off: `add`, `update`, `restore`, `remove` and a patch entry; a change split over two operations; an id removed and added again; a copy; another event; another operation at the same place; a page that holds one and changes its title, another block, the action's args, and takes it away. With the key on all pass. And: published with the key on, key off, then rollback, then publish: as chosen; the page still opens, and in packages/runtime the button is not drawn (by the name of the case in can.test.tsx)
- each row of the table that is judged or can be reached by a workspace's own people has a test, named in `Ways:`
- docs/HOWTO.md has the line
- no refusal of today changes: the tests of config-edit-rules pass unchanged (packages/server/test/procedures/builder*.test.ts, builder-access-tags among them, and packages/server/test/ai/builder-help*.test.ts)
- `tblk3.sh whole TBLK3S08` after the review, `static` and `tests` exit 0. While you build, `tests` is long here (the whole server: over an hour): run your own files and packages/server/test/procedures, packages/server/test/ai and the staff suites named under "Commands"; the whole run holds the rest

NOT FROM BLOCKS: none: no screen.

**Existing code first** (builder rule 14): platform code; the patterns are `addsFormula` and its tests. No search. The report says it in the line `Rule 14:`.

## Commands

`bash autobuild/steps/tblk3.sh static`: typecheck, lint and check, whole, at the same time (about four minutes, less when only few packages changed).
`bash autobuild/steps/tblk3.sh tests packages/config packages/server/test/procedures packages/server/test/ai packages/server/test/permissions packages/server-admin/test/overrides packages/server-admin/test/templates packages/server-admin/test/views`: the suites nearest to the change. All tests of packages/server, packages/server-admin and the apps that use them are in the whole run the gate of the review asks for.
While you build, run only this step's own test files (`pnpm test <file>`); before the report both commands above, one after the other, and every command under "Done when" once more. Give long calls `timeout: 600000`. `tests` takes about 14 minutes, longer than one call may: `bash autobuild/steps/tblk3.sh run tests 'bash autobuild/steps/tblk3.sh tests <the paths above>'`, given again until it shows `RUN-END`; the same for anything else that takes over nine minutes.
Never at the same time: `static`, `tests`, a browser suite, `pnpm bundle:report` and a kpi command; they share four CPUs, the test database, ports or `apps/client/dist`. PostgreSQL down: `pg_ctlcluster 16 main start`.
A script you write to check something ends within about a minute, unless a sound result needs longer (say why). Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
**Nobody in this step runs `pnpm verify`.** **This step carries the whole run of TBLK3S05, S07 and S08**: after the review the orchestrator gives `tblk3.sh publish TBLK3S08`, waits with `tblk3.sh await TBLK3S08` and only then gives the gate, which asks for it, because the step changes `packages/server`, whose tests and those of `packages/server-admin` are two thirds of all.
A line the gate looks for in the report starts at the first column, without markup.

## For the reviewer

You did not see the work, and you decide on a matter of permissions: read the code against the rules below as somebody who wants to get round them, and write a failing test for each way you find before you repair it. **Examine one point by itself, and give it a heading of its own in the report: a draft is the only place where `blocks.general` is held for this action.** Go through the ways yourself, from the code and not from the table: is one missing, does one say `not judged` that a workspace's own people can reach, does a test show what its row says? Then judge the choice on rollback, publishing and templates and its difference from TBLK4: agree or repair. Try to bring the action in: by a patch entry, a slot, a malformed node, two nodes of one id, an entry of the layer below, two calls in a row, a removal and an add, a restore, the assistant, staff working for a customer, a body the format refuses only later. Does a template's page with the action stop anybody from editing something else? Does any text say that the server refuses to run an operation for this key? Changes of an earlier try of this review may be committed already: read `git log -p <the commit under review>..HEAD -- packages apps tools e2e docs` too.
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `tblk3.sh static` and `tblk3.sh tests` with the paths above, until they pass.
A fault that `main` has too goes into no file and no commit (the repository is public): name it in your last message to the orchestrator only.

## Out of scope

- The blocks of the same key (TBLK4); drawing (TBLK3S06); a check of the key when an operation runs, which the design rejects.
