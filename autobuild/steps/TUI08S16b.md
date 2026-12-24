# TUI08S16b · The entries of the customer pages move to the shell's registry, when it is in main

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI08S16. Not pre-built (spec section 10).
Requirements: QU08.12, QU08.17, QU08.18. The checks of the gate, each under ten minutes: `pnpm test --project browser apps/client`; `pnpm test packages/server/test/shell packages/server/test/isolation/settings-module.test.ts packages/server/test/billing/procedures.test.ts`; `pnpm bundle:report`; `pnpm test:e2e e2e/plan-and-settings.spec.ts`.

## Gate note

With `Registry: not in main` nothing is changed: no verify, the closing block says `Verify: not run, nothing changed`. Otherwise the gate wants this step's checks, typecheck, lint, check and the report line of one full verify
(up to 50 minutes on a loaded machine), run when the step's own tests pass:

1. `pg_ctlcluster 16 main start; mkdir -p .tmp && rm -f .tmp/TUI08S16b-verify.log && setsid nohup bash -c 's=$(date +%s); pnpm verify > .tmp/TUI08S16b-verify.log 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> .tmp/TUI08S16b-verify.log' >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI08S16b-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/TUI08S16b-verify.log`
3. `exit 0`: the line `Verify: exit 0 in <n> s`. **One other line is accepted**, when the tests ran to their end and every failed case is a time limit of the test runner, in a file that neither this step nor anything it changed touches, and each such file passes 3 of 3 alone (`pnpm test <file>`):
   `Verify: exit 1, time limits under load only: <files, separated by commas>`, with one line in `docs/DECISIONS.md` that names TUI08S16b and the files.
   One addition is allowed, for `packages/ads-wire-tiktok/test/harden/files.test.ts` alone and only when the failing expectation there is the duration ("less than a second") and nothing else: `; files.test.ts: its own time bound of 1 s` at the end of that same line (`none` for the files when it is the only red).
   Any other file or red assertion: repair what this step caused, prove it with the narrow tests, run the verify again; what it did not cause is `STATUS: BLOCKED` with the proof.

**The reviewer** confirms that line from `.tmp/TUI08S16b-verify.log`. A reviewer who changed code runs the full verify the same way (`.tmp/TUI08S16b-review-verify.log`) and writes the `Verify:` line into the review report, where the gate looks for it; one who changed nothing does not repeat it.

**On this machine:** one run at a time of whatever uses the databases, the ports or a browser (tests of `packages/server*` and `packages/db`, `pnpm verify`, `kpi:*`, `pnpm test:e2e`), and never `--only check` or `bundle:report` beside a browser run. While the verify runs, write the report; start nothing heavy.

**The report ends with a fixed block; later steps read only this.** `## Closing block`, then one line each: `Verify: ...` · `Browser time added: <n> s` (as the gate's check prints it) or `none` · `States: <screen>: loading=<test name>; empty=...; error=...; no permission=...; read-only=...` per screen · `Keyboard: <test name>` · `Deviations: ...` · `Plan changes needed: ...` · `For the chain session: ...` (each `none` when there is nothing).

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, no `playwright install`, no other agent, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built. Each default you take: one line in
`docs/DECISIONS.md`. Every `fc.assert` is awaited or returned (with fast-check 5 a floating one cannot fail); the reviewer greps for a floating one, and in `e2e/` for a `page.`, `locator.` or `expect(locator)` without `await`. Report: `autobuild/reports/TUI08S16b.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`.

## Outcome

The three customer pages are entries of the shared shell and a locked module says what it costs; or, when track TUI01's registry is not in the tree yet, the three lines that do it are written down for the chain session and nothing changes.

## Read

- autobuild/SPEC.md: section 6
- First: `grep -rl registerShellEntries packages/server/src`. **Nothing found: write the report** (line `Registry: not in main`, three lines `Line for the shell: ...` with key, place, label key, route, feature, right and order), run the checks and stop.
- Found: docs/HOWTO.md "Add a screen to the shell", packages/server/src/shell/registry.ts, packages/server/test/shell/**, apps/client/src/screens.ts, apps/client/src/views/plan-pages/{entries.ts,parts.tsx}, apps/client/src/router.tsx

## Owns

- the `registerShellEntries` call in packages/server/src/procedures/{billing,limits,settings}.ts, a test of the three entries in packages/server/test/shell/
- apps/client/src/screens/{settings.usage,settings.modules,settings.modules.$module}.tsx (new, a few lines each); this track's settings routes out of router.tsx; `plan-pages/entries.ts`; `module-settings/locked.tsx` removed; their component tests
- docs/DECISIONS.md: lines `- TUI08S16b: ...` at the end; packages/i18n/locales/ar-XB.json only through `pnpm i18n:test-language`

## Do not change

- `apps/client/src/views/shell.tsx`, `packages/server/src/shell/**`, any other line of the server, the behaviour of the pages.
- What the step's `protect` list holds: the frozen contract tests and `docs/contracts`, migrations, `docs/design`, `docs/plan`, the checks and the configurations of the test runners, the shared shell and tokens, `autobuild/` except your report.

## Interfaces

- **`/billing` stays in router.tsx**; only its entry is registered (`place: 'user'`, feature `core`, right `'billingUser'`). Under `screens/` the page would follow the entry's right and be closed to ordinary members, and a workspace locked for non-payment has no `me.shell` at all.
- Usage: `place: 'settings'`, `manageMembers`, `core`. Module settings: `place: 'settings'`, `customize`, `settings.module`, `soldApart: { aboutKey }`; its lock, what it does and what it costs then come from TUI01's `/module/<key>`. `settings.modules.$module.tsx` exports `entry` with the key of the list's entry.

## Done when

- the line `Registry: moved` or `Registry: not in main` stands in the report, and what follows from it
- moved: a test in packages/server/test/shell: each entry with its right, without it, with the feature off (module settings locked for a holder of `customize`), and for a second tenant whose features differ
- moved: component tests: an ordinary member opens `/billing`; a locked workspace opens `/billing`; `/settings/modules/shell` follows the entry's right
- moved: `e2e/plan-and-settings.spec.ts` passes with at most the links changed, no scan dropped, and still at most 30 s by its printed steps; first load at most main's own at the merged commit plus 2 kB (`autobuild/specs/TUI08/first-load.json`), never above 350

## Out of scope

- A new page, a new right, the look of the menu.
