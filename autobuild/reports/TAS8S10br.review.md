# Review of TAS8S10br: contract clause 5.7

No changes needed in this step. I edited nothing: not the clause, the manifest, the record line or any code. Three points about the code and one about numbering stand under `Open:`.

Frozen contract file changed by this step: `docs/contracts/permissions.md` (one line added, clause 5.7). No other frozen file changed.

**Independence.** The brief asks the reviewer to read the diff without `autobuild` first. My first command printed the whole diff, so I saw the builder's report before I had findings of my own. I then read the code for every sentence myself. Open points 1 and 2 are not in the builder's report; point 3 is partly there, as remarks. Whoever needs a reading that never saw that report has it in TAS8S11r.

## Text and record line

- **Word for word:** yes. A script compared the quoted text of the brief with the only line of the file that contains `5.7`: equal after the `- `. It stands directly after 5.4, as a list item. It also matches design part 46, section 6.
- **Only change:** yes, against the merge base `dac7efae5`: 1 insertion in `docs/contracts`. The "Done when" command as written, `git diff origin/main -- docs/contracts`, shows more (four files), because `main` moved on and holds clauses this branch lacks, among them 5.5 and 5.6. The builder reported this; it is no fault of the step.
- **Record line:** right. It is the last line of `docs/DECISIONS.md`, one line added, in the printed form. `sha256` equals `sha256sum docs/contracts/permissions.md` (`1ddc6e84...0240`) and the manifest. Clause, reason and review path are those of the brief.
- **Scope:** outside `autobuild/` the step changed three files, all owned: the clause, `tools/contract-frozen.json`, `docs/DECISIONS.md`.

## Each sentence against the code

Paths are under `packages/server/src/`. I read this code; I ran no tests of it, as the brief says.

| Sentence | Kept? | Place |
| --- | --- | --- |
| Only through the gate, with the signed-in user's context | Yes | `assistant/run.ts` `callAsUser`: `gateProcedure` (`middleware/gate.ts`, the one `middleware/rpc.ts` uses), then the request's handler on a copy of the context. `runAction` refuses support staff, previews and non-members. `callAsUser` has one other caller, `assistant/names.ts`; it calls only `read` procedures |
| Each procedure has one class | Yes | `assistant/rules/registry.ts` throws on a second row; `tools/checks/assistant-actions.mjs` rule 1 fails without a row |
| `never`, or no class, is not run | Yes | `assistant/run.ts` `offeredAction`: null, answered `NOT_FOUND` |
| Deletes, sends, publishes, access, money, what others use: only after confirming the stored input | Yes for the classes; the stored input is track TAS1. See Open 2 | `approves` in `assistant/run.ts`: `always` needs `confirmed`. I listed the class, effect and grant of every row: all procedures of these kinds are `always` or `never`. The one doubtful `write` row, `inbox.leads.markRead` ("for everybody"), has no `covers`, so `decide` always asks |
| `write` unasked only when the user switched asking off | Yes; loading the value is TAS1 | `assistant/decide.ts` (`askBeforeSaving === false`); `procedures/assistant.ts` stores it for the caller only |
| ... nothing reacts to it | Mostly. See Open 1 | `assistant/decide.ts`, `assistant/reactions.ts`, the five registrations imported by `assistant/index.ts` |
| ... literally in the user's own message | Yes for type, values and named records. See Open 3 | `assistant/permit.ts`, `assistant/resolve.ts`, `permitCovers` |
| ... or one record from a file sent without words | Not built: track TAS2 | Only the word `'file'` in `Permit.source` |
| Conversations and turns keep references, calls and proposed inputs, never results or cards | Not built: track TAS1 | Migrations 4600 and 4601 hold switches only; `assistant/card.ts` stores nothing |

## Open:

For TAS8S11r. No assistant procedure calls `runAction` yet and the features are off, so nobody is exposed today.

1. **Medium: a workflow run that is already going is not counted as a reaction.** `reactsTo` for `workflows` (`jobs/workflows-trigger.ts`) looks only at record triggers that name the event. A started run can stand in a `wait` step and afterwards evaluate a condition or fill a mail; `workflows/plans.ts` (`triggerRecord`, `savedRecord`) then reads the record as it is at that moment. Example: a workflow started by a button or on `created` waits three days, then mails if the status is still "Open". An unasked `records.update` of the status decides whether that mail goes out, while `reactsTo(..., 'updated')` says no. Found by reading, not reproduced. Possible repair: also answer yes while an unfinished run names a record of the type, or a published workflow of the type has a step after a `wait`. If this is judged acceptable, say so in `docs/DECISIONS.md`, because the clause says "nothing reacts to it".
2. **Low to medium: an unasked `records.update` can change who may read a record.** A role condition can compare a field with `user.id` (clause 1.5) or go through a link field (`via`, 1.3). `assistant/permit.ts` accepts `user` and `reference` fields, so "set owner to Bo" can move a record in or out of other people's sight without a question. Design D6 allows a person or record as a value, but the clause lists changing access among what is always confirmed. Judge whether a field named in a role's `when` or `via` should be asked.
3. **Low: two places where the code is wider than the plain words.**
   - `meansOpen` in `assistant/permit.ts` accepts an update of the open record without any word for "this", when every word is accounted for. The record then comes from the open page, not from the message.
   - `runAction` accepts `permit` for every `write` row, also the seven without `covers`. Only `decide` stops them. Refusing `permit` for a row without `covers` would keep the sentence in `run.ts` itself.

For the chain session, not TAS8S11r:

4. **Low: number 5.7 is planned twice.** Design part 46, section 6, and `autobuild/specs/TAS5/SPEC.md` (lines 3, 33, 56 and 85) also call the clause of TAS5 (shared screens) 5.7 of `docs/contracts/permissions.md`. The number is now taken, so TAS5 needs another one.
5. When the track merges `main`, 5.7 goes after 5.6 and `pnpm contract:record` prints a merge line (`docs/HOWTO.md`, "How to change a frozen contract", step 3).

## Commands

- `git rev-parse --is-shallow-repository`: `false`; `git rev-parse origin/main`: `d156b873f`.
- `node tools/verify.mjs --only check`: exit 0 (`verify: ok in 137.2 s`, with `frozen` and `assistant-actions`).
- `node tools/checks/frozen.mjs`: exit 0, 53 frozen files match the manifest.
- `node tools/checks/frozen.mjs --reviewed`: not run by me. It needs this report, and writing this report is my last action; the gate runs it.
- No `pnpm verify`, as the brief says. No file was copied from elsewhere.
