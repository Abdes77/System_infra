# TUI02S15a · The pages in the shell: joined to TUI01's registry, or ready to be

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S15a.md`, with the line `Verify: exit 0` after one full `pnpm verify` whose log the gate reads.

## Outcome

Whichever shell main has, every page of this track opens for whom it is meant and for nobody else, and is listed where people look for it. TUI01's part A finds pages by their file and lets a page open only when an entry of the server or an `export const entry` names its right; a page without either "opens for nobody".

## Which case this is

`test -f packages/server/src/shell/registry.ts`. **Case A**, the file is there: the track session merged main with TUI01's part A before this step. **Case B**, it is not: today's shell stands. Write the case into the report (`Case:`). Do not merge or fetch anything yourself.

## Read

- autobuild/steps/TUI02-DESIGN.md (section 3); autobuild/SPEC.md, "Requests to other tracks" (1)
- the lines marked `TUI01: becomes registerShellEntries` (`grep -rn "TUI01:" apps/client/src`), apps/client/src/screens/*.tsx, apps/client/src/{router.tsx,page-chunk.tsx}, apps/client/src/views/shell.tsx
- case A: packages/server/src/shell/registry.ts, docs/HOWTO.md "Add a screen to the shell", apps/client/src/screens.ts, and one entry that exists (`grep -rn registerShellEntries packages/server/src/procedures`)
- case B: `git show origin/claude/final-build-tui01:autobuild/steps/TUI01A-DESIGN.md` (sections 2 and 3) and `…:autobuild/steps/TUI01S04.md` (what to build, 1 to 3), `git show origin/claude/final-build-tui01:packages/server/src/shell/registry.ts`; if the branch is gone, the HOWTO of main

## Owns

- apps/client/src/screens/{settings.access-explain,settings.network,settings.audit-log}.tsx, apps/client/src/{router.tsx,views/shell.tsx} (only this track's marked lines), apps/client/test/access-pages-open.test.tsx (new)
- packages/server/src/procedures/{signin.ts,audit.ts} (only a call of `registerShellEntries`) and packages/server/test/shell/** (a case for the two entries), both in case A
- e2e/{access-explain,network,audit-log}.spec.ts where they go through a menu; autobuild/reports/TUI02-shell-moves.md (new)

## What to do

1. `access-pages-open.test.tsx`, in both cases, on the real router: for each of the three addresses a member with the feature and the grant sees the page's heading, a member without sees "Page not found", and each address has exactly one route. The `me` it answers is the one main's server gives (with `shell` in case A). It fails on a tree where part A is merged and the moves are not made: that is its purpose at the closing merge.
2. **Case A.** In `signin.ts`: `registerShellEntries({ key: 'network', place: 'settings', labelKey: 'access:network.menu', opens: { route: '/settings/network' }, feature: 'signin.network', right: 'manageMembers', order, icon })`; in `audit.ts` the same with `audit-log`, `access:audit.menu`, `/settings/audit-log`, `audit.log`. `export const entry = 'members'` in the access page (its own check of `access.explain` stays in the page).
   The network page must stay reachable by address for a kept list without the key (the server's rule): if the gate closes it, that is said under `Review items:` and in docs/DECISIONS.md, and the entry decides. The marked lines in `router.tsx` and `shell.tsx` go. The specs open the pages through `openSettings` of `e2e/helpers.ts`.
3. **Case B.** The entries of today work: prove them (1, and the specs through the user menu). Write `autobuild/reports/TUI02-shell-moves.md`: every move of case A as a unified diff against this tree, file by file, with the commands that prove it. The session that merges main at the closing gives it to the builder of the merge (`autobuild/CHAIN.md`, 6c).

## Done when

- `pnpm test apps/client/test/access-pages-open.test.tsx apps/client/test/page-data-chunks.test.tsx` passes; in case A also `pnpm test packages/server/test/shell`
- `pnpm test:e2e e2e/access-explain.spec.ts e2e/network.spec.ts e2e/audit-log.spec.ts` passes
- case A: `grep -rn "TUI01:" apps/client/src` finds nothing of this track. Case B: `git apply --check` accepts the diff's hunks for files that are in this tree, and the report says which could not be checked
- the report has `Case:` and `Moves:` ("made", or the path of the file)
- `Verify: exit 0` from one full run

## Out of scope

- Any other page's entry; the shell itself; the pages' content.

## Working

Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and one full verify (section 8, "For the reviewer").
