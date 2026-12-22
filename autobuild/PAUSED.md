# Track TKNW2 is paused (22 December 2026, about 16:35 UTC)

The owner asked on 22 December 2026 to pause all sessions until the work of the three accounts is
coordinated. The track stays stopped until the owner says to resume. Its hourly check-in
(`trig_01U4ZANtSyLv8fm8eRFse9CS`) is disabled.

## Where it is

- Branch `claude/final-build-tknw2`, session `session_016VpDmmLwnyxet4GLjQL6Qy`. No pull request.
- Plan: 10 steps, reviewed by three critics and checked again against `main` on 22 December
  (`autobuild/plan.json`, `autobuild/steps/`, `autobuild/PLAN_REVIEW.md`). **0 of 10 done.**
- `origin/main` was merged once at `6befe96f` (merge commit `370f41d1`), without conflicts. By the
  lane rule it is not merged again until the closing.
- Current step: **TKNW2S01** (knowledge in replies), build phase, attempt 1 of 4, stopped by this
  pause before its report. No failed attempt is behind it. (The run of 18 December ended at the
  weekly usage limit and does not count; its work is in the patch.)

## The unfinished work

`autobuild/failed/TKNW2S01-paused.wip.patch`: 17 files, new files included. It applies on
`0245056f6a6b140487e52aa1c00f0c7ea5c22416` (checked) and on this commit, which adds only files
under `autobuild/`. It holds the whole code of the step as its builder left it: the core facts in
the business block, the tool `look_up_facts`, the guard for figures of facts, `RENDER_VERSION` 3,
the tests with the KK4 set, four `docs/DECISIONS.md` lines and the `THIRD_PARTY.md` rows.

**It is not a finished step.** Missing: one full `pnpm verify` to its end (stopped after about four
minutes, no result), the step's report `autobuild/reports/TKNW2S01.md`, the gate, and the
independent review (tenant isolation).

## Already measured, on the code in the patch

- `pnpm test packages/server/test/inbox/ai packages/server/test/knowledge/retrieve.test.ts`: 17
  files, 351 tests, all passed.
- KK4: 24 of 24 needed facts reach the model (9 in the system text, 15 through the tool); target
  90 %. This is the builder's reading, not yet reviewed.

The gate runs the step's tests again in any case.

## Notes for whoever resumes

- S09 (acceptance) holds the full `pnpm verify`, which last timed out on `main` at 1,001 s against
  1,000 s. If S09 fails on time only, replan it in the T14SS08 form (`autobuild/PLAN_REVIEW.md`,
  round 2). No limit is raised.
- `tools/checks/findings.mjs --schema` accepts only `F-<digits>`, so this track's security findings
  start at `F-3710`; other ids carry the track id.
- Playbook generation is a loop of the staff worker, not a tenant job (reason in
  `autobuild/PLAN_REVIEW.md`); a real research call is unverified, because no model key is
  available to the build.

## Overlap with other tracks

No duplicate of this track's work is known. Shared files it touches or will touch: the inbox reply
engine `packages/server/src/inbox/ai` (also TINB2 and TINB4), `apps/admin/server/worker.ts`,
`packages/api-contract-admin`, the feature-key list, `docs/THREAT_MODEL.md`. It uses the model
adapter of T13C and T13E as it is. Migrations 3710 and 3711 are reserved for it and not written.

## Next commands

    pg_ctlcluster 16 main start
    pnpm install --frozen-lockfile
    node autobuild/ab.mjs resume
    git apply autobuild/failed/TKNW2S01-paused.wip.patch
    node autobuild/ab.mjs next

`next` prints the build action of TKNW2S01 and notes that it was already issued: no agent is
running for it, so start the printed agent. The brief tells it to check and finish the partial work
in the tree, not to rewrite it. Another account first runs `node autobuild/ab.mjs takeover`, on a
copy of this branch (`autobuild/COORDINATION.md`, section 2). Then enable the check-in again and
delete this file.
