STATUS: DONE

TPREP1S05 "Saving". The draft `autobuild/failed/TPREP1S05-ahead.patch` was applied as the brief says, read against the brief and design 6.2, and run for the first time. Its design is kept, and `save.ts`, `save-link.ts` and `history.ts` are as drafted. One fault of the draft was found by the full verify and repaired (see "Red runs").

Verify: exit 0 in 4706 s

Test tenants: before 1207, after 328

Red run: test-8, run 1, exit 1, tree 1e30e9d8a79fb094: packages/server/test/api-keys/access.test.ts > the handlers > no private handler of scope tenant answers a key’s context

All eleven parts are green on one code, tree 7e76c94d93029ca2, in run 2. Run 1 was on tree 1e30e9d8a79fb094, before the repair.

## Red runs

- **Run 1, `test-8` (above): caused by this step.** The handler of `checklists.save` looked at the input before it asked for the caller's context, so with an API key's context and an empty input it failed with a `TypeError` instead of refusing. The file run alone was red with the same case (14 of 15 passed; vitest then said that its servers were slow to close). The handler asks for the context first now (`packages/server/src/procedures/checklists.ts`). The test is unchanged.
- **Before the full verify, a run of single paths: caused by this step.** `packages/server/test/assistant/grounds.test.ts` > "checklists.get answers something and names every record in it": the new list `history` was empty in the test world. Each tenant's checklist in `packages/server/test/isolation/world.ts` now has a present and an earlier answer. The isolation tests thereby have answers that could leak.
- While I wrote it, my new case in `assistant/card.test.ts` was red once: it named a file that was not a pending upload. The case was corrected.

## The draft's two doubts

- A JSON null inside `jsonb_to_recordset` gives SQL NULL, for a `jsonb` and for a `text` column. Asked of PostgreSQL directly.
- Every signature it calls fits: typecheck exits 0.

## Done when

- **The step's tests.** `node autobuild/steps/tprep1-checks.mjs both 'pnpm test packages/server/test/api-keys/access.test.ts packages/server/test/checklists packages/server-admin/test/restore/checklists.test.ts packages/server/test/isolation/procedures.test.ts packages/permissions/test/matrix/part-50.test.ts packages/server/test/assistant'` on the final code: exit 0 in 171 s.
- **Each of the seven points, for a person and for a link; a third in each order.** Points 2 to 5 and 7 are one set of cases (`pointsFor` in `save-support.ts`) that runs for three people, for three links, and for a link beside two people. The third answer is tried in all six orders. Points 1 and 6 have their own cases in `save.test.ts` and `save-link.test.ts`.
- **The named filler, and whom a holder names, through the procedure.** `save.test.ts`, "who may save": both get 200; another reader gets 403; who may not read the record gets 404, also when the checklist was given to them.
- **The same command twice, with a change of someone else between.** "has one effect, and the second answer is the state as it is by then": rows, audit rows and events are the same before and after the repeat.
- **Eight at once by three people.** `save-together.test.ts`, "eight by three people lose no answer": the eight notes are counted, one stored, one rival, six in the history, and the eight versions are 2 to 9.
- **Complete while something is missing or has two answers.** Case "7": refused with the list, and the answers of that call are there afterwards.
- **The restore, with a real swap.** `packages/server-admin/test/restore/checklists.test.ts`, "a device from before it writes over no answer, whatever it saw": (a), (b) and (c) of the brief. It calls `saveIn`, the core of the procedure.
- **No answer or note in an audit row, event or error.** `save.test.ts`, `save-together.test.ts` and `save-link.test.ts` search all audit rows and events of their workspace as text for words that stand in answers and notes. Refusals are searched in `save.test.ts`. Short notes such as "A" cannot be searched for, and the workspaces of K1, K2 and the restore test were not searched.
- **The bundle.** `save-link.test.ts`, "bundles without better-auth, auth/, billing/ or procedures/".
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.** Exit 0 (102 s, 47 s, 134 s), and again as parts of the full verify.

**The tests fail without the code.** 12 faults were put into `save.ts` one at a time and taken out again; each turned at least one test red (`pnpm test packages/server/test/checklists/save packages/server-admin/test/restore/checklists.test.ts`). Among them: no time compared for one's own older answer, a third answer that replaces the rival, versions counted on from the answer's own row, `base` ignored, a repeat that writes again, no cut to now, a complete that ignores what is missing, a word of an answer in the audit row.

K2 (`part-50.test.ts`) has `.save` and the new right `given` in each session, stage and feature; its floor went from 180 to 288 cases.

## Count baseline

Compared first, without moves: exit 1, 1,017 names "lost". None is a real loss. With the moves below given by `--moves`: exit 0. Then written: 3861 files, 174,894 tests, 92 skipped (before: 3858 files, 174,713 tests, 92 skipped).

- `packages/server/test/isolation/procedures.test.ts` (496) and `procedures-2.test.ts` (508): the two share the procedures of the contract, and one procedure more moved the border. They were given as one group, so each name still had to be there.
- `packages/server/test/isolation/cross-cutting.test.ts` (12): its titles name the first and last procedure of six groups. The file is unchanged.
- `packages/permissions/test/matrix/part-50.test.ts` (1): "at least 180 cases" is now 288.

## Decisions

Decision: a command is remembered also when it changed nothing or `complete` was refused, so a repeat never acts later. Such a save writes an audit row and an event and raises no version.
Decision: new event `checklist.saved { id }`, because `commitChange` asks for one; beside it `checklist.photos.added` and `checklist.completed`.
Decision: a repeated command asks for read only. Its outcomes compare with the state now: `same`, `rival`, else `kept_in_history`, which there means only "not the stored one and not the rival".
Decision: `missing` always tells what stands in the way, `reason` only when `complete` was asked. `two_answers` only when nothing else is missing.
Decision: while a point has no stored answer, any `base` stores. An empty answer to it is `same`, version 0.
Decision: who had a rival and now says the same as the stored answer disagrees no longer: the rival goes to the history, the outcome is `stored` and the version goes up. Point 3 read alone would leave the two answers standing.
Decision: at equal times of one giver the later to arrive wins. A blank note is stored as none.
Decision: who is neither a person nor a link (an API key) is nobody's equal.
Decision: replacing the stored answer keeps somebody else's rival, unless the new answer says the same.
Decision: a rival, and an answer that goes to the history only, raise the checklist's version too. The point's own number changes only when its row does.
Decision: the same point twice in one call is refused with `duplicate_item`. The limits are checked in the core, so that the code is `too_large`.
Decision: through a link a locked checklist answers `{ complete: true, reason: 'locked' }`; one that is complete and not locked is refused with `complete` (point 1). The calling module (TPREP4) asks for the right, holds the link and claims the command.
Decision: `.get` answers `version` (the `base`) and `rival` with each answer; `history` is null unless `historyOf` is given, and holds the newest 100.
Decision: the same answer typed again later does not renew its time, because `same` changes nothing. An answer typed between the two that arrives last therefore replaces it; the replaced one is in the history.
Decision: a cleared answer is an answer: it can become a rival or have one. S12 can avoid sending one for a point nobody else's answer was seen on.
Decision: values are compared as text, so "5" and "5.0" of two people are two answers.

For later steps: `completeChecklist` and `openPoints` are exported from `save.ts` for S06, not from `index.ts`.

Deviations:
- The assistant class of `save` is `always`, as the common page says; design 6.1 says `w`.
- A file that cannot be taken is refused at the path `fileIds` (from `takeFiles`), not `photos.N.fileId`.
- `docOf` and the raise of the version in `save.ts` repeat private functions of `photos.ts`, which the brief freezes. Sharing them would be better later.
- The member `fill` of `can.ts` was there since S04 and needed no change; `can.test.ts` now proves it by the procedure.
- Outside "Owns", to wire the step in: the contract, the assistant's names, rule, card and texts (new id kinds `checklistPoint` and `checklistOption`), `packages/i18n/locales`, the `checklists` row of `docs/ARCHITECTURE.md`, and the isolation world.
- `git apply --3way` left the draft in the git index. Nothing was committed. `autobuild/state.json` was changed before I began and I did not touch it.
- Existing code (rule 14): no search; the step is about our own rows, on `commitChange`, the command log and `@erp/preparation`.
- No screen belongs to this step.

Skipped: none. The review owed on Fable (who may fill in, the seven points, a repeated command) is still to be done, and the step touches permissions.
