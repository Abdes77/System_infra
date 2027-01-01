STATUS: DONE

# TAS1S03a · Proposals made inside a turn

Verify: exit 0 in 2565 s

This was the second full run (`.tmp/tas1/verify-TAS1S03a.log`: `Test Files 2647 passed | 34 skipped`, `Tests 115418 passed | 63 skipped`; this step adds no skip). No file was edited between the two. The first (`verify-TAS1S03a-first.log`) ended with exit 1 after 2621 s and one red test that has nothing to do with this step; see "A test that depends on the order of files".

## Done when

All cases are in `packages/server/test/assistant/turn-proposals.test.ts` (34 tests) against the real database, record store and turns. Command: `npx vitest run` on it with `test/ai/actions.test.ts`, `turn-tools.test.ts`, `turns.test.ts` and `turn-store.test.ts`: `Test Files 5 passed (5)`, `Tests 270 passed (270)`.

- **Row, entry and waiting reads together or not at all**: "with its entry, the reads that waited and all that the turn has read" (row, `calls`, parts, grounds with the history, counters, audit row and event, no value in either); "or not at all: a fault between the row and its entry leaves none, and comes out as it is" (the stored turn is unchanged, the reads still wait); "a lost lease leaves none", "a cancel leaves none"; "or not when the turn has no room for the entry"; "through the loop of the SDK: counted once".
- **The same change**: "twice in one step, in a later call and after a decline: one row"; "beside each other in two calls"; "in another turn: another row; two that differ in one value: two"; "after a failed one: a new row, and the failed one has no key"; "an update again at a newer version while the first is open: one row, also at the limit"; and the `turnKeyOf` cases (16 changes, 16 hashes).
- **The 21st**: "is 20, failed ones included; the 21st is refused and the turn goes on". The chat still stops at 3: `test/ai/actions.test.ts` passes unchanged.
- **Depending on an earlier proposal**: "is named as a link: stored with `depends_on`, which the model cannot give"; "is refused alike when it is dismissed, over, of another turn or type, hidden or invented"; "in the wrong order within one step"; "cannot be updated" (`not_saved_yet`); "is the record of a workflow: only of its type, and only one the user could read"; "is looked at again under the lock of the turn".
- **A note of 600 characters**: "is refused when it is sent back", plain, with `<` near the cut, and with a surrogate pair where the compared place begins; "is refused also when it is whole and differs from the stored one only in our signs".
- **Reads after a proposal**: "a total over 201 records is refused, in one call and after going on"; "so is a list of 60 beside a history of 150 records; the answer and the card stand". In both the turn is ended by the test as TAS1S03c will do it, `answerShown` is true and `ai.actionConfirm` answers 200. The 60 are two list calls (40 and 20), because one call gives at most 50; the second is refused.
- **`ai.actionConfirm` for a working turn**: "cannot be confirmed or dismissed yet, and nothing of it changes" (`not_open`); "is not there for a colleague, and not in a colleague's or another tenant's turn" (`NOT_FOUND`).
- **Phases**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. One text of a refusal in `ai/actions.ts` was changed after them; the full run covers it.
- **Do the tests see a fault?** I broke the code in 23 places, one at a time; each turned at least one test red.

## A test that depends on the order of files

In the first full run `packages/server/test/limits/status.test.ts`, "lists the calls by API key of the month while the tenant has the feature api.keys", was red: `api.calls_month` and `datasources.calls_month` had changed places. `definedQuotas()` gives the quotas in the order in which their modules were loaded, and the files of the vitest project `node` seem to share loaded modules within a worker, so the order would depend on which file ran there before. That cause is read from the code; I did not reproduce the failure.

- It passed alone three times, and in the second full run.
- This step adds two imports to `ai/actions.ts`, so I compared the load order (static imports) of every server test file before and after: the same 87 files load the quota of the data sources first, none new, none gone.

I left the test and `limits/` as they are. It can turn red again for any track. The repair belongs to its owner: sort in `limits.status`, or compare without the order.

Deviations:

- **`checkWrite` refuses nothing about a link to a record that does not exist**, nor does the store, so there was no refusal to let pass: an invented id would have been stored. In a turn `ai/actions.ts` now checks every link value itself (`checkLinks`): a record of the link's type that the user may read, an open create of the same turn, or an id that stands in the stored value already. All else gets one answer. The chat is as before.
- **A workflow on a proposed record**: `checkButtonStart` answers `forbidden` for several reasons, so its refusal is not tolerated. It is asked without the record, then the type must be the create's and readable for the user.
- **`runProposalTool` and `proposeChecks` take one optional member more** (`InTurn`: the open creates, and what makes two changes the same). Without it they do what they did. With it, a repeat at a newer version is found also when 20 proposals are there.
- **A repeat writes nothing**: its entry waits for the next write like that of a read, so an audit row `ai.action_propose` always means a new proposal.
- **`storeInTurn` can throw `NotStoredError`** (past 20, or a proposal of `dependsOn` no longer open); the wrapper tells the model its code.
- **The answer to a proposal just stored is never replaced by `too_large`** (`ToolAnswer.stored`).
- **`storableJson` in the one insert, for the chat too**: a text with U+0000 made the whole answer fail before. Nothing that could be stored is stored differently.
- **Outside "Owns"**: `needsGrounds` of `ai/loop.ts` is exported; `turn-tools.test.ts` has the four tools in its expected list, and its `newRun` and `caller` moved to `turns-support.ts` to be shared.

For later steps:

- **TAS1S05**: `ProposalRow.kind` and `actionOf` do not know the kind `action` yet; `procedure` and `input` are read.
- **TAS1S06a**: `scopeOf`, `proposalHeld`, `lockOpen` and `decide` refuse a row without a conversation in one place, `placeOf` in `ai/proposals.ts`. A turn's proposal that has its conversation is confirmed by the chat's rules today and `depends_on` is not looked at yet.
- **TAS1S08**: `begin` works and is tested (`running`, `decided_by`, `decided_at`, `also` in the transaction); nothing calls it yet. A `running` create cannot be named by a later proposal.

Skipped: none; the step has no live check.

Rule 14: no search; the step is special to the product. Nothing was copied.

Reuse: `runProposalTool`, `proposeChecks`, `sameAs`, `proposalTools`, `insertProposals` (still the only insert), `actionOf`, `needsGrounds`, `tooManyRecords`, `lockTurn`, `addCalls`, `turnEvent`, `countedCalls`, `canonicalJson`, `neutral`, `readable`, `storableJson`, `checkButtonStart`; in the tests `crmWorkspace`, `contextOf`, `grant`, `turns-support.ts`.
