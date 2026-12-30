# TUP3S01 · Placing: own pages behind the role's menu

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md`, difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and looks for the line `Verify:` in the exact form below. **You run no whole run.** TUP3S02 runs `pnpm verify` for this step too. Your report has the line `Verify: shared run of TUP3S02, not run yet`, exactly so: never write that it passed.

Machine: 4 CPUs, 15 GB. Slow commands that do not depend on each other run at the same time, at most two or three: put all named test files with a database into one `pnpm test` call (vitest shares them out safely) and run lint or tests without a database beside it. Never **start** two commands at the same moment that run `tools/db/ensure.mjs` (`pnpm db:setup`, `pnpm test`, every `tools/verify.mjs --only ...`, `tools/kpi/*`): start the next once the first prints its own output. Nothing at all runs beside a full verify. No limit is raised; no test or check is removed, skipped, retried or loosened. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and measures work (statements, rows, calls), not time, wherever it can.
Report (`autobuild/reports/TUP3S01.md`, the form of `autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, with no bullet and no bold, the content on the same line. `Rule 14:` says what was looked for and reused (RULES.md rules 14 and 15). No private detail, account name or model name in reports, code or documents. No process you started runs when you finish; you never commit or push.

## Outcome

One pure function puts a user's own pages behind the menu their role gives them, in the user's order, and the runtime's shell uses it for the pages it is given. Nobody gives it any yet (TUP3S05 does), so nothing changes on the screen. It works without track TUP1, which is built at the same time and lets a user arrange the menu.

## Read

- autobuild/SPEC.md: Q47.306 and "Rules that hold for every step"
- packages/runtime/src/nav/menu.ts (`menuOf`), packages/runtime/src/nav/toNav.ts, packages/runtime/src/nav/RuntimeShell.tsx, packages/runtime/src/render/location.ts (`pageHref`, `pageIdOf`)
- packages/ui/src/layout/app-shell.tsx lines 60 to 85 (`NavItem`, `NavGroup`); packages/runtime/src/index.ts
- packages/runtime/test/nav/menu.test.ts lines 1 to 110, packages/runtime/test/nav/shell.test.tsx

## Owns

- packages/runtime/src/personal/pages.ts and packages/runtime/test/personal/pages.test.ts (new; TUP1 adds `usePersonal.ts` beside it)
- packages/runtime/src/index.ts: one export line
- packages/runtime/src/nav/RuntimeShell.tsx: single lines only (TUP1 changes the file at the same time); cases in packages/runtime/test/nav/shell.test.tsx

## Interfaces (final: TUP3S05, TUP1 and TAS11 rely on them)

```ts
/** An own page as `config.resolved` names it (`personal.pages`). */
export interface OwnPageEntry { id: string; title: string; position: number }
/** `/my/<id>` */
export function ownPageHref(id: string): string;
/** The id of an address of an own page (with or without a slash behind it), else null. */
export function ownPageIdOf(pathname: string): string | null;
/** `groups` with the own pages behind everything of the group `main`. */
export function withOwnPages(groups: NavGroup[], pages: readonly OwnPageEntry[] | undefined, pathname: string): NavGroup[];
```

- Order: by `position`, then by `id`. One entry a page: `key` the page's id, `label` its title as plain text, `href` its address, `active` when `pathname` is that address. No icon, no badge, no child.
- They stand behind the last entry of the group `main`: behind the company's items and the modules; the group `admin` stays behind `main`. Without a group `main` one is made in front.
- No pages (absent or empty): **the very same `groups` object** is answered. The input is never changed. No other entry gets or loses anything, `active` included. A page whose id is already the key of an entry is left out.
- An own page's id never enters `config`, `openablePages` or `pageHref`: these stay the role's app.
- **RuntimeShell:** a prop `ownPages?: readonly OwnPageEntry[]`; the menu it draws is `withOwnPages(<the menu of today>, ownPages, pathname)`; `openInApp` also takes an address with `ownPageIdOf(path) !== null` into the app, but only for one of `ownPages`.
- **`withOwnPages` is the fallback for an app whose user cannot arrange the menu.** Once TUP1's `applyPersonalNav` (`packages/config/src/personal/`) draws the menu it is not called for it: own entries then take `ownPageHref` (`/my/<id>`, never `/p/<id>`), and a page the user hid stays hidden, which this function could not know. Write that in its comment. Whichever of TUP1 and TUP3 lands second joins the two, with those two cases. If `applyPersonalNav` is there already, say so under `Deviations:`.

Tests, titles start `own pages`: none, absent; order, equal positions; behind modules and before `admin`; no `main`; active, active with a slash behind, `/my/<id>/x` is no own page; a title in Arabic letters and one that looks like markup or a translation key stays that text; 30 pages; the input frozen deep; an id already there; twice applied gives the same. In shell.test.tsx: the prop absent draws what is drawn today; an entry opens in the app without loading the document; an address `/my/<id>` that is no given page is not taken into the app.

## Done when

- `pnpm test packages/runtime/test/personal/pages.test.ts packages/runtime/test/nav/menu.test.ts packages/runtime/test/nav/shell.test.tsx` passes with at least 15 cases whose title starts `own pages`
- `git diff packages/runtime/src/nav/RuntimeShell.tsx` is in the report: single lines
- `node tools/verify.mjs --only typecheck`, then `--only lint`, then `--only check` pass
- the report has the lines `Rule 14:` and `Verify: shared run of TUP3S02, not run yet`

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run.** A review that ran nothing is done again. (1) Run the step's named tests, together where the gate note allows it. (2) Plant the faults below and one of your own in the code, one at a time; a test must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) Repair what you find when it is small, with a test; run typecheck, lint, check, K1 or K2 only when you changed a file they cover (the gate runs them all after you anyway). (5) `autobuild/reports/TUP3S01.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`; then each finding with its severity and what you changed, or what must change first.
Faults: the pages in front of the modules; the sort by title; a new array for no pages; the entry of the role dropped for an own page of the same key; `active` by `startsWith`; `openInApp` without the own addresses.

## Out of scope

- packages/runtime/src/nav/menu.ts and toNav.ts, apps/client, the server; hiding or placing (TUP1); a screen.
