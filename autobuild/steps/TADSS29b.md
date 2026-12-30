# TADSS29b · KAD3: killed processes

- Mark: needs TADK and TADH. Exactly: as TADSS29a. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the
  specs") first; the merged code wins over this brief.
- Requirements: Q41.1192. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1192`

## Outcome

1,000 runs in which a process is killed at a random point end with nothing created twice, applied twice or lost.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- tools/kpi/ads-server.mjs (TADSS29a)
- packages/server/test/advertising/changes/kill-points.test.ts, kill-child.ts

## Owns

- tools/kpi/ads-server.mjs, ads-server-run.ts
- any file of the track, to mend a defect
- packages/server/test/advertising/histories/ (kept cases)

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `--only KAD3`: the seven points of Q41.1192, chosen by seed, two workers in a quarter of the runs, all five platforms, all action
  kinds; then the jobs run to the end.
- Compare the journal with the simulator's truth: created twice, applied twice, lost, a change whose end differs. Each must be 0;
  the points and kinds are counted and must all occur.
- A planted fault (`no_read_back`) must be found.
- The kinds include `open_group` and `start` at LinkedIn, and creates of many requests.

**Replan of 25 December 2026** (it wins over the lines above):

- A second cap and a second start of one day are among the kinds.

## Done when

- `node tools/kpi/ads-server.mjs --only KAD3 --gate`: 0 in 1,000, seed and counts printed
- the planted fault is found
- no child process or database is left (`ps`, `psql -l`)
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/kill-points.test.ts` passes, and so do the
  other commands of the plan for this step: `node autobuild/steps/tads-checks.mjs proof KAD3`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS29b` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Review

By an agent that did not see the work, on Opus at high effort. Kill it by hand ten times where you think it hurts. A reviewer does
not run the full `pnpm verify` (contract section 1).

**On `opus`/`high`; owed on Fable when code changed** (contract section 2). The review report has the line `Fable owed:`: `none`, or, when
the step changed product code below limits/, changes/, core/, watch/, sync/, accounts/ or plans/, the names of these files and this line at
the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS29b | second look at the proof KAD3 (independent review done on Opus at high) | `git log --oneline --grep '^TADSS29b'` |
```
