# TUI04: workflows: building, approving, watching

Part 59, priority 1.

Sources, in this order: the owner's words in `docs/REQUIREMENTS.md` sections 4.1, 21 and 23;
`autobuild/designs/vanyre/BRIEF.md` and its mock-ups `ShellDesktop` (lists), the form (25), `BlockDetail` (one approval);
`docs/design/part-59-screens-first-cut.md`, section "TUI04"; the rows of `autobuild/UI_DEFERRED.md` it names,
with the original tracks' build reports. Written by the chain session on 23 December 2026 from the first cut;
**step 1 compares it with the code, corrects it, writes the plan of the track and has it reviewed** before a
screen is built. Extend what stands in main, build nothing twice.

## What it builds

| Id | Requirement |
| --- | --- |
| QU04.1 | "Workflows": list, new from five starting points, duplicate, remove. |
| QU04.2 | Trigger forms: record, field, event, schedule with its next five times, button, incoming call; whose rights it runs with. |
| QU04.3 | The step tree: lanes, add, move, remove; usable by keyboard and on the phone. It has no mock-up. |
| QU04.4 | Inputs for formulas, texts with placeholders and author texts. The formula input is one component with TUI05's editor (chain D): agree on the board who builds it, the other uses it. |
| QU04.5 | Step forms: condition, create and update a record, wait, e-mail, notify, approval with its recipients, call a connected system, AI step. |
| QU04.6 | "Run a workflow" on a button; problems at their place; a refused publish explained. |
| QU04.7 | Approvals: open and decided, approve, reject, the number at the menu entry (order 97). |
| QU04.8 | Settings, Workflows: runs of 7 days, failures, limits, cancel all; incoming addresses with a secret shown once; runs with filters, one run with its steps, cancel, retry. |
| QU04.9 | Browser and accessibility suites from the editor to a finished run. |

Who sees the editor: whoever holds the right for it; staff decide per plan (question 1 of the cut).

**No `workflows.*` key is switched on by this track, in no plan and no seed**, as long as the `trigger_user` finding in
`autobuild/FINDINGS.md` is open; tests switch it on for their own tenant. Look at that finding first and write in
the plan what it means for "whose rights it runs with". The secret of an incoming address is shown once, never logged
and never in a picture or trace.

## Rules for every step

- The shared shell (frame, navigation, Today, `packages/ui` tokens) belongs to TUI01. Until its part A is in main,
  build on today's shell and keep each entry in one place, so that the change is one line. The interface is order 97
  and 104 on the board: entries by `registerShellEntries` in the track's own procedures file, one file per page in
  `apps/client/src/screens/`, a page's main button is `MainAction`. TUI09 owns the look of the blocks `form` and
  `detail`: ask there, do not restyle them.
- The screen computes no right. The server decides and refuses again; a page opened by its address is checked.
  What a member may not see is not named, not counted and not hinted at in an error or an empty state.
- Loading, empty, error and no-permission states; phone width, keyboard, screen reader; catalog texts, `start/end`,
  tokens; a browser test per screen and `pnpm test:a11y` in English and `ar-XB`. Where no mock-up fits, build from the
  same parts and write the choice in `docs/DECISIONS.md`.
- A procedure that is missing or wrong is repaired by cause in its own step, with its own test. Existing feature keys
  decide who has the screen; a new key starts off.
- The first load stays under K6's limit: heavy editors are loaded when they are opened.

## Closing

Verify, the browser suites, a11y, K1 (0 leaks; a time over 240 s alone does not hold the track up and is reported with
its full reading), K2, K6, pictures of each screen for the owner's page at desktop and phone width, and an independent review
of who may start, approve, cancel and read a run.
