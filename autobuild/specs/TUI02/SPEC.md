# TUI02: who may see and do what

Part 59, priority 1.

Sources, in this order: the owner's words in `docs/REQUIREMENTS.md` sections 4.1, 21 and 23;
`autobuild/designs/vanyre/BRIEF.md` and its mock-ups `NavSettingsV2`, `DesignClient`, `ShellDesktop` and the form (25);
`docs/design/part-59-screens-first-cut.md`, section "TUI02"; the rows of `autobuild/UI_DEFERRED.md` it names,
with the original tracks' build reports. Written by the chain session on 23 December 2026 from the first cut;
**step 1 compares it with the code, corrects it, writes the plan of the track and has it reviewed** before a
screen is built. Extend what stands in main, build nothing twice.

## What it builds, for a company's admin

| Id | Requirement |
| --- | --- |
| QU02.1 | Organisation-unit field: choose a unit from the tree and show it in lists, records and filters. |
| QU02.2 | Role editor: which records a role reaches (own, unit, branch, linked), in words an admin understands. |
| QU02.3 | Condition editor with the role variables; the unit default in the field editor. One component, usable by TUI04 and TUI05. |
| QU02.4 | A browser test of a branch manager's view; the staff plan tab's number of roles per user (staff packages only). |
| QU02.5 | Field tags and tag rules in the role editor. |
| QU02.6 | Named actions per record type (the export switch); a refusal is shown at the role it comes from. |
| QU02.7 | "Check access" of a member: what this person may see and do, and which role gives it. |
| QU02.8 | "Who can see this?" on a record, for admins only (default of the cut's question 10), with the condition in words. |
| QU02.9 | Settings, Network: allowed addresses, and the warning before locking oneself out. The server's own guard against it stays the one that counts. |
| QU02.10 | Settings, Audit log: filters, pages, export; masked values stay masked in the export. |

The editor sends what the server's rule format already holds. A rule the editor cannot show is shown as such and
kept unchanged, never dropped by a save. A step that changes the permission engine, the network guard or what the
audit log answers needs an independent review on Fable that did not see the work.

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
its full reading), K2, K6, pictures of each screen for the owner's page at desktop and phone width.
One independent review on Fable of
the whole track before it is ready: it is the screen on which a company gives away access.
