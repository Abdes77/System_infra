# TADSS18c · First whole

- Mark: needs TADK and TADH. Exactly: everything before it. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ
  from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1198. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1198`

## Outcome

The smallest useful whole runs on every simulated platform: connect, budget, start, a plan with two campaigns, launch, 40 days of
spending, a stop, and a report that equals the truth.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- the lines `Provides:` and `Deviations:` of all reports since TADSS01 (one `grep`)
- docs/ARCHITECTURE.md, "Advertising: the server core"
- packages/server/test/advertising/sim/world.ts

## Owns

- packages/server/test/advertising/first-whole.test.ts
- any file of the track, to mend a seam at its cause
- docs/ARCHITECTURE.md: the pipeline, step by step

## Do not change

- Briefs and plan: `Plan changes needed:`.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Moved behind the switch, the stops and the figures it needs (the spec had it at TADSS18).
- One managed tenant per platform with a fake port and one connected; 40 simulated days through the jobs, with a month's end in
  them, late figures and three lost answers. The limits and funds hold in the simulator's truth at every midnight; the report equals
  it for settled days to the last minor unit.
- Read every `for update` again and compare with the lock order in docs/ARCHITECTURE.md.

**From the finished steps (23 December 2026, chain C):**

- (on line 36) locks.test.ts compares every path with the order. Add the paths that have no case yet, and read those that lock through a port. (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- The 40 days have a share of spending served in Austria (the trait of TADSS08a). Then: the customer's money is booked to the last minor
  unit without any fee, the platform's `billed` never passes the money received while the cap is in force, and staff see the difference
  as our cost.

## Done when

- `billed` of the simulated platform at every midnight against the money received; the ledger of the fake port has no fee
- `first-whole.test.ts` passes for all five platforms within the 5 s of a test (split by platform)
- `T` passes
- `node autobuild/steps/tads-checks.mjs attacks` prints what is not yet run, and the report says by which step
- the report has `Plan changes needed:`
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/first-whole.test.ts packages/server/test/advertising`
  passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS18c` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`, `Plan changes needed:`

## Out of scope

- The watchdog, the breaker, procedures.

## Review

By an agent that did not see the work, on Opus at high effort. Read the pipeline from launch to report as one piece, and every seam
the step mended. A reviewer does not run the full `pnpm verify` (contract section 1).

**On `opus`/`high`; owed on Fable when code changed** (contract section 2). The review report has the line `Fable owed:`: `none`, or, when
the step changed product code below limits/, changes/, core/, watch/, sync/, accounts/ or plans/, the names of these files and this line at
the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS18c | second look at the mended seams of the first whole (money path, lock order) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS18c'` |
```
