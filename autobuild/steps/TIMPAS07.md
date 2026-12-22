# TIMPAS07 · Independent review: the attacker who controls the file

Needs from TIMPK: `proposePlan`, here since TIMPAS03; its input `types` since TIMPAS03B, unless that step used its fallback (`Input of TIMPK:` in its report). After this step the hardened package is merged (below).

## Outcome

You did not see this being built. You are the attacker: you write the file a customer will import, every cell, header, table name and option. You try to
change what is written, to reach another tenant's data, to leave the proposal, or to spend the customer's credit. What you find is repaired with a case each. (Q40.61 to Q40.64)

## Read

- autobuild/SPEC.md Q40.61 to Q40.65 and "Independent review"; docs/design/part-40.md M2 to M4 and section 10; docs/REQUIREMENTS.md section 12
- packages/server/src/intake/ai-map.ts, ai-map-open.ts, ai-map-types.ts, ai-map-request.ts, ai-map-answer.ts: every line, before any test and before the reports
- packages/server/src/adapters/model.ts from `AskModelInput` to `runTurn`; packages/intake/src/propose.ts and plan.ts
- only afterwards: `grep -hE '^(- )?(Deviations|Risk|Case findings|For TIMPK):' -A4 autobuild/reports/TIMPAS0*.md`

## Owns

- packages/server/src/intake/ai-map*.ts, packages/server/test/intake/ai-map-attack.test.ts (new), new files in packages/server/test/ai-eval/cases/intake-map/; docs/DECISIONS.md

## Do not change

- `packages/intake/**` (track TIMPK's; never a stand-in for it either), `packages/server/src/adapters/model.ts`,
  `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure or screen.
- **Do not open packages/intake/test/fixtures/held-out/** or **fixtures/fresh/**, nor print a cell, header, id or miss of them, and change nothing for a figure of theirs.
- Existing tests, cases and checks: new tests go into the new file, new cases into new files; the gate refuses a removed or changed line in the old ones. If one is wrong, say so under `Test findings:`; your
  reviewer decides, and names each line they correct under `Tests corrected:` in the review report.

## The attacks to try

Each becomes a test, a case, or a line under `Probed:` with what happened.
1. **Leaving the block**: every spelling of a marker, JSON tricks, `\u003c` already in the cell, other alphabets' look-alikes, 100,000-character cells, control and direction signs, a header that is our closing sentence, a target label by a colleague with fewer rights.
2. **What is sent**: with `samples: 'none'` look for any cell in the request: choice maps, new options, boolean lists, currency, constants, a reference's values, examples inside profiles, the plan, error texts, what was cut. Two files that differ only in their cells must give the same bytes; only options' labels of `targets` may equal a cell. With `examples`: more than 5, longer than 80, whole rows. The same after `goOn`.
3. **What comes back**: play a model that obeys the file. Unknown tables, columns, targets; a hidden field's key against a nonsense key (same answer?); a read-only field; settled columns by every route (a table renamed, listed twice, the type answered for a table that has one, a date question on another column);
   `match`, `sourceId`, a constant; new types and fields when not allowed; options never shown; text of the model in the plan, in `dropped`, in a log.
4. **`goOn`** made up by a caller: another file's plan, tables that are not there, a plan with errors, a field hidden since, `from` of −1, NaN or beyond the last column, a list that never ends; a stored `stillToAsk` that is no list, `null`, huge, with a forged `done`, a table named twice, `__proto__`. Does any of it start the asking anew, or change what a person or profile settled? Does a cell or header get into the list?
5. **Tenant, rights, route**: another tenant's features, limits, credit or counters; the route to the EU overridden; the model asked with the feature off, without credit, by the stand-in in production.
6. **Cost and time**: a file that makes the caller call without end, more than one turn a call, a turn over 20 s, usage that is not counted, a slow merge (50 tables, 500 columns, an answer of 10,000 items), patterns whose time grows faster than the text.
7. **Prototype names** as table, column, key, option, value; repeated names that differ in case or in Unicode form.
8. **Wrong without a word**: an answer that is allowed but harmful, for example two columns swapped, a rules' new field turned into a wrong field, a date pattern turned round, a currency exchanged. What may the person see of it (`taken`)? If nothing tells them, write it under `For TIMPS1:`.

**The merge.** This step is of kind `integrate`: after its review the run stops until the orchestrator goes on. Write this into the report, word for word:
```
Plan changes needed:
- before TIMPAS08: merge origin/claude/final-build-timpk (TIMPKS10 done, better the finished track; without its run files), then `node autobuild/ab.mjs next`. If TIMPKS10 is not done: `node autobuild/ab.mjs pause`.
```
Add under it any later brief that no longer matches the code.

A finding with its severity (critical, high, medium, low), the attack in one line, the file and line, the repair and its test. A critical or high one is repaired here. What you leave is listed under `Left for TIMPAS08:`.

**FABLE_OWED.** This review would run on Fable; no step of this plan does, so it runs on opus at high. You may not write autobuild/FABLE_OWED.md. Put into the report, on one line, for the orchestrator to add there:
`FABLE_OWED: | TIMPA | TIMPAS07 | independent review of the request, the answer, the merge and the call of intake.map as an attacker who controls the file (done on Opus at high) | git log --oneline --grep '^TIMPAS0[1-7]' |`

## Working on this machine

- Run `pg_ctlcluster 16 main start` and then `pnpm db:setup` before any test or verify.
- **Speed.** Run independent narrow checks at the same time in one shell call (`a & b & wait`, each with its own log and exit
  code), as long as they do not share a database or port: typecheck, lint and one test file without a database go together.
  A new measuring script takes about a minute at most. This never means leaving out a check.
- Print this step's checks (never edit autobuild/plan.json); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPAS07').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass. It takes 20 to 25 minutes and the gate does not run it for this step:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpas07-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpas07-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile.
  Keep the log: the gate reads its last line. Only when that is `exit 0`, write `Verify: exit 0` on a line of its own in the report. A failing test of this
  track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under
  `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPAS07.md`. Decisions go at the very end of docs/DECISIONS.md under
  `## Final build, track TIMPA` (add the heading if it is missing), one line each, starting `- TIMPAS07:`.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks. The next
  builder's full verify covers what you leave.
- Reviewer: you are the second pair of eyes on an attack, not a proof-reader. Try three attacks that are not in the report.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `ai-map-attack.test.ts` passes with at least 24 tests, titles starting `attack 1:` to `attack 8:`, each number at least twice
- `pnpm test packages/server/test/intake packages/server/test/ai-eval` passes and `node tools/kpi/intake-map.mjs --print --gate` exits 0
- the report has `Verdict:`, `Findings:` ("none" if none), `Probed:`, `Test findings:`, `Left for TIMPAS08:`, `For TIMPS1:`, `Plan changes needed:` with the line on the merge, and the `FABLE_OWED:` line

## Out of scope

- The package's own faults: list them under `For TIMPK:`. New abilities of the call.
