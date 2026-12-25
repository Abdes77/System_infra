STATUS: DONE

# TAS8S10br: contract clause 5.7

`docs/contracts/permissions.md` has the new list item `- **5.7** The assistant. ...` directly after 5.4. `tools/contract-frozen.json` was rebuilt by `pnpm contract:record`, and one `- CONTRACT` line (`clause: permissions.md §5.7`, `review: autobuild/reports/TAS8S10br.review.md`) is the last line of `docs/DECISIONS.md`. No code changed.

## Done when

1. History: `git rev-parse --is-shallow-repository` prints `false`; `git rev-parse origin/main` prints `d156b873fd84499d6c27f1d1a0eda8c3990012b0`. No repair was needed.
2. Word for word: a script compared the quoted text of the brief with the line starting `- **5.7**` (after its `- `): one such line, `True`.
   Only change of the contracts: `git diff dac7efae5 -- docs/contracts` (`dac7efae5` = `git merge-base origin/main HEAD`) shows `1 file changed, 1 insertion(+)`, the clause. See Deviations for the diff against `origin/main` itself.
3. `node tools/verify.mjs --only check` exits 0 (`check ok: ... contract, ..., frozen, ..., assistant-actions, selftest`; `verify: ok in 136.9 s`).
4. `node tools/checks/frozen.mjs --reviewed` now exits 1, only because `autobuild/reports/TAS8S10br.review.md` does not exist yet. The review writes it; the gate runs the command then.

## The clause, sentence by sentence

All paths are under `packages/server/src/`.

| Sentence | Kept now by | Remark |
| --- | --- | --- |
| "The assistant runs a procedure only through the gate of the request path and with the context of the signed-in user." | `assistant/run.ts` (`callAsUser`: `gateProcedure` on a copy of the request's context, then the request's handler; `runAction` refuses staff, preview and non-members through `outsideAssistant`); `assistant/names.ts` reads through `callAsUser` too | `run.ts` trusts its caller to pass a fresh context of that request (track TAS1). |
| "Each procedure has one class." | `assistant/rules/registry.ts` (a second row for a path throws); `tools/checks/assistant-actions.mjs`, rules 1 and 5 (no procedure without a row) | |
| "A procedure of class `never`, or without a class, is not run." | `assistant/run.ts` (`offeredAction` is null, `runAction` answers `NOT_FOUND`) | `callAsUser` itself has no class check. Its only other caller, `names.ts`, asks only rows of class `read` (compared against `ruleOf`). For draft names `names.ts` asks the gate of `builder.draftGet` (class `never`) and reads the configuration itself; the procedure is not run. |
| "A procedure that deletes, sends, publishes, or changes access, money or what others use is run only after the user confirmed exactly the stored input." | `assistant/run.ts` (`approves`: class `always` needs `confirmed`); `assistant/decide.ts`; rule 3 of `assistant-actions` (names, grants, `spend`); the rows in `assistant/rules/` | Storing the input and proving the confirmation: track TAS1 (`runAction` trusts the word `confirmed`). Some `write` rows change what others see (`inbox.leads.markRead` "for everybody", `print.outputAttach`): `decide` can never say `run` for them, because only `records.create` and `records.update` have `covers`, but `runAction` alone would accept `permit` for them. That TAS1 passes `permit` only after `decide` is TAS1's to keep. Whether each row has the right class is TAS8S11r's pass. |
| "A change of class `write` is run without a confirmation only when the user switched asking off, ..." | `assistant/decide.ts` (`askBeforeSaving === false`, and also `autosave`, mode `on`, the two counts); the switch is stored by `procedures/assistant.ts` | Loading the value into `decide`: track TAS1. |
| "... nothing reacts to it, ..." | `assistant/decide.ts` (`reacts === false`); `assistant/reactions.ts` with the registrations imported by `assistant/index.ts`; rules 8 to 10 of `assistant-actions` | A job that polls saved records cannot be found by the check (its head comment). Calling `reactsTo`: track TAS1. |
| "... and it is either literally in the user's own message ..." | `assistant/permit.ts` (`readPermit`), `assistant/resolve.ts`, `decide.ts` (`permitCovers`) | Values and names must stand in the typed text. For an update of the open record, `meansOpen` also accepts a message without a word for "this" when every word is accounted for and the fields are named (design part 46, D6, "this"): the record then comes from the open page, not from the message's words. Passing only typed parts: track TAS1. |
| "... or one record taken from a file sent without words." | track TAS2 (`Permit.source` has `'file'`; nothing builds such a permit) | Design D7 and the TAS2 spec say one record "with up to 20 lines"; TAS2 has to fit its lines to "one record". |
| "Conversations and turns keep references, calls and proposed inputs, never results or cards." | track TAS1 (no table of conversations or turns exists; migrations 4600 and 4601 hold switches only) | `assistant/card.ts` draws a card on each call and stores nothing. |

No sentence was found broken by the code of this track.

## Deviations

- "Only change of `git diff origin/main -- docs/contracts`" does not hold literally: `origin/main` has moved past the merge base of this branch, so that diff also shows what `main` added to four contract files (among them clauses 5.5 and 5.6) as missing here. Git belongs to the orchestrator, so nothing was merged; the comparison was made against the merge base. After the track merges `main`, `permissions.md` gets a merge line (`docs/HOWTO.md`, "How to change a frozen contract", 3), and 5.7 goes after 5.6.
- `autobuild/state.json` was already modified when the step started (the orchestrator's).

## Reuse

The repository's `pnpm contract:record` and the form of its record line. No new code, no search, no copied file.

## Skipped

None. No `pnpm verify`, as the brief says.
