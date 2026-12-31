STATUS: DONE

A person's install passes when it gives nobody more than that person may give, and is refused only when it does. Assignments a rollback left behind are taken off before their role comes back. The repair puts layers back and raises lowered ones in one version, and can be tried again.

The work began with `autobuild/failed/TIP8S09c.patch`. I read every hunk against the brief and found nothing to correct in the code. New in this run: the three `held:` cases, the gate commands and this report.

## Done when

**All named tests pass, in both storages where a version is written.**
The gate's own vitest command, run alone: `2615 tests passed, every label counted` (107 files). A case that runs in both storages counts twice.

| label | wanted | passed |
|---|---|---|
| `widened:` | 12 | 28 |
| `revived:` | 9 | 24 |
| `upgrade:` | 3 | 8 |
| `try again:` | 5 | 16 |
| `held:` | 22 | 22 |
| `install:` | 11 | 22 |
| `roles:` | 15 | 33 |
| `admins rule:` | 7 | 14 |
| `guard:` | 8 | 18 |
| `again:` | 7 | 20 |
| `places:` | 9 | 9 |
| `two at once:` | 2 | 4 |

Also 4 `window:` cases and the 6 of `packages/config/test/layers/install-roles.test.ts`. No case of `packages/server/test/industry` took longer than 0.7 s.

**The tests of TIP8S09 changed only in the cases under "Owns".** In `held.test.ts` the six named cases changed, and three were added with a base layer of their own. In `packages/server/test/isolation/industry-changes.test.ts` case 4 changed, with the people its workspace needs; run alone, that file passes (4 of 4). Each refusal is still demanded, now of the office manager, who sees no customers. Staff get the places in the answer, and the rollback case demands `revoked`.

**`pnpm kpi:k1 --gate`**: exit 0, `K1: 0 leaks (4924 cases, 0 failed; tenant tables covered 165 of 165; tenant procedures covered 360 of 360; tenant jobs covered 83 of 83)`.

**`pnpm typecheck`, `pnpm lint`, `pnpm check`**, side by side: 0, 0, 0.

**`pnpm verify` exits 0**: one whole run, the first of this build, started as the brief says. Last lines of `.tmp/tip8s09c-verify.log`: `verify: ok in 4506.1 s`, `TIP8S09c verify exit 0`. No file outside `autobuild/` changed after it.

Verify: exit 0
Verify time: 4506.1 s

## For the reviewer of TIP8S17

**What a module's workflow may do.** `workflowUpgradeIssues` does not judge a workflow of a layer on a role of a layer when the company has changed neither: it counts as our own work. So an enabled workflow of a module that runs as a role may do all that role may do, on customers too when the role has such a rule, whoever installs it. Whoever can start it (by creating a record, for example) sets it off. Nothing here asks whether the acting person covers it. If the role is one the base had before and the version widens it, it is judged only when something held it before. A workflow that runs as the triggering user has that user's rights.

**TIP8-F09-2.** For an API key two `window:` cases show that the version is compared. The rest is with the chain session.

## Deviations:

- `installRoleIssues` drops issues of roles nobody holds. The brief leaves such a role as it was, but a new tag can change how its unchanged body is read.
- The answer has one more member, `stillAssigned: { roleId, places }[]`. The brief wants the places in the answer and names no field.
- `widened` is filled for a person's install that passes too, not only for staff and signup; the new `held:` case demands it.
- A signup is refused when a role comes back that something other than a member still names. The brief names only a person and staff.
- A repair is accepted only under an id `repair:<version>`, and no other command may have such an id. TIP8S11 already calls it that way. Without it the existing `guard:` case that refuses `{ system: 'repair' }` under a UUID could not stay.
- A repair ignores a stale `activate`: when another version was published since it looked, the pack that is active now stays active.
- Design D5 lets staff see each role that would get more; as the brief says, rules for types the change itself brings are left out.
- Design D2 gives the repair the bare version as its `commandId`; here it is `repair:<version>`, as above.
- `packages/config/src/index.ts` has one export more (`installRoleIssues` and its input type), which "Owns" does not name.

The other choices are the `TIP8S09c` lines in `docs/DECISIONS.md`.

## Skipped:

None. No step needed an account, a key or a network.

Rule 14: nothing generic, no search.

## For the chain session:

- TIP8-F09c-1 to TIP8-F09c-3 (of the first build of this step) stay with you; nothing about them changed.
- TIP8-F09c-4: a repair that would put back a module that needs consent (`market`) is refused `by_consent`, as TIP8S09 demands for every `by`. TIP8S11 has to say what happens to its data then.
- This step changes who gets which rights. `CLAUDE.md` asks for an independent review before it ships; none has been done here.
