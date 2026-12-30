# TUP3S07 · Hardening, and the independent review of the whole track

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md`, difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and looks for the line `Verify:` in the exact form below. **You run no whole run.** TUP3S08 runs `pnpm verify` for this step too. Your report has the line `Verify: shared run of TUP3S08, not run yet`, exactly so: never write that it passed.

Machine: 4 CPUs, 15 GB. Slow commands that do not depend on each other run at the same time, at most two or three: put all named test files with a database into one `pnpm test` call (vitest shares them out safely) and run lint or tests without a database beside it. Never **start** two commands at the same moment that run `tools/db/ensure.mjs` (`pnpm db:setup`, `pnpm test`, every `tools/verify.mjs --only ...`, `tools/kpi/*`): start the next once the first prints its own output. Nothing at all runs beside a full verify. No limit is raised; no test or check is removed, skipped, retried or loosened. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and measures work (statements, rows, calls), not time, wherever it can.
Report (`autobuild/reports/TUP3S07.md`, the form of `autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, with no bullet and no bold, the content on the same line. `Rule 14:` says what was looked for and reused (RULES.md rules 14 and 15). No private detail, account name or model name in reports, code or documents. No process you started runs when you finish; you never commit or push.

## Outcome

The track is attacked once more as a whole and repaired. Then an agent that saw nothing of it reviews the whole range: own pages change who may see what. Documents, readings and the whole runs are TUP3S08's, on the source this step's review leaves.

The orchestrator merged `origin/main` into the branch before this step (`git merge-base --is-ancestor origin/main HEAD`; if not, say so under `For the chain session:` and go on; do not merge yourself).

## Read

- the code of the track: `git diff origin/main...HEAD --stat -- packages apps tools e2e`, then those files
- docs/design/part-47.md section 9; packages/server/test/personal/attacks.test.ts; autobuild/SPEC.md, "Independent review"
- of the earlier reports only what they left open: `grep -nE -A6 '^(Deviations:|Skipped:|Repaired from|For the chain session:)' autobuild/reports/TUP3S0[1-6].md; grep -niE 'open|not repaired|must|should' autobuild/reports/TUP3S0[1-6].review.md`

## Owns

- repairs in the files the track made or changed, each with a case that was red before; packages/server/test/personal/pages-attacks.test.ts (new)
- a new migration only when a repair needs one: 4731 to 4739, additive; every migration that exists stays as it is
- autobuild/FABLE_OWED.md: one row. **This is the named exception to builder rule 11 of RULES.md** (nothing else under autobuild/ but your report and kpi.json)
- docs/DECISIONS.md (`- TUP3S07:`); autobuild/kpi.json and docs/KPI_LOG.md as the measures write them

## Work

1. **Attacks** (titles start `own pages attack`): cases 1, 2, 13 and 16 of design section 9 against all five procedures, and what the parts cannot see alone: ids in capitals; a page id of A in B's `config.resolved`; a tree with `__proto__`, 10,000 nodes, a depth of 1,500; a page of numbers like `1e+300`; a title of control and direction characters; 40 `create` at once with 40 commands (30 pages); `update` against `remove`; `create` and `update({ position })` against `forgetPersonal` (no page without its mark, no deadlock); feature, setting and stop off between saving and opening; a left member who comes back; nothing of a page in any log line, audit row, event or error; the open points of the six reviews. Line `Attacks:` with the count and what was found.
2. **The export once more** (chain session's order): the archive names `tenant.personal_pages` in `leftOut` and holds nothing of a page; deletion, restore and forgetting reach the table (the tests of TUP3S02's line `Reached by:`, run by name); C47-7 stands in docs/OPEN_QUESTIONS.md as what is built. Line `Export:`.
3. **The row in autobuild/FABLE_OWED.md**: `| TUP3 | TUP3S07 | independent review (section 12, permissions) of the whole track: nothing answered without trimScreen, a page that saves, acts and opens nothing, attack cases 1, 2, 13 and 16; done on Opus at high effort | <the commits of the track, first and last> |`.
4. **Readings of the repaired source**, one after another, nothing beside them: `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/kpi/personal.mjs --only KUP10 --gate`. K1's suite has a limit of 240 s that `main` itself passes at times: write the number, never raise it.

Finding `TUP5-F6` (autobuild/FINDINGS.md: `markPersonal` never clears `gone_since`; low) belongs to TUP1, whose repair would change `packages/db/src/personal.ts`. Do not repair it here; what the case of the returning member shows goes under `For the chain session:`.
`For the chain session:` holds besides: C47-7 by its number and that TUP2's `personalData.export` is the other way to give a person their pages; whether TUP1 or TUP2 is in `main` and what the second to land joins (the menu, the group `personal` in contract, procedures, rules and isolation inputs); for TAS11 and TUP4 the final names and the code `pages` `too_many`.

## Done when

- `pnpm test packages/server/test/personal packages/db/test/personal-pages-table.test.ts packages/db/test/tenant-tables.test.ts packages/runtime/test/personal packages/runtime/test/nav apps/client/test/own-page.test.tsx apps/client/test/shell-personal.test.tsx packages/api-contract/test/contract.test.ts` passes, `own pages attack` with at least 14 cases
- K1, K2 and KUP10 pass with `--gate`; the output is in the report
- `git diff --name-status HEAD -- packages/db/migrations` shows new files 4731 to 4739 or nothing
- typecheck, then lint, then check pass
- the row in autobuild/FABLE_OWED.md is there; the report has `Rule 14:`, `Attacks:`, `Export:`, `For the chain session:` and `Verify: shared run of TUP3S08, not run yet`

## For the reviewer: the independent review (docs/REQUIREMENTS.md section 12)

You have not seen this track. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run.** Read the **whole range**, `git diff origin/main...HEAD`, every product file whole, not this step alone; form your own list of attacks before you read the reports. The merge waits for your verdict.
- Nothing of a stored page is answered without `trimScreen` on the caller's own context, by any procedure, the start of the app, an export, a restore, a log, an error or the assistant. Every statement goes by the session's user. `markPersonal` is the first write of every change; page rows are locked in one order.
- A page cannot save, act or open what the user may not; the browser's part cannot be talked into it by a planted answer or a text.
- Attack cases 1, 2, 13 and 16 with inputs of your own. What does a colleague, an admin with every grant, a support session, a preview, an API key learn? Not even a count.
- Give an explicit verdict on two decisions of the track: the version in a removal's audit entry, and own pages out of the export with C47-7 open. Is the assistant asked every time for `create`, `update` and `remove`?
- Plant at least four faults (`cutOwnPage` bypassed; `ownRows` by tenant alone; the mark set last; the feature check of the menu gone) and one of your own; each must turn a named test red. Put the code back.
- Run the named tests; typecheck, lint, check, K1, K2 only when you changed a file they cover: the gate runs them all after you. Repair small findings with a case each; a larger one goes back with its case.
`autobuild/reports/TUP3S07.review.md` has the lines `Ran:`, `Planted:`, `Callers:`, `Read:` (each with its content on the line), then every finding with its severity, then `Verdict: approve` or `Verdict:` with what must change first.

## Out of scope

- New behaviour, an editor, sharing, the documents (TUP3S08), `main`'s merge, the pull request.
