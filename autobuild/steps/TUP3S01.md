# TUP3S01 · Placing: own pages behind the role's menu

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md`, difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and looks in your report for a line that begins `Verify: exit 0`. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then detached, in one command: `mkdir -p .tmp && rm -f .tmp/TUP3S01-verify.log && setsid nohup bash -c 's=$SECONDS; pnpm verify > .tmp/TUP3S01-verify.log 2>&1; echo "VERIFY-END exit $? in $((SECONDS-s)) s" >> .tmp/TUP3S01-verify.log' >/dev/null 2>&1 &`
2. Do not wait in the foreground. Start one command in the background that ends when the run does: `until grep -q '^VERIFY-END' .tmp/TUP3S01-verify.log; do sleep 20; done; tail -n 1 .tmp/TUP3S01-verify.log`, and read the log once, when it has ended (40 to 90 minutes).
3. `exit 0`: write the line `Verify: exit 0 in <n> s` with its `<n>`. Else find the failing test, repair what this track caused and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the verify once more; red again: `STATUS: BLOCKED` with both logs. Never close over a failing test.

What may stand in for your run, only when the orchestrator says so: GitHub's run on the track's one draft pull request, every job green on the pushed head (`Verify: exit 0 (GitHub run <id>, head <sha>, every job green)`), or one run shared by steps that change different files, on the commit that holds them all (`Verify: exit 0 (shared run with <step>, commit <sha>, <n> s)`).

Machine: 4 CPUs, 15 GB. Split slow commands that do not depend on each other into two or three parts at once, but never **start** two commands at the same moment that make the databases (`pnpm db:setup`, every `tools/verify.mjs --only ...`, tests with a database, `tools/kpi/*`): both create them and one fails. Run typecheck, then start the next once the first prints its own output. Nothing at all runs beside a full verify. No limit is raised; no test or check is removed, skipped, retried or loosened. Tests are named by file. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and measures work (statements, rows, calls), not time, wherever it can.
Report (`autobuild/reports/TUP3S01.md`, the form of `autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, with no bullet and no bold. `Rule 14:` says what was looked for and reused (RULES.md rules 14 and 15). No private detail, account name or model name in reports, code or documents. No process you started runs when you finish; you never commit or push.

## Outcome

One pure function puts a user's own pages behind the menu their role gives them, in the user's order. Nobody calls it yet (TUP3S05 does). It works without track TUP1, which is built at the same time and lets a user arrange the menu.

## Read

- autobuild/SPEC.md: Q47.306 and "Rules that hold for every step"
- packages/runtime/src/nav/menu.ts (`menuOf`: the groups it answers), packages/runtime/src/nav/toNav.ts, packages/runtime/src/render/location.ts (`pageHref`, `pageIdOf`)
- packages/ui: the types `NavGroup` and `NavItem` (`grep -rn "interface NavItem\|interface NavGroup" packages/ui/src`)
- packages/runtime/test/nav/menu.test.ts lines 1 to 110 (how a menu is written down as lines); packages/runtime/src/index.ts

## Owns

- packages/runtime/src/personal/pages.ts and packages/runtime/test/personal/pages.test.ts (new; the folders are new, TUP1 adds `usePersonal.ts` beside it)
- packages/runtime/src/index.ts: one export line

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
- No pages (absent or empty): **the very same `groups` object** is answered. The input is never changed. No other entry gets or loses anything, `active` included. A page whose id is already the key of an entry is left out (the entry stays: so nothing is drawn twice once TUP1 has placed a page).
- An own page's id never enters `config`, `openablePages` or `pageHref`: these stay the role's app.
- When TUP1 is in `main` (`packages/config/src/personal/` has `applyPersonalNav`): do not build on it here; write under `Deviations:` that it is there. TUP3S05 joins the two.

Tests, titles start `own pages`: none, absent; order, equal positions; behind modules and before `admin`; no `main`; active, active with a slash behind, `/my/<id>/x` is no own page; a title in Arabic letters and one that looks like markup or a translation key stays that text; 30 pages; the input frozen deep; an id already there; twice applied gives the same.

## Done when

- `pnpm test packages/runtime/test/personal/pages.test.ts packages/runtime/test/nav/menu.test.ts` passes with at least 12 cases whose title starts `own pages`
- `node tools/verify.mjs --only typecheck`, then `--only lint`, then `--only check` pass
- the report has the lines `Rule 14:` and `Verify:` (gate note)

## For the reviewer

You did not see the work. A review that ran nothing is done again. (1) Run the commands under "Done when", except the full verify: a reviewer never runs a whole run. (2) Plant the faults below and one of your own in the code, one at a time; a test must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) `autobuild/reports/TUP3S01.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`. (5) Repair what you find when it is small, run the named tests of what you touched, and say so; else first line of the verdict: what must change.
Faults: the pages in front of the modules; the sort by title; a new array for no pages; the entry of the role dropped for an own page of the same key; `active` by `startsWith`.

## Out of scope

- Any edit of packages/runtime/src/nav, apps/client, the server; hiding or placing (TUP1); a screen.
