Verdict: sound

Independent review of the join `1cd195411d` (TAS1 `835642fb8e` with main `20ffb91152`). Only the join was judged.

## Findings

### 1. MUST: `personal.pages.create` has no place in the evidence table, and a test of TAS1 is red

- Where: main's row says `repeat: 'command'` (`packages/server/src/assistant/rules/personal.ts:33-40`). TAS1 requires a lookup in `EVIDENCE` for every such row (`packages/server/src/ai/evidence.ts`, `EVIDENCE`, from `'approvals.decide'` to `'screens.share'`). This row has none. It is the only one missing of all `command` rows.
- Proof: `packages/server/test/assistant/action-confirm.test.ts`, "every action with a command id leaves evidence", `personal.pages.create`: `expected null to deeply equal { done: true }` (line 553). 1 failed, 15 passed. So `pnpm verify` cannot pass.
- Failure: the user confirms, the page is saved, and the call dies before the proposal is marked. The page is in the menu, but the conversation shows the change as not finished, and after the time limit of a `command` row as `unknown`. A second press that is refused (a feature switched off, rights changed) also leaves `unknown`.
- Not a double save: a second press runs with the same command id, and `createOwnPage` answers the first page. Only when the user removed that page in between is a new one made.
- Smallest repair: a lookup for `personal.pages.create` that finds the page by owner and `command_id` in `tenant.personal_pages`. A page writes no row in `command_log`, so `inCommandLog` does not do. The statement must go through `ownRows` and a maker of `packages/server/src/personal/makers.ts` (check `personal-tables`), so it belongs in `packages/server/src/personal/pages.ts`, called from `evidence.ts`. The red test is the test for it. Do not change the row to `safe` or `once` to get a pass.

### 2. SHOULD: a workspace's export holds the own pages a member had the assistant make

- Where: `packages/server-admin/src/lifecycle/export.ts:285`, `['ai_proposals', 'conversation_id is null']`, with the columns `user_id procedure input` of `ai_proposals` in `export-columns.ts`.
- Failure: a member confirms "keep this as my page". The proposal stands in their conversation, so the archive holds its row: who, `personal.pages.create`, the title and the whole page. Main leaves `personal_pages` out whole so that whoever gets the file learns nothing of a colleague's pages, and already hides the audit row of the same proposal (`hiddenFromTenant`, `packages/db/src/logs.ts:634`). Each side was right alone: main's `ai_proposals` had no `procedure` or `input`, TAS1 had no `personal.*` action.
- Read in the code, not run. The member's own words in `ai_messages` are in the archive as before; that is not new.
- Smallest repair: `conversation_id is null or coalesce(procedure, '') like 'personal.%'`, and one case in `export-delete.test.ts` beside "holds a proposal of the assistant only once a conversation tells of it". `EXPORT_RULE` is raised to 2 by TAS1 already; no further raise is needed while 2 is not released.

### 3. LOW: the assistant can list own pages but then cannot rename, move or delete one

- `pages.list` and `pages.get` answer `overflow`. After an overflow every proposal but the start of a workflow is refused with `too_many_records` (`packages/server/src/assistant/turns/tools.ts`, `proposeInTurn`; `needsGrounds` in `packages/server/src/ai/loop.ts:231`). `pages.update` and `pages.remove` need the id, and `update` the version, which the model gets from those two reads.
- So the user is told to try again in a new conversation, where the same happens. Nothing wrong is saved. `screens.sharedList` with `screens.sharedRevoke` has the same shape, so this is a rule of TAS1, not a mistake of the merge.
- Smallest repair: none in this merge; one row in `autobuild/FINDINGS.md`. Not `grounds: 'none'`: a title can hold what a record says.

## The four questions

1. **Nothing dropped.** 36 files were changed by both sides. The automatic merge was made again and compared: the commit differs from it in the 10 files with conflicts only. Every file changed by one side is that side's.
   - Code conflicts: `export.ts` (comment only; both rules stand: `change_log` and `ai_proposals`) and `tenant-tables.test.ts` (69 restore, 76 keep, ten transient: the sum of both).
   - `audit.ts`, `tenant-tables.ts`, `client-role.extras.json`, `card.ts`, `names.ts`, `rules/**`, `procedures/index.ts`, runtime `index.ts` and `package.json`, `hooks.ts`, isolation `world.ts` and `types.ts`, `.env.example`: both sides' lines are there.
   - Documents: no added line of either side is missing in the ten compared. No suite or KPI name is lost. No conflict mark is left. No test was weakened.
2. **Main has no tenant move yet.** TS6B makes, removes, migrates and checks databases. `packages/db/src/copy/`, `tools/db/move.mjs` and `tenant_moves` of `docs/design/part-30.md` do not exist, so no copy list has to name `assistant_turns`.
   - Derived from the catalog or the files: what `db:create --remove` counts (`create.ts:768-818`), and `db:versions`, which compares file names and not the highest number (`versions.ts:97-106`). So 4610 to 4613 are found missing in a database that has 4730 already. 4612 goes the way of a no-transaction file.
   - The fence that exists (`TENANT_MOVING`, `hosting.tenants`): a turn ends its call as `busy` and keeps its row (`reasonOf` in `turns/tools.ts`; `BUSY` in `action-tools.ts:29`). A begun save is not called failed: evidence is looked for first (`NOT_SAID` in `ai/actions.ts:755`). Saves carry a command id, so none happens twice. The one that can be lost from sight is finding 1. `assistant.turns.expire` throws on `busy` and is run again.
   - For the track that builds the move: `assistant_turns` and `ai_proposals` need an entry in its policy list. `transient` speaks of restore and export only and must not be read as "do not copy": a turn with a begun save would go untold.
3. **`personal.pages.*`.**
   - `always` never saves unasked. Three places stop it, each alone: `unaskedOf` lets only creates and updates of records through (`autosave.ts`), `decide` asks for the class `always`, and `runAction` refuses `permit` for it (`approves` in `run.ts`).
   - The card shows the title, the place, every block setting by name, and the name of the page that is changed or deleted. A colleague's page gives no card. `card.test.ts` passes.
   - Names of pages: a stored answer with `overflow` is withheld when it is read again, and neither its text nor its question goes into a later turn. That is the safe side.
   - Support session and preview: refused at `send` (`procedures/assistant.ts:73-74`), at confirm (`ai/actions.ts:675-676`), in `runAction` and the card (`outsideAssistant`); changes again by `callingMember` in `personal/caller.ts`.
4. **Yes**, only `autobuild/archive/TAS1` (109 files).

## Read and run

- Run, one at a time, once the machine was free: the evidence cases of `action-confirm.test.ts` (1 failed, 15 passed, 89 not selected); `tenant-tables.test.ts`, `card.test.ts`, `rules.test.ts`, `personal-layer.test.ts`, `export-delete.test.ts` (122 passed).
- Read: the merge against the automatic one, the files named above, `evidence.ts`, `proposals.ts`, `actions.ts`, `grounds.ts`, `run.ts`, `decide.ts`, `autosave.ts`, `tools.ts`, `action-tools.ts`, the parts of `resume.ts`, `work.ts` and `assistant-turns-expire.ts` that matter here, the code of TUP3's pages, and of TS6B the version check and the removal of a database.
- Not done: `pnpm verify`, `pnpm check`, type check, browser suites, KPIs, the slow files of TS6B, the isolation suites, anything online. A turn was not run against a fenced tenant; that answer is from the code. Findings 2 and 3 are from the code. No code was changed.

## Second look

At the uncommitted repairs on `1cd195411d`, 1 January 2027. The first line of this file said `repair needed` until here. **Both repairs hold; nothing must be changed.**

### 1. `personal.pages.create` is `once`: a right exception, no weakening

- My advice against `once` is withdrawn. `command` means that the same command gives the first result (`rules/types.ts`). This procedure makes a second page once the first is removed, and I named that case without drawing the conclusion. A lookup would find a page that is still there, never a removed one, so a press after 40 seconds could still bring a deleted page back.
- The test stays strict. The exception is one path with its reason, counts only for `once` on an input that takes a command id, and the last line fails when the name is no longer needed. Every other row is held as before. The evidence test runs over all `command` rows still; this row left it because it no longer makes the promise, and four cases for own pages came in its place.
- What `once` changes:
  - Going on, or a press after a killed call: nothing runs again; `running` for two minutes, then `unknown`, for good.
  - Two presses at once: the begin is decided under a lock, so one call runs it (the test with twenty presses, for `once`).
  - The command id is still sent: `inputToRun` goes by the contract, not by `repeat`.
  - Card and autosave: no change. The card does not read `repeat`, and the class `always` keeps the action from being saved unasked.
- The price is a little wider than `docs/DECISIONS.md` says. It is also paid when the run answers `TENANT_BUSY`, `TENANT_MOVING`, `SERVICE_UNAVAILABLE` or `INTERNAL` (`NOT_SAID` in `ai/actions.ts`): perhaps nothing was saved, and the same card can never be pressed again. Every `once` action has this. Acceptable: no data is lost, the user can look in their menu, and a second page is seen and can be deleted.
- What the user is told is honest: first "This is being saved now.", then "It is not known yet whether this was saved."; a "yes" in words adds "Look at the card below before you try it again." Two small flaws, shared by all `once` actions and not of this merge: "yet" promises an answer that seldom comes, and after a killed call "is being saved now" is untrue for up to two minutes. LOW, for the track of the assistant's screen: say that it is not known, and to look whether the page is there before asking again.

### 2. The export: right and complete

- A row without a procedure stays (`coalesce`); the new case shows it beside a `comments.create`, and that nothing of the page is anywhere in the archive.
- The audit rows were hidden already. The events of a proposal hold ids only. The member's own words in the conversation stay, as before.
- It is wider than the log's rule, which shows an admin's reset and the sharing of a page. No such action exists for the assistant today, and leaving out more is the safe side.
- The restore needs nothing: `ai_proposals` is `keep`, never rewound and given to nobody. With `once`, a page that a restore took away is not made again by an old proposal either. The deletion of a workspace needs nothing: it removes every row.

### Run

`action-confirm`, `rules`, `card`, `export-delete` and `personal-layer` tests: 5 files, 222 passed. Checks `personal-tables` and `assistant-actions`: ok. Not run: `pnpm verify`, browser suites.

## Merge of main 07ecfa14fa

The join `3f4f80ecf3` of `0370e4f941` with main `07ecfa14fa`. By git and reading only: KPIs were being measured, so no test was run. **Verdict: sound.**

1. **Nothing lost.** The automatic merge was made again. The commit differs from it in the six files with conflicts only: `FINDINGS.md`, `kpi.json`, `ARCHITECTURE.md`, `BUILD_REPORT.md`, `DECISIONS.md`, `KPI_LOG.md`. Every line either side added is in the five documents. Of `kpi.json` one line of main is not: the detail of its K1 (4984 cases, 167 tables), where the track's own (5005, 168 tables) stands. Two readings of one row, so one had to go; neither was taken on the joined code, and a new one belongs there. No conflict mark is left. Outside `autobuild/archive/TAS1` the archive is as in main.
2. **`builder.draftApply`: something is saved that the card does not show, and it is no fault.** `withNewSteps` (`packages/config/src/new-step-ops.ts`) can add one value only, `sendToUnconfirmed: false`, to an `email` step of a workflow that does not say it. It never adds `true`, an address, a step or a right, and never overrides a value that was sent, which the card shows. It only makes the step send to fewer people, in a draft that is asked and published separately.
   - LOW: a step that stands with `sendToUnconfirmed: true` and is sent again without the member gets `false`; the card does not say so. Without this change the value would have been lost just as unseen, and the step would mail everybody, so the new result is the safer one. Smallest repair, for a later step and not for this merge: the card of `builder.draftApply` shows the operations after `withNewSteps`.
3. **No other change of the bundle meets TAS1.**
   - `ai/builder-help.ts`: the builder's own help, not offered to the assistant's turn. It shows the added value in its preview.
   - `inbox/ai`: its own model call and its own pause for an account that does not pay. The turn does not go through `inboxModelTurn`. Shared files of the AI (`ai/allowance.ts`, `adapters/model.ts`) are not changed.
   - `workflows/unconfirmed.ts`: runs in the job of a workflow. A workflow started through the assistant gets the same protection; that a run was started is found as before.
   - `auth`: the mark of the second factor and its notice. Neither the context of a request, nor the gate, nor the digest of a turn's rights is changed.
   - The client API has no new or changed procedure, so no rule row is missing.
