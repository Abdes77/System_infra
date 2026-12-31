# TAS8S10br · Contract clause 5.7

## Outcome

`docs/contracts/permissions.md` says how the assistant may run procedures. The new clause stands after 5.4 (5.5 belongs to track T13D and 5.6 to T21C, neither is in this branch; the number stays 5.7), as a list item like its neighbours, word for word:

"**5.7** The assistant. The assistant runs a procedure only through the gate of the request path and with the context of the signed-in user. Each procedure has one class. A procedure of class `never`, or without a class, is not run. A procedure that deletes, sends, publishes, or changes access, money or what others use is run only after the user confirmed exactly the stored input. A change of class `write` is run without a confirmation only when the user switched asking off, nothing reacts to it, and it is either literally in the user's own message or one record taken from a file sent without words. Conversations and turns keep references, calls and proposed inputs, never results or cards."

Then `pnpm contract:record`; its line goes to the end of `docs/DECISIONS.md` in the form it prints, with `clause: permissions.md §5.7`, the reason (design part 46, section 6: the assistant is a second door to the procedures) and `review: autobuild/reports/TAS8S10br.review.md`. Nothing else changes.

The report has a table: each sentence of the clause, and the file of this track that keeps it now, or "track TAS1" / "track TAS2" when it is not built yet (the stored input, the file sent without words, what conversations keep). A sentence that the code of this track **breaks** is reported, not smoothed over.

## Read

- `docs/contracts/permissions.md` section 5; `docs/HOWTO.md` "How to change a frozen contract"; the last `- CONTRACT` lines of `docs/DECISIONS.md` (`grep -n "^- CONTRACT" docs/DECISIONS.md | tail -3`)
- `packages/server/src/assistant/{run,decide,reactions}.ts` (head comments), `tools/checks/assistant-actions.mjs` (head comment)

## Rules

- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- `docs/contracts/permissions.md` (this clause only), `tools/contract-frozen.json` (by its command), `docs/DECISIONS.md` (one line at the end)

## Do not change

- Every other clause and frozen file; any code.

## Done when

- first: `git rev-parse --is-shallow-repository` prints `false` and `git rev-parse origin/main` works (the comparison with `main` and
  the frozen check need the history). Repair: `git fetch --unshallow origin`, then `git fetch origin main:refs/remotes/origin/main`
- the clause is word for word the text above and is the only change of `git diff origin/main -- docs/contracts`
- `node tools/verify.mjs --only check` exits 0 (it runs the frozen check)
- after the review `node tools/checks/frozen.mjs --reviewed` exits 0 (the gate runs it once the review report is there)

No `pnpm verify` in this step: no code changes, and TAS8S11r and S12 follow.

## For the reviewer

**Read the change without the build's own reports:** add `-- . ':!autobuild'` to the `git diff` of your prompt (first with `--stat`). The plain diff shows the builder's report before you have formed your own findings. Open the report only afterwards.

You did not see the work and you are the independent review of a frozen contract change. **You never edit the clause, the manifest or the record line; you only report.** The report `autobuild/reports/TAS8S10br.review.md` names `docs/contracts/permissions.md` by this full path, says whether the text is word for word the one above, whether the record line is right, and for each sentence whether the
code of the track keeps it, with the place. A wrong clause or a sentence the code breaks is a finding for TAS8S11r: name it under `Open:`. Run only the commands of "Done when"; no `pnpm verify` (this replaces that sentence of your prompt and reviewer rule 4).

## Out of scope

- Repairing code; clause 5.7 (track TAS5).
