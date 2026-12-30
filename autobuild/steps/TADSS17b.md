# TADSS17b · Killed anywhere, and made differently

- Mark: needs TADK and TADH. Exactly: the fates of the door through TADSS08a and b. Read what TADSS01 wrote in docs/DECISIONS.md
  ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1192. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1192`

## Outcome

A killed process leaves nothing that is not found again, a create of many requests ends, and an object that is not what we asked for
does not run.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/changes/{read-back,apply-job,record,stop}.ts
- autobuild/steps/TADS-part-a.md, A, point 2; E (Q41.1577, 5 and 6)

## Owns

- packages/server/src/advertising/changes/differs.ts, a call each in changes/{record,read-back}.ts, one condition in
  changes/order.ts
- packages/server/test/advertising/changes/{kill-points,differs,many-requests}.test.ts, kill-child.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `kill-points.test.ts`: a child process killed with `SIGKILL` at each of the seven points of Q41.1192, then the jobs run to the
  end: created twice 0, applied twice 0, lost 0. The child is started in `beforeAll` (contract section 4).
- **Made differently, at any platform**: a campaign, ad group or ad whose create ended `answer_differs`, and every campaign found by
  its marker that does not read `paused`, becomes `applied` with `noted.differs` true **and gets a safety change `paused` in the
  same transaction**, alarm `our_mistake`. `unconfirmed_since` is set: it counts as active for the guard, and nothing is made or
  started under it (reason `parent`) until that pause is applied **and** it reads back paused, which clears it. With several objects
  under one marker in a connected account this is done for the one taken as ours only; the others are left alone (TADSS17).
- **Many requests**: a create of 19 requests with 3 in each run ends `applied`: `attempt` passes 5, `unapplied` stays 0. One whose
  budget request is lost five times ends `failed`, `gave_up`, although its reads succeed each time.

## Done when

- the seven kill points, each with one and with two workers, one of which wakes late
- a campaign that comes back running, with a good answer lost and with a different one; its pause lost twice; an ad group and an ad
  wait under it meanwhile and are made after it
- 19 requests in runs of 3; five lost budget requests
- the attack cases of TADSS17 on killed processes are run here (contract section 4: their `step` moves)
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/kill-points.test.ts
  packages/server/test/advertising/changes/differs.test.ts packages/server/test/advertising/changes/many-requests.test.ts` passes,
  and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS17b` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- 1,000 random runs (TADSS29b).

## Review

By an agent that did not see the work, on Fable at high effort. Make the server create a campaign twice, or leave one running that
nobody confirmed. A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: killed processes, and objects a platform made differently: paused at once and counted until then (money path). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS17b | second look at killed processes, and objects a platform made differently: paused at once and counted until then (money path) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS17b'` |
```
