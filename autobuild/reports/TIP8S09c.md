STATUS: BLOCKED

The step is built and all its named tests pass. It cannot be finished as written: 7 cases of TIP8S09 demand the old rules this brief replaces, and the brief forbids changing a line of them. `pnpm verify` was not run, since it would be red for that reason alone.

## What blocks

The brief says of the tests of TIP8S09: "each of its `held:` cases stays true", "with no line changed". Six `held:` cases (each in both storages) and one isolation case contradict its own rules:

| existing case | what it demands | what the brief demands |
|---|---|---|
| `held.test.ts`: "a role people hold gets a rule on customers, by a member: refused" | the owner is refused | the owner holds everything on customers, so `roleDelegationIssues` answers nothing and the install passes ("refused only when it does") |
| `held.test.ts`: "a role only an API key holds" | same owner, refused | same |
| `held.test.ts`: "a role only a webhook holds, a paused one too" | same owner, refused | same |
| `held.test.ts`: "a role given between the plan and the version is seen under the lock" | same owner, refused | same |
| `held.test.ts`: "a role that comes back while a key still names it refuses everybody" | staff are refused | "for staff it stands in the answer" |
| `held.test.ts`: "after a rollback the admins still hold their role, and nothing old wakes up" | the install is refused | the old assignments "are taken off, the acting person's own too, for a user, staff and signup", and the install goes on |
| `packages/server/test/isolation/industry-changes.test.ts`, "TIP8S09 case 4" | the owner of B is refused | as the first row. It makes K1 red |

No code can meet both. I left both files as they are.

**What is needed:** leave to change these two files. Two patches did it. The acting person becomes the office manager, who sees no customers; the staff case expects `stillAssigned`; the rollback case expects `revoked`. The six cases of the TIP8S09 brief's own `held:` list all stay true in them. I applied both patches to copies of the files, ran the copies and removed them: every case passed. After applying them: `pnpm kpi:k1 --gate` and the whole verify, then this step can be `DONE`.

## Done when

**All named tests pass in both storages where a version is written: yes for this step's, no for those of TIP8S09.**
The gate's vitest list plus the isolation file: 108 files, 2613 tests, 14 failed. Twelve are the six `held:` cases in two storages, one is case 4. The last was case 3 of the isolation file, a fault of mine: I had demanded a UUID as a person's `commandId`. That is repaired. After the repair I ran `packages/server/test/industry` and the isolation file again: only the 13 failures of the table are left. The config, db, export and server-admin files of the list were not run again after it.

| label | wanted | passed |
|---|---|---|
| `widened:` | 12 | 28 |
| `revived:` | 9 | 24 |
| `upgrade:` | 3 | 8 |
| `try again:` | 5 | 16 |
| `held:` | 6 | 4, and 12 failed |
| `install:` | 11 | 22 |
| `roles:` | 15 | 33 |
| `admins rule:` | 7 | 14 |
| `guard:` | 8 | 18 |
| `again:` | 7 | 20 |
| `places:` | 9 | 9 |
| `two at once:` | 2 | 4 |

Also 4 cases `window:` and the 6 of `packages/config/test/layers/install-roles.test.ts`. No case took longer than 0.7 s.

**`pnpm verify` exits 0: no, not run.** It takes about 88 minutes, and the 13 failures above are certain.

**`pnpm typecheck`, `pnpm lint`, `pnpm check`**, side by side, on the final code: 0, 0, 0.

**`pnpm kpi:k1 --gate`: exit 1**, `K1: 1 leaks (4924 cases, 1 failed; ...)`. The one is case 4 above: a test of the old rule, no data of another company. The run wrote this red figure into `autobuild/kpi.json`; the next run replaces it.

## For the reviewer of TIP8S17

**What a module's workflow may do.** `workflowUpgradeIssues` does not judge a workflow of a layer on a role of a layer when the company has changed neither: it counts as our own work. So an enabled workflow of a module that runs as a role may do all that role may do, on customers too when the role has such a rule, whoever installs it. Whoever can start it (by creating a record, for example) sets it off. Nothing here asks whether the acting person covers it. If the role is one the base had before and the version widens it, it is judged only when something held it before. A workflow that runs as the triggering user has that user's rights.

**The point TIP8-F09-2.** For an API key there is no gap; two `window:` cases show both orders. For the other writers it stays open as TIP8-F09c-1 to TIP8-F09c-3. They are not code of this track, and their details are with the chain session and not in this file, because the repository is public.

## Deviations:

- `packages/server/src/delegation.ts` is not in "Owns": `delegationIn` is exported there now. A role that comes back is not live in the published version, so `uncovered` has to be asked of the configuration with the new layers.
- `installRoleIssues` drops issues of roles nobody holds. The brief leaves such a role as it was, but a new tag can change how its unchanged body is read.
- The answer has one more member, `stillAssigned: { roleId, places }[]`. The brief wants the places in the answer and names no field.
- A signup is refused when a role comes back that something other than a member still names. The brief names only a person and staff.
- A repair is accepted only under an id `repair:<version>`, and no other command may have such an id. Without it the existing `guard:` case that refuses `{ system: 'repair' }` under a UUID could not stay.
- A repair ignores a stale `activate`: when another version was published since it looked, the pack that is active now stays active.
- Design D5 lets staff see each role that would get more; as the brief says, rules for types the change itself brings are left out.

The other choices are the `TIP8S09c` lines in `docs/DECISIONS.md`.

## Skipped:

No live check. The whole verify was not run, for the reason above.

Rule 14: nothing generic, no search.

## For the chain session:

- The blocker above: the brief and two test files of TIP8S09 contradict each other. (The coordinator corrected the brief; the two patches of this report are in the work the step begins with.)
- TIP8-F09c-1 to TIP8-F09c-3 above.
- TIP8-F09c-4: a repair that would put back a module that needs consent (`market`) is refused `by_consent`, as TIP8S09 demands for every `by`. TIP8S11 has to say what happens to its data then.
- This step changes who gets which rights. No independent review has been done.
