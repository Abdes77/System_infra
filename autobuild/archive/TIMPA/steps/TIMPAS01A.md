# TIMPAS01A · What exists; the task, the feature key, the dependency line

Needs from TIMPK: nothing unbuilt.

## This step replaces TIMPAS01

TIMPAS01 was built and passed a full `pnpm verify`, but its plan protected
`packages/api-contract/test/contract.test.ts`, which pins the list of feature keys and has to grow
with every new key. That was a fault of the plan. The finished work is in
`autobuild/failed/TIMPAS01.patch`: read it, apply it with `git apply --3way --exclude='autobuild/*'`
(then `git reset -q` so nothing stays staged), and check it against this brief instead of building
it again. Then:

- in `packages/api-contract/test/contract.test.ts` (yours in this step, nothing else in that
  package) add `'intake.ai',` as the last entry after `'ai.builder',` and name the key at the end
  of the title: `then the builder help key ai.builder, then the intake AI key intake.ai, re-exported
  unchanged from @erp/config`. If `main` added keys meanwhile, `intake.ai` stays last;
- write the decision lines and the report under the id TIMPAS01A. The old report's text is
  in the patch or in git (`autobuild/reports/TIMPAS01.md`) and may be reused where it still holds;
- run the full `pnpm verify` once more on the final tree: the old log had another tree.

## Outcome

`intake.map` is an AI task with a settings row, `intake.ai` a feature key that starts off, and `packages/server` may import
`@erp/intake`. The report names, for each thing the track needs, the code that is used for it. (Q40.60, builder rule 14)

## Read

- autobuild/SPEC.md: "Where the track starts", Q40.60; docs/HOWTO.md: "Add an AI task", "Add a feature key"
- packages/server/src/ai/tasks.ts, packages/server/test/ai/tasks.test.ts, tools/checks/ai-tasks.mjs
- the last entries of packages/config/src/features.ts; .dependency-cruiser.cjs (`folders`, `allowed['packages/server']`,
  the lines on `packages/intake`); packages/intake/src/index.ts, packages/intake/package.json

## Owns

- packages/server/src/ai/tasks.ts (one name, one row), packages/server/test/ai/tasks.test.ts
- packages/config/src/features.ts (one entry at the end)
- .dependency-cruiser.cjs (one entry), packages/server/package.json (one line), pnpm-lock.yaml (by `pnpm install` only)
- packages/server/test/intake/ai-map-wiring.test.ts (new), docs/DECISIONS.md (added lines)

## Do not change

- `packages/intake/**` (track TIMPK's; never a stand-in for it either), `packages/server/src/adapters/model.ts`,
  `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure or screen.
- Every other line of the shared files: other branches change them too (list below), so add, never reorder or reformat.

## Interfaces

- `AI_TASKS` gets `'intake.map'` at the end; its row is `{ model: 'default', effort: 'high', maxOutputTokens: 8192 }`: the answer
  names up to 12 columns with their transforms, and thinking counts in the same limit (the adapter caps at 16,000).
  `tasks.test.ts` pins the list and is **not** a frozen contract test: add the new name to it and a test for the new row; loosen nothing.
- Feature key `intake.ai`: "Let AI propose what the rules leave open when a file is mapped; off unless granted". No plan gets it.
- `allowed['packages/server']` gets `T('intake')`; package.json gets `"@erp/intake": "workspace:*"` in the middle of the list, so that no other line changes; then `pnpm install`. Track TIMPS1 adds the same
  line later; one stays at the merge. `pnpm install --frozen-lockfile` must then leave the tree as it is.
- `ai-map-wiring.test.ts`: the server resolves `@erp/intake` (call `loadDictionary(['en'])`), `intake.ai` is a feature key, and
  `taskSettings('intake.map')` gives the row.
- As far as was found, no frozen test pins the list of AI tasks or feature keys. Check once more
  (`grep -rnE "builder\.propose|FEATURE_KEYS|FEATURES" docs/contracts packages/*/test/contract`). If one does pin it: the change needs a
  docs/DECISIONS.md line with the clause and the reason, and your reviewer states under `Frozen:` that they reviewed it independently.
- The spec says the evaluation's folders allow no dot. In the code `cases/builder.propose` has one, because `caseFolder` in
  packages/server/test/ai-eval/case.ts names it; `workflow.step` has `cases/workflow-step`. TIMPAS05 adds the line for
  `intake.map` (`cases/intake-map`). Until TIMPAS06, `pnpm ai:eval --task intake.map` ends with an error; that is expected.

**Copy this list into the report, word for word, under `Shared files:`**

```
Remote branches that change shared AI files and are not in main (read with git, 22 December 2026, 11:30 UTC, against main 1071cf86):
- packages/server/src/ai/tasks.ts: claude/final-build-tadw (chain E) only.
- packages/server/src/adapters/model.ts: claude/final-build-t13d (chain B) only.
- tools/ai-eval, packages/server/test/ai-eval: none.
- .dependency-cruiser.cjs: tadb, tadf, tadg, tadk, tadl, tadt, tadw (chain E); timpk, timpr, timpu1 (chain D).
T13E and T13F are in main. The clone is shallow: about 45 older branches have no merge base here and could not be compared; all but claude/final-build-tab1 have their run archived in main.
```

**Under `Exists:`** one line per need, with the file and what is used. Confirm each in the code and correct what is wrong:

| Need | Expected to be used |
| --- | --- |
| Column kinds, header match, type ranking, plan check | `detectColumns`, `matchHeaders`, `rankTypes`, `planSchema`, `planIssues`, `OpenItem` of `@erp/intake` |
| One structured model turn | `askModel` with `output`, `maxRetries: 0`, `timeoutMs` (adapters/model.ts) |
| Settings of a task, route | `taskSettings` (ai/tasks.ts), `routeOf` (ai/route.ts), `textModelReady` (adapters/model.ts) |
| Usage | `countModelUsage` (ai/usage.ts), `UsageCounters`, `writeUsage`, `defaultUsageWriter` (usage.ts), `noteLocalUsage` (limits/quota.ts) |
| Credit and daily allowance | `quotaRefusal(…, 'ai.tokens_month')` (limits/quota.ts), `countDaily`, `DEFAULT_DAILY_REQUESTS` (ai-limit.ts) |
| Features, limits, billing stage of a tenant | `runtimeReader()` (middleware/tenant-state.ts) |
| Replaceable seams for tests | `aiStepHooks` (workflows/ai-step.ts), `inboxModelHooks` (inbox/ai/model.ts) |
| Text as data, cutting | `aiStepUser` (workflows/ai-step.ts), `neutral` and `cut` (knowledge/model.ts, private), `ANSWER_MAX_CHARS` (ai/builder-help.ts) |
| Own time bound | `bounded` (knowledge/extract.ts, private) |
| Stand-in | `setMockFixtures`, `MockStep.object` (adapters/model.ts) |
| Evaluation, cost | `packages/server/test/ai-eval/{case,runner,checks,cli}.ts`, `costOf` (ai/prices.ts) |
| Tables with known answers, scoring | `packages/intake/test/fixtures`, `test/score.ts` |

## Working on this machine

- Run `pg_ctlcluster 16 main start` and then `pnpm db:setup` before any test or verify.
- **Speed.** Run independent narrow checks at the same time in one shell call (`a & b & wait`, each with its own log and exit
  code), as long as they do not share a database or port: typecheck, lint and one test file without a database go together.
  A new measuring script takes about a minute at most. This never means leaving out a check.
- Print this step's checks (never edit autobuild/plan.json); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPAS01A').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass. It takes 20 to 25 minutes and the gate does not run it for this step:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpas01a-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpas01a-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile.
  Keep the log: the gate reads its last line. Only when that is `exit 0`, write `Verify: exit 0` on a line of its own in the report. A failing test of this
  track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under
  `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPAS01A.md`. Decisions go at the very end of docs/DECISIONS.md under
  `## Final build, track TIMPA` (add the heading if it is missing), one line each, starting `- TIMPAS01A:`.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks. The next
  builder's full verify covers what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `pnpm test packages/server/test/ai/tasks.test.ts packages/server/test/intake/ai-map-wiring.test.ts` passes
- `pnpm install --frozen-lockfile` exits 0 and leaves the tree as it is
- the diff of the shared files holds added lines only (the gate counts them); the one changed line is the list `AI_TASKS` itself
- the report has `Exists:` with every row of the table, `Shared files:` with the list, and `Frozen:`

## Out of scope

- The request, the answer, the call, the evaluation (TIMPAS02 to TIMPAS06). Giving the key to a plan.
