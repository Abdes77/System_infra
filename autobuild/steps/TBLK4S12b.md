# TBLK4S12b · The review of who reads and who writes a setting

## Outcome

An agent that saw nothing of the work has read, as one and on the code as it will be merged, every place of this track that decides or carries who may read or write a setting and who sees which version of a page, and says pass or fail with its reasons. It is the independent review docs/REQUIREMENTS.md section 12 and autobuild/COORDINATION.md section 13 ask for before the merge. You change no product code and write no test into the tree: a finding is written down so that another agent can repair it.

## Read

- autobuild/SPEC.md Q60.60, Q60.61, Q60.65, Q60.66, Q60.68; docs/design/part-60.md section 5; docs/design/part-60-review.md M2 and M3
- the change of this track in exactly the places `bash autobuild/steps/tblk4.sh access` prints: `git diff "$(git merge-base origin/main HEAD)" -- $(bash autobuild/steps/tblk4.sh access)` (it holds no test; the generated catalogue.json and the page file belong to it). A test is opened only for the rule you are judging
- packages/server/src/middleware/rpc.ts (`authorizeProcedure`) and packages/api-contract/src/contract/{settings,device,email,schedule}.ts (the settings procedures), which this track did not change

## Owns

- your report

## What to ask

- **By name.** Does the list of what `call` sends hold exactly the procedures of the bound modules, with the feature, scope and grant of the contract's `meta`? Can a text of the configuration, of an address, of a page file or of an answer become a procedure, a module or a key other than through the catalogue or, for a module's name, the server's own answer? Try the names every object has, encodings, a retired and a staff name.
- **The server decides.** With every check of the browser taken away in thought, does each read and write still meet `authorizeProcedure` with the module's own feature and grant? Does any answer say more than before to anybody: the refusal of a bound module, the labels and names in the catalogue, the issue of a draft?
- **For the person signed in.** Another user or tenant in the same browser, a right, a feature or a stage taken away while a form is open, a support session, a preview with and without live actions, the assistant's screen: whose answer is drawn, in whose name goes a late write, what stays in a cache or on the device? Does `memory` empty this browser wherever it is saved?
- **Which page.** In all three cases (company, template, shipped), with `?standard=1`, with a drawer or a dialog in the address, with a parameter in the query, and at `/p/<id>`: does the route's rule stand before everything? Can a page, a template or a colleague's personal page make the line "Changed by your company" go away, or make itself `ours`? Is there a way to a shipped drawer with `ours` and arguments somebody else chose?
- **What must not be offered:** `share` and `off_for` of `personal` (C47-6), `voice.keep_recordings` for staff signed in as a member, settings with `tenantEditable: false`.
- **The key.** Can a draft get the block with `blocks.general` off other than by the ways TBLK4S07b names: split over operations, by restore, a copy, a proposal of the assistant?

You may try things: a scratch copy outside this checkout, a test file you delete again. What you changed is taken back before you end (`git status` shows your report alone).

## How it ends

- Nothing found: `STATUS: DONE`, `Verdict: pass`.
- Something found in code of this track: `STATUS: BLOCKED`, `Verdict: fail`, `Reviewed:` with the commit all the same, and one paragraph per finding: file and line, who can do what, what must hold instead, how a test would show it. The track session adds the repair by an agent on Opus and a second reading of that repair alone (`node autobuild/steps/tblk4-late.mjs repair`).
- Something found in code `main` already had: no way to it in any file (the repository is public): number, area and severity in the report, the way to it in your last message as `PRIVATE FINDING`. It does not decide the verdict.

## Done when

- the report has, each at the first column: `Verdict: pass`, `Reviewed: <the 40 characters of git rev-parse HEAD>`, and one line for each question above with what was tried and seen ("read, not run" where that is so)
- `Frozen files:` none: `git diff --name-only "$(git merge-base origin/main HEAD)" -- docs/contracts 'packages/*/test/contract'` prints nothing
- `git status --short` shows nothing but your report

## Agreed with the chain session on 31 December 2026

Answer this too, with the evidence per way: does every way a draft or a published configuration is written pass the rule for `blocks.general` (editor, import, template, rollback, the assistant's proposals, API)?

## Agreed with the chain session on 1 January 2027

- A person's own arrangement of a page (part 47) is drawn inside that page's `RuntimeCtx`, so it stands inside `ours` once a shipped page sets it. Today it can only reorder, hide and add own fields, and nothing follows from that. Condition, to be written where `ours` is defined: if such an arrangement can ever hold an action, `ours` must not reach it. Judge whether it holds in the code.
- Main's `packages/runtime/src/data/modules.ts` and `packages/runtime/src/data/modules/` (the one rule `holds` for views and settings) joined the list of places after the merge of S03.
