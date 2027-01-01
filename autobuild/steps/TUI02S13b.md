# TUI02S13b · The first part together: nothing given away, and nothing leads to a screen that is not there

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens. Rule 17, "Blocks first", holds too (section 9 of the design file).

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S13b.md`, with the line `Verify: GitHub` (section 8, "The full verify runs on GitHub").

**The first part of the track lands alone** (order 1264): TUI02S01 to S10 and S13a, without the page "Check access" (`/settings/access-explain`), the list "Who can see this?" and its button on a record, which TUI02S11a and S12c build for a second pull request. The server's two procedures behind them (`access.explain`, `access.viewers`) are in the first part, behind the key `access.explain`, which is off unless granted.

## Outcome

The pages of the first part hold as one and can go to customers alone: whoever lacks the right learns nothing from any of them, by address or by call; no menu, button, link or text speaks of a screen that is not there; words, states and look agree; the browser tests stay inside the budget; every picture of the first part is there.

## Read

- autobuild/SPEC.md (QU02.2, QU02.4, QU02.9 to QU02.11, KU2c to KU2e, "Room for the browser tests"); autobuild/steps/TUI02-DESIGN.md
- the diff of all code of the first part, commits of the session and joined conflicts included: `git diff $(git merge-base HEAD origin/main) HEAD -- . ':!autobuild'` (first with `--stat`, then area by area; of `ar-XB.json`, which is generated, the `--stat` is enough); what came in since TUI02S09 most closely, S01 to S09 were compared there; **the staff part of TUI02S13a in full** (`git diff $(git merge-base HEAD origin/main) HEAD -- apps/admin packages/config e2e/admin e2e/a11y/admin.spec.ts`): its review read it among two larger parts, so you read it once more
- `grep -hE "^(- )?(Deviations|Review items|Engine changed|Entries|NOT FROM BLOCKS):?" -A8 autobuild/reports/TUI02S{09,10,13a}.md`
- e2e/network.spec.ts, e2e/audit-log.spec.ts, e2e/access-rules.spec.ts, e2e/access-scopes.spec.ts, e2e/a11y/access.spec.ts; `openSettings` and `settingsNames` of e2e/helpers.ts
- autobuild/steps/TUI02S13c.md, TUI02S13d.md and TUI02S11a.md

## Owns

- e2e/access-closed.spec.ts (new), e2e/a11y/access.spec.ts; whatever a seam needs in the files of S04aa to S10 and S13a, with a test for each repair, the server's answers of this track included (packages/server/src/access-explain.ts, access-viewers.ts, procedures/access.ts, config-edit-rules.ts, packages/api-contract/src/contract/access.ts); autobuild/reports/TUI02-screens/

## What to do

1. `e2e/access-closed.spec.ts` (KU2c), four tests, no picture. TUI02S16 extends the file for the second part.
   - as `sales@nordic.test` (no `manageMembers`, no `config.*`): `/settings/network`, `/settings/audit-log`, `/settings/members` and `/builder` each say "Page not found" and nothing else; `settingsNames` and the user menu name none of them; the browser sent none of their calls; `access.explain`, `access.viewers`, `signin.networkGet`, `signin.networkSet`, `audit.list`, `GET /api/audit/export`, `builder.draftApply` and `members.setRoles` called directly answer 401, 403 or 404 with a body that holds no name, count or id beyond what was sent.
   - as `admin@globex.test` (the right, not the keys): `/settings/network` and `/settings/audit-log` are not found, `settingsNames` does not hold them, their calls and `access.explain` and `access.viewers` answer `NOT_FOUND`.
   - as a lesser admin on `nordic` whose role hides a field: that field's name and value appear nowhere on the audit log and in its export, nor in what `access.viewers` and `access.explain` answer. The lesser admin is `viewer@nordic.test`; after setting the role ask `me.get` with `expect.poll` (35 s) until it holds: `sales@` has just been met without rights and is kept so for 30 s.
   - **"the screens of the second part are not there"**, as `admin@nordic.test`, who has every right and the key `access.explain`: `/settings/access-explain`, bare and with the ids of a member, a type and a record, says "Page not found"; `settingsNames`, the user menu, a member's row and dialog and a record's buttons and menu have nothing called "Check access" or "Who can see this?". TUI02S11a deletes this one test when it brings the page, so keep it in one piece and let no other test lean on it.
   `node autobuild/steps/tui02-checks.mjs absent` proves the same in the code and the catalog, and that the key is off unless granted. Look yourself for what it cannot see: a hint, a help text, a toast or an empty state that sends an admin to a screen of the second part. A text of another name with that meaning is repaired here.
2. Compare the pages with each other and the mock-ups at 1440 and 390 px, in English and `ar-XB`, by keyboard only. One word for one thing. Repair by cause.
3. Read the combined diff for a second copy of a function, a right worked out on a screen, an error text that says more than it should, a query that runs for a person the page refuses, anything heavy in the first load. Compare each screen with rule 17 of autobuild/RULES.md: is there a part that a block or a setting could do now, and does every coded screen have its line?
4. The budget: every spec of the first part and the two org-units ones together at most 196 s (KU2d; the 24 s of `access-explain.spec.ts` stay free for the second part). Those two are main's versions since 5067f0a71 and still count. Over it: merge flows that sign in or publish twice for nothing, never drop an assertion.
5. Compare the briefs S13c, S13d and S11a with the code. The section `Plan changes needed:` of your report begins, whatever else it says, with this line: `Plan changes needed: fable for TUI02S13c: add "fable" to plan.models, set the review of TUI02S13c to fable at high, run ab.mjs replan; with the week's Fable usage at 70 % or more leave it on opus and add the line to autobuild/FABLE_OWED.md`. The track session does that before it runs
   `next` (`autobuild/plan.json`, `notes`).

## Blocks first

No new screen. This step checks the choices of the others (item 3 of "What to do") and collects their lines.

## Done when

- the six spec files of the first part, the two moved ones and `e2e/admin/overrides.spec.ts` pass twice in a row. **The gate then runs the whole `pnpm test:e2e`**, for the first time in this track: a red in another suite that this track caused is yours to repair, so run the suites of what S01 to S13a touched yourself first: `e2e/navigation.spec.ts e2e/rtl.spec.ts e2e/picker.spec.ts e2e/builder-flow.spec.ts e2e/builder-preview.spec.ts e2e/builder-gates.spec.ts e2e/extras e2e/a11y`
- `pnpm test packages/builder packages/blocks packages/runtime apps/client/test apps/admin/test packages/server/test/procedures/access-viewers.test.ts packages/server/test/procedures/access-viewers-page.test.ts packages/server/test/procedures/access-viewers-many.test.ts packages/server/test/procedures/access-viewers-worlds.test.ts packages/server/test/procedures/access-explain.test.ts packages/server/test/isolation/access-viewers.test.ts packages/server/test/isolation/access-explain.test.ts` passes
- `e2e/a11y/access.spec.ts` scans every screen of the first part in both languages (KU2e; the report lists them)
- every picture of the first part (`tui02-checks.mjs pictures first`) is taken by the gate's own run into autobuild/reports/TUI02-screens; the report says for each in one sentence what it shows and what differs from the mock-up and why
- `node autobuild/steps/tui02-checks.mjs budget` over the eight files says at most 196 s; `pnpm bundle:report` and `node autobuild/steps/tui02-checks.mjs shell 3` pass (at most main's first load plus 3 kB, as the check works it out; the limit of K6 is 350 kB and stays). The report has the line `First load:` with the reading, main's (both as the check prints them) and what this track put there. Pages, dialogs and the condition words are loaded on demand; over the allowance, move what came in behind a dynamic import, never the number
- the report has `Browser seconds:`, `Seams repaired:`, `Review items:`, `Plan changes needed:`, `Not in this part:` (what the first part leaves out, in words for the owner), and every `NOT FROM BLOCKS:` line of the first part once more, each true for the code as it is
- `node autobuild/steps/tui02-checks.mjs absent` passes
- `Verify: GitHub` stands alone on a line of the report (section 8)

## Out of scope

- New features; the screens of the second part; KPIs K1, K2, K6 and the documents (TUI02S13d).

## Working

**When a permission check refuses a command, stop and report it. Do not make the same change by another tool** (order 1256; builder and reviewer).
Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. The shell's registry is in main: how a page gets its address and its entry stands in section 3 of the design file, and no route is written.
No new dependency, workspace packages included: it changes the protected pnpm-lock.yaml and the whole attempt is lost.
Tailwind classes used in packages/builder are built like those of every package the app draws with (`packages/ui/tailwind.ts`), and the stylesheet is part of the first load: use classes that exist where one does the job, and leave both `tailwind.ts` files alone.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and write `Verify: GitHub` (section 8, "For the reviewer").
