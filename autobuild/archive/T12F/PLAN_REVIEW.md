# Plan review of track T12F

Three read-only critics (opus, high; the completeness critic would have been Fable, see
FABLE_OWED.md) read the plan, the briefs, the spec and the design against main at aa4710f4.
One round; the planning agent checked each finding in the code and applied all of them.

| Critic | MUST | SHOULD | Outcome |
| --- | --- | --- | --- |
| Completeness and architecture | 2 | 6 | applied; A1, A3, A4 in another form |
| Step design | 5 | 4 | applied |
| Model, effort, cost | 3 | 8 | applied; freshness tied to the last code commit |

The findings that changed the design:

- The network check on auth routes runs inside `routerOver`, after the three conditions of
  tenancy 7.1, so its frozen 404 stays 404.
- The four routes that create a session refuse an outside address before credentials are read, so
  the refusal says nothing about a password and writes no row; the session hook is the second layer.
- The first version of a new list is random, so a form opened before a list was emptied is stale.
- A trial offer, like an unpaid workspace, does not switch the check off; plan and override do.
- Acceptance counts only suite results newer than the last commit under `packages/` or `apps/`,
  and compares K3, K5 and K6 with main in paired runs on one machine.

Validator warnings, answered: no step of kind `harden`, because T12FS06 is kind `integrate` so that
its "Plan changes needed" reaches the orchestrator (it does the hardening); the last step is not
`accept`, because the documents quote the acceptance readings (as in T15J).
