# Independent review of the whole track: tenant isolation and permissions

25 December 2026, on Fable at high, by an agent that did not see the work, at 556afb7fa (the track with main 1d977f9e2 merged).
Read only; nothing was run. **Verdict: safe to merge; no MUST.** It covers `autobuild/COORDINATION.md` section 13, point 1, and the joins of that merge.

- Across tenants: no way found. Within a tenant: no leak found. Races: sound in every case traced. Join with main: nothing lost.
- SHOULD 1: `plan_version` is the lock of `intake.plan.save`, but a restore raises only columns named `version` (KR3-1), so a tab opened before a restore can save over a plan it never saw. Repaired in S12.
- SHOULD 2 (suspected): a restore to a point before an administrator set `ai.sends` to `off` loosens it again (KR3-11). Settled in S12.
- SHOULD 3: a ledger row still `handed`, with no `written_version`, matches every version of its record (`mark.ts`), so one who knows the command id could make a change of theirs quiet. Recorded, FINDINGS TIMPS1-F3.
- SHOULD 4: open projects of a member who left count to the workspace's limit and nobody can close them. Known limit, recorded, FINDINGS TIMPS1-F4.
- SHOULD 5 (suspected, for TIMPS): `settleRun` waits only for an import that was cancelled; one that a restore or a sweep ended while a slice still writes could be settled `refused` and then written. Covered today, because only the sweep settles, 300 s after any end. FINDINGS TIMPS1-F5.

Read in full: migrations 4000 to 4006; `store`, `uploads`, `collect`, `settle`, `mark`, `targets`, `settings`, `jobs` of the intake; its four jobs and all its procedures; `written.ts`; the restore hook; the shared files the track changed.
In part: `stage.ts`, the first half of `plan.ts`, restore `versions.ts` and `swap.ts`, three isolation cases. Not read: `propose.ts`, the second half of `plan.ts`, the contract schemas, the other isolation cases, the rest of main's merge.

## Second reading: the repairs of SHOULD 1 and 2 (the same agent, on Fable, 27e80fea0; read only)

**Both close their findings; no MUST.** A second restore, the undo of a restore and a removed project are covered; no other table, setting or module is loosened; the lock order of the swap is kept.

- SHOULD: `inheritedSends` (`packages/server-admin/src/restore/intake.ts`) makes three calls to the platform inside the swap, while the tenant's writes wait, when one side has no own value and the two differ; a failing platform then fails the restore. Recorded, FINDINGS TIMPS1-F6.
- SHOULD: a database that ran the old migration 4000 must be made anew. Looked up by the orchestrator: 4000 is not in `main`, and no other branch on GitHub but the old `claude/final-build-timps1` names `plan_version` in its code.
- To record: the undo of a restore does not bring back a looser `ai.sends`; the stricter value stays until an administrator sets it again.
