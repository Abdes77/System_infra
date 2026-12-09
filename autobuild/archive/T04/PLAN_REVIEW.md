# Review of the plan of track T04

The plan (`autobuild/plan.json`, 26 briefs in `autobuild/steps/`) was written by one planning
agent and then attacked by three critics that did not write it. This file says what they
found, what was changed, what was rejected, and what is left to weigh.

## The critics (one round)

| Critic | Model, effort |
| --- | --- |
| Completeness and architecture | Fable, high |
| Step design | Opus, high |
| Model, effort and cost | Opus, high |

Each read `autobuild/PLANNING.md`, the spec, the design (`docs/design/part-04.md`), the plan
and the briefs, and returned findings marked MUST or SHOULD. The planner applied them and ran
`node autobuild/ab.mjs validate`: valid, 26 steps, no error, one warning (answered below).

## Findings and what was done

| Finding | Result | Where |
| --- | --- | --- |
| **Retry ladder builds on Fable** (MUST) | applied: `max_attempts` 2 | `plan.json`; see "The retry ladder" |
| Move Fable-reviewed steps earlier (T04S21 after T04S10, reorder of M2) | **rejected**: the Fable-first order was withdrawn; steps are ordered by what they depend on | – |
| T04S15 changes the store and what the grant and preview checks read | applied: review on Fable, high, with its own list of what to examine | T04S15 |
| T04S21 is eight parts on a public surface | applied: built on Opus, high; cache headers fixed in the brief (`public, max-age=300`, `vary: host`, no cookie) | T04S21 |
| T04S14 is the hardest logic of the track | applied: Opus at xhigh | T04S14 |
| T04S16 reviewer: a merged role is never wider than template and tenant each had | applied | T04S16 |
| No reviewer guidance on five UI steps | applied: "For the reviewer" sections | T04S18, S19, S20, S22, S23 |
| Opus reviewers need the permission-relevant points | applied | T04S09, S12, S13 |
| Slow and timing tests inside `pnpm verify` | applied: full size and time limits only with `KF9_FULL=1`, set by the owning steps' checks, `pnpm kpi:k2` and the acceptance; verify runs them scaled down and stays at about four to five minutes | T04S04, S06, S08, S12, S14, S25 |
| No hardening step, no threat-model update (MUST) | applied: T04S24 adds the rows for every changed or new boundary to `docs/THREAT_MODEL.md`, with the tests as proof; see "The hardening warning" | T04S24 |
| A changed migration is refused by the migrator's checksum | applied: exact reset commands in the brief and for the reviewer | T04S05 |
| Missing or wrong dependencies | applied: T04S12 += 02, 06, 08; T04S19 += 04; T04S22 += 03; T04S23 += 22; T04S10's seed reference reworded | `plan.json`, T04S10 |
| K2 detail format not pinned | applied: exact form in the brief, read by the check | T04S04 |
| KB: roles editor and preview bar not scanned; tolerated scans too loosely matched | applied: more scans on globex; a scan is tolerated only when the search-box rule is its single finding | T04S19, `steps/e2e-known.mjs` |
| Non-frozen tests that compare a whole grants object | applied: owned by T04S01, in its check | T04S01 |
| T04S21 depended on T04S10 only for `feature_off` | applied: the code comes with T04S09, the check is one function (`featureIssue`) that T04S10 writes and T04S21 extends or adds; dependency dropped | T04S09, S10, S21 |
| T04S15 and T04S02 are large | applied: each brief is two ordered parts, the first provable alone; the 26 ids stay | T04S15, T04S02 |
| KPI tools could be changed by a step that must pass them | applied: `tools/kpi/lib.mjs`, `validate.mjs`, `suite.mjs` protected in every step; all of `tools/kpi` and `tools/rehearse` in the two integrate steps | `plan.json` |
| "Run the online steps twice" proves little | applied: checks assert the outcome (`storage.ts --check rows`, `--check patches`) | T04S07, T04S17 |
| Acceptance builder waits on commands the gate repeats | applied: the builder runs the short commands, the gate alone the browser suite, the PWA suite and K4; built on Opus | T04S25 |
| Documents step lost if acceptance fails | applied: T04S26 depends on T04S24, reads the acceptance step's status and writes "not accepted" when it failed; a check enforces it | T04S26 |
| Line numbers in briefs; `restore` unclear; a read path that does not exist | applied: names instead of numbers; `restore` brings back template bodies only; path corrected | all briefs, T04S10, T04S19 |
| Way back incomplete (MUST) | applied: the form is decided per version (`readVersionDoc`: a marker means "read the rows") in both storages, rollback target included; `toRows` inserts only missing rows and reads back marker versions; `toDocuments` writes whole bodies (patches materialized); round-trip tests; the rehearsal seeds storage-1 tenants directly | T04S06, S07, S15, S17 |
| Reads can mix two forms while a tenant is moved | applied: one statement for form and state, or read again; tests with a seam and with the real moves | T04S06, T04S07 |
| The upgrade needs the stored draft, not the materialized one | applied: `getStoredDraft(db)` exported and used | T04S15, T04S16 |
| No way to convert one tenant after a reported failure | applied: `storage.ts --to-patches [--tenant]`, in the runbook | T04S17, T04S26 |
| KF9d could miss at 5000 objects with no room to repair | applied: headroom asserted at 2000 (600 ms, 8 ms); T04S12 names what a repair may touch and that the cache key is not among it | T04S08, T04S12 |
| Dangling references in a non-publisher's preview | applied: specified (hidden, placeholder, `NOT_FOUND`, never a server error) with test cases | T04S03 |
| "Copy this role's app" with `builder.role_apps` off | applied: offered in a reduced form the server accepts, with a unit test | T04S19 |
| Install meta call site; `shell.tsx` | applied: called from `views/root.tsx`; `shell.tsx` not changed | T04S23 |
| "Not worse than main" for K5 and K6 undefined | applied: tolerances against the readings at the track's start, written to `docs/DECISIONS.md` by T04S01, gated in T04S24, read again in T04S25 | T04S01, S24, S25 |

## The retry ladder

`autobuild/ab.mjs` has no ceiling per step: with the four tiers in `plan.models`, a third
build attempt of an Opus step, a fourth attempt of any step and the rescue option `retry`
would all build on Fable, and in this build Fable builds nothing. Fable must stay in the list
because the independent reviews run on it. So:

- `max_attempts` is 2: the second attempt runs on the planned model with the failure
  explained.
- A step that fails twice goes to a rescue decision. The orchestrator chooses **replan** (a
  stronger builder up to Opus, or smaller steps) or **block**. It never chooses `retry`,
  which builds on the strongest tier.
- A third review try on Fable (after two reviews that broke the checks) is a review, not a
  build, and is allowed.

## The hardening warning

`validate` warns that no step is of kind `harden`. There is none on purpose: the security
work is spread over the steps where the risk is. Every step that changes tenant isolation,
permissions or the public surface (T04S01 to T04S08, T04S10, T04S15, T04S16, T04S17, T04S21)
and both integrate steps (T04S11, T04S24) have an independent review on Fable by an agent that
did not see the work; each adds its attack cases to K1 or K2 (`docs/design/part-04.md`
section 5); and T04S24 brings `docs/THREAT_MODEL.md` up to date with the changed and new
boundaries.

## Left as it was

- 26 steps with the ids of the spec. T04S15 and T04S02 stay one step each, built in two
  ordered parts.
- No `commit_trailer` in the plan, as in track T00.
- The last step is of kind `accept` although it writes documents, as in track T00, so the
  plan ends on an acceptance step.

## Two points to weigh

- **K6 margin.** "Not worse than main" for navigation is the reading at the track's start
  plus 30 % (68.2 ms, so at most 88.66 ms), because earlier readings on this machine reached
  82 ms; the shell may grow by 10 kB (to 275.98 kB). The gate runs a failing check a second
  time, so one noisy reading does not fail T04S24.
- **Sonnet steps and two attempts.** Eight steps build on Sonnet at high and two at medium.
  One that fails twice does not climb to Opus by itself any more: it needs the orchestrator's
  replan, which costs a rescue decision but keeps Fable out of the build.

## The plan after the round

- 26 steps: 15 on Opus at high, 1 on Opus at xhigh (T04S14), 8 on Sonnet at high, 2 on Sonnet
  at medium (T04S05, T04S23); none builds on Fable.
- Reviews: Fable at high on 15 steps (T04S01 to T04S08, T04S10, T04S11, T04S15, T04S16,
  T04S17, T04S21, T04S24); Opus at high on 9 (T04S09, T04S12, T04S13, T04S14, T04S18, T04S19,
  T04S20, T04S22, T04S23); none on T04S25 and T04S26, whose code paths are protected and
  whose checks repeat every command.
