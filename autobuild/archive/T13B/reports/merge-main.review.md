# Review of the merge of main 3dc414200 into T13B (commit 2907fb72c)

Independent review, on branch `t13b-main-local`. The code was read first, the merger's account
(`autobuild/archive/T13B/reports/merge-main.md`) afterwards. Nothing was pushed.

## Verdict

**The merge can ship, with the two changes below.** No fault was found in product code: `checkWrite`
agrees with the store as main has it, only a signed-in person's own confirm can write, and the start of
a button workflow is one shared path. One rule of the acceptance time budget was broken and is repaired;
one claim of the merge had no test and has one now. No product code was changed by this review.

## Findings

| # | Severity | Where | What | Done |
|---|---|---|---|---|
| 1 | Medium (rule of `autobuild/CHAIN.md`, "Room in the acceptance time budget") | `tools/accept/suites.json:612-615` | The suite `ai:actions` is new on main's list with a timeout of 40 s. Its run recorded after the merge took 30.1 s (`docs/acceptance/suites.json`, 24 December, 03:01), so the timeout was 1.33 times the wall time; a new timeout keeps at least 1.5 times (45.15 s). The merger named "30.1 s of 40 s" as an open point and left it. It was 24.2 s when T13BS08 set 40 s. | Fixed: 46 s. The 6 s come from `rehearse:split` (`suites.json:491-494`), 560 to 554 s, which stays 1.6 times its largest reading (345.1 s; 277.8 s recorded). Core stays 12,600 s of 12,600, all 16,120 s of 16,200. No cap raised, no suite dropped, `minPassed` as on main (`test:e2e` 191, `test:a11y` 29). Test: `tools/accept/test/accept.test.ts:180`, which failed before ("expected 40 to be greater than or equal to 45.15"). `docs/DECISIONS.md`, last line. |
| 2 | Low (a claim without a test) | `packages/records/test/check-write.test.ts:404` | `docs/DECISIONS.md` line 9685 and the comment of the new case say that a default entity which changes before the confirm does not change what is written. No case changed the default entity between the check and the write. | Test added (both storages): after `checkWrite` answered the default entity for a required field sent empty, the default becomes another entity: the check still passes and the store writes the entity that was shown, while a field that was not sent gets the new default. Then the shown entity is archived: the check and the store both refuse with `archived_entity`. It passed at once: the code was right. |
| 3 | Note (the merger's report, not changed) | `autobuild/archive/T13B/reports/merge-main.md:41`, `:113` | "measured 345.1 s" for `rehearse:split` is in no file: `docs/acceptance/suites.json` holds 277.8 s of 10 December. "Main alone ... 3,365 cases" should read 3,356 (`autobuild/kpi.json` on main, and the report's own table). Neither changes a result. | Nothing. |

## What was checked without a finding

**1. `checkWrite` (`packages/records/src/store/rights.ts:125-201`) against `create` and `update`
(`write.ts:226-`, `:478-`).**
- Read line by line beside main's change of `write.ts` since the merge base (the only change there is
  the field type `legalEntity`). Same functions, same order, same arguments: `writeAccessOrNull`,
  `withoutNumberedRequired`, the exemption `givenByDefaultEntity` with `defaultEntityIn` (no default
  entity: `ForbiddenError`), `dropLocked`/`dropNumbered`/`dropComputed`, `applyDefaults`,
  `fillDefaultEntity`, `validateValues`, `withoutLockedEntityIssues` (create only),
  `checkOrgUnitValues`, `checkEntityValues` (with `locked` on create, with the stored row on update;
  an update never fills). The policy is the effective one, as in `createRecordStore`.
- Stricter than the store, never looser: a sent key the caller may not set is an issue here and is
  dropped there; an update without values is refused here. What stays with the real write is what the
  comment says (conditions on the written row, rules, unique values, files, the version).
- Nothing is told that the person may not read. The answer holds sent keys only, so only fields that
  are neither hidden nor locked. A refused entity of a locked optional field is dropped without an
  issue, of a locked required one it is `ForbiddenError`, as in the store. An entity of another
  tenant is `unknown_entity`, like a random id. The default entity's id is no secret: `money.context`
  (feature `core`, every member) gives every entity and `defaultEntityId`
  (`packages/server/src/procedures/money.ts:140`). The model is told only `proposed`, the proposal id
  and the note, never a value (`actions.ts`, `runProposalTool`).
- A default entity that changes or is archived before the confirm: finding 2. The confirm runs
  `checkWrite` again and then `ctx.store.create` with exactly the stored values
  (`packages/server/src/ai/actions.ts:412`), so an archived one fails the proposal with `invalid` and
  nothing is written. A locked required field is not in the proposal; the store gives it at the
  confirm, and a tenant left without a default entity refuses with `forbidden`.
- The update check compares with the row as the caller sees it, the store with the raw row. They can
  only differ on hidden fields, which cannot be sent.
- The honest part of the tests: each case of "agrees with the store about legal entities" asks the
  real `create` or `update` the same thing and compares the answer, the issues and the stored value.

**2. Ways to `ai.actionConfirm`, `ai.actionDismiss` and the propose tools.**
- Callers: `performAction`, `confirmProposal`, `dismissProposal` are called only from
  `procedures/ai.ts`; `runAsk` only by `ai.ask` and `ai.converse`, and only `ai.converse` passes
  `proposals`, with `ai.actions` on. Main changed neither `ai/loop.ts`, `ai/conversations.ts` nor
  `procedures/ai.ts`.
- API key (and any other credential of `/api/v1`): only the ten `publicApi` procedures are in the
  served contract (`api-keys/stage.ts`, `publicContract`); `/api/rpc` sets `apiKey: null` and needs a
  session; `tenantContext` throws for a key. `packages/server/test/api-keys/access.test.ts:496` walks
  every private handler with a key's context: run, passed.
- Offline queue: holds `create`, `update`, `remove` of records only and sends them through
  `records.*`; a confirm is a direct call. The command id of a proposal is never given to the browser
  (`proposals.ts`, `partOf`), and a command id is bound to its user by the store (`commands.ts`).
- Webhooks: outgoing only; the events defined are `record.*` and `webhook.test`, so no
  `ai.action_*` event leaves. A record a confirm writes is sent as any other write, with the
  endpoint role's rights.
- Assistant files and screens: `assistant/screen-tools.ts` and `assistant/files` are in no model
  loop of this track; a screen holds only the eight display blocks, none of which can confirm.
- Automatic turns (inbox reply, workflow AI step, knowledge): own loops, no propose tool.
- Company sign-on, network list, switched-off sign-in: in `authorizeProcedure`, before any handler;
  they give an ordinary session of a member or none.
- Support session and preview: refused in `refuseUnlessAllowed` (`actions.ts:448`) before anything
  is read, and `previewAsked` is true for both values of the preview header, roles named or not.
  Read-only stage: by the request path (`effect: 'change'`) and again in the handler.
- `records.create` and `records.update` on main are `store.create` and `store.update` and nothing
  else, plus the quota `records.count`, which the confirm asks itself: the confirm skips no check of
  the procedures.
- Tests run: `packages/server/test/ai` (the support session, preview, features, read-only tenant,
  another user, another tenant, forged row, changed roles).

**3. The start of a button workflow.** Main's only change in `procedures/workflows.ts` since the base
is `workflows.check` (`callerHolder`). `workflows.start` (`:929`) is `startButton` (`:640`), which is
`checkButtonStart` (`:597`) and `buttonConditions` (`:531`); the proposal calls `checkButtonStart`, the
confirm `startButton`, each with the feature `workflows.core` checked by its caller. `list_workflows`
(`startableButtons`, `:704`) and the shown name (`namedButtons`, `:741`) use the same conditions; a type
the person may not read is `null` and is not shown. `button-start.test.ts` and the workflow cases of
`actions.test.ts` pass.

**4. Conflict resolutions.**
- `isolation/world.ts`, `isolation-inputs`: against main the merged files differ only by this
  track's additions (the fixture, the two proposals, their ids and sentinels, two inputs). The parts
  of this track that main's file replaced were speed changes of the same kind, no case and no
  assertion. Isolation: 62 files, 3,376 cases passed; main's reading is 3,356, and 20 more are the two
  new procedures.
- `tenant-tables.ts` and its test: 60 `keep` (main's 59 and `ai_proposals`), 58 without the feed's
  two, 56 `restore`, as the test counts them from the table.
- `testing.ts`, `billing/support.ts`: the exclusions equal the union of both sides (55 each, compared
  by script); `ai.actions` is excluded in both, every `workflows.*` key still is.
- `features.ts`, `contract.test.ts`: main's list with `ai.actions` at the end, "off unless granted".
  It is in no plan: `tools/seed/platform.mjs` is unchanged and no migration names it.
- Shared documents: against main only added lines (0 removed); every line this track had added is
  still there, but two of `docs/ARCHITECTURE.md` that the merge rewrote for the entity rule.
- No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`: no difference
  to main). Nothing copied: `THIRD_PARTY.md` as on main.

**5. `tools/accept/suites.json`.** Against main: one new suite and one lowered timeout, nothing else;
no suite of either side lost (105 suites: main's 104 and `ai:actions`). Finding 1.

## Commands

| Command | Result |
|---|---|
| `pnpm exec vitest run packages/records/test/check-write.test.ts packages/db/test/tenant-tables.test.ts packages/api-contract/test/contract.test.ts` (before any change) | 3 files, 45 passed |
| `pnpm test packages/server/test/ai/actions.test.ts`, timed as the suite runs it | 74 passed, 25.4 s wall |
| `pnpm exec vitest run tools/accept/test/accept.test.ts -t "1.5 times"` before the fix | failed: 40 against 45.15 |
| `pnpm exec vitest run tools/accept/test packages/records/test/check-write.test.ts` after | 2 files, 55 passed |
| `pnpm exec vitest run packages/server/test/ai packages/server/test/workflows/button-start.test.ts packages/server/test/api-keys/access.test.ts packages/api-contract/test packages/db/test/tenant-tables.test.ts` | 33 files, 725 passed |
| `pnpm exec vitest run packages/server/test/isolation` | 62 files, 3,376 passed, 294 s |
| `pnpm exec vitest run packages/records` | 99 files passed, 1 skipped; 3,264 passed, 4 skipped |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (after the changes) | ok, ok, ok |

Not run, as told: the whole `pnpm verify`, the KPIs, the browser suites.

## Files changed by this review

- `tools/accept/suites.json`: `ai:actions` 46 s, `rehearse:split` 554 s.
- `tools/accept/test/accept.test.ts`: the case for finding 1.
- `packages/records/test/check-write.test.ts`: the case for finding 2.
- `docs/DECISIONS.md`: one line at the end.

## Open points

- K1 as an acceptance suite has 240 s; the isolation files alone took 294 s here (354 s for the
  merger). Main alone is over it too on this machine. No limit was touched; the owner of the chain
  decides.
- `docs/acceptance/suites.json` still holds the run of `ai:actions` under the 40 s limit (30.1 s,
  pass). The next acceptance run records it under 46 s.
- The model has no tool that lists legal entities, so for a `legalEntity` field it can only leave the
  value out (the default entity) or copy an id from a record it read. A matter of quality, not of
  rights.
- The commit of this review ends with the attribution line this session was given (Claude Fable 5.2),
  not the Opus 5.6 line of the task: the session's own rule for commit messages decides that line.
