# TUI02S15a · The three pages in the real shell: each opens for whom it is meant, and for nobody else

**A part of TUI02S12c since 31 December 2026**, no step of its own: `autobuild/steps/TUI02S12c.md` says how the parts are joined and what the code has changed since, and there is one report, `autobuild/reports/TUI02S12c.md`. All else below holds as it stands.

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens. Rule 17, "Blocks first", holds too (section 9 of the design file).

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S15a.md`, with the line `Verify: GitHub` (section 8, "The full verify runs on GitHub").

## Outcome

Every page of this track opens for whom it is meant and for nobody else, and is listed where people look for it. One test on the client's real router proves this for all of them together. The shell's registry has been in main since 5067f0a71, the pages were built as files in TUI02S11, S12a and S13a and the two entries registered in S13a, so what is left is the proof and the repair of what it finds.

This step was made smaller on 29 December 2026: the case "main has no registry yet" and the file of moves (`autobuild/reports/TUI02-shell-moves.md`) are gone with it, and the spec's request (1) to TUI01 is met by S11, S12a and S13a.

## Read

- autobuild/steps/TUI02-DESIGN.md (section 3); docs/HOWTO.md, "Add a screen to the shell"
- apps/client/src/{screens.tsx,gate.ts}, apps/client/src/screens/settings.{access-explain,network,audit-log}.tsx; `grep -n registerShellEntries -A9 packages/server/src/procedures/{signin,audit,members}.ts`
- apps/client/test/{shell-of.ts,shell-entries.test.tsx} (the real router with a `me` that has `shell`), apps/client/test/page-data-chunks.test.tsx

## Owns

- apps/client/test/access-pages-open.test.tsx (new), apps/client/test/shell-of.ts
- apps/client/src/screens/{settings.access-explain,settings.network,settings.audit-log}.tsx and the pages they show, only for what the test finds
- e2e/{access-explain,network,audit-log}.spec.ts where they do not yet go through `openSettings`

## What to do

1. `access-pages-open.test.tsx`, on the real router with `me.shell` as the server answers it (`shell-of.ts`; its rows for `network` and `audit-log` equal the registered entries: same key, label, address, feature and right). For each of the three addresses:
   - a member with the feature and the grant sees the page's heading; a member without the grant, and one without the feature, sees "Page not found", and no procedure of the page is called;
   - the address has exactly one route.
2. The gate of the network page, in the same file: without the key `signin.network` and with a stored list the page opens by its address for a member with `manageMembers`, shows the list as it applies, and `/settings` does not name it; without key and list it says "Page not found"; without the grant it says so whatever is stored, and nothing is called.
3. The access page follows the entry `members`: it opens although no entry has its address, and says "Page not found" to a member with `manageMembers` in a workspace without `access.explain`.
4. The three specs open Network and Audit log through `openSettings`, and "Check access" from the members page.

## Blocks first

No new screen. The three pages are code for the reasons their own briefs give (TUI02S11; TUI02S13 and S14, the parts of TUI02S13a); this step changes nothing of that.

## Done when

- `pnpm test apps/client/test/access-pages-open.test.tsx apps/client/test/page-data-chunks.test.tsx apps/client/test/shell-entries.test.tsx packages/server/test/shell` passes
- broken on purpose, one at a time, and put back: the `entry` line of the access page taken out, that of the network page taken out, the grant check of one page taken out; each makes the new test red (`Broken on purpose:` in the report)
- `pnpm test:e2e e2e/access-explain.spec.ts e2e/network.spec.ts e2e/audit-log.spec.ts` passes
- `grep -rn "TUI01:" apps/client/src` finds nothing, and no route of this track stands in `router.tsx`
- `pnpm bundle:report` and `node autobuild/steps/tui02-checks.mjs shell 3` pass
- the report has `Entries:` (each page with its address, the entry it follows, feature and right)
- `Verify: GitHub` stands alone on a line of the report (section 8)

## Out of scope

- Any other page's entry; the shell itself, `screens.tsx` and `gate.ts`; the server; the pages' content. A fault in the shell goes under `Review items:`.

## Working

**When a permission check refuses a command, stop and report it. Do not make the same change by another tool** (order 1256; builder and reviewer).
Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and write `Verify: GitHub` (section 8, "For the reviewer").
