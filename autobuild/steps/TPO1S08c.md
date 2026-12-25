# TPO1S08c · Who is told of a dead sign-in

## Outcome

Whoever can repair a dead sign-in hears of it once for each loss, in the change that turned the channel, and no number of channels or admins can stop that change.

## Read

- autobuild/SPEC.md Q58.107; docs/design/part-58.md 7.3 ("Who is told"), case 16a; docs/HOWTO.md: "How to add a notification kind"
- packages/server/src/notifications/{kinds,notify}.ts (at most 200 people, `subject` at most 2,000 bytes as stored; both throw); packages/server/src/tenant-admins.ts; packages/server/src/experiments/staff-read.ts around line 53 (many recipients)
- packages/server/src/connectors/oauth/store.ts lines 360 to 444 (`markRefreshFailed`), connectors/down.ts, packages/server/src/posts/channels/down.ts, posts/seams.ts (TPO1S08)
- autobuild/reports/TPO1.proven.md, H-P1 (what happened with more than 200 administrators); `grep -n 'TPO1-F3' autobuild/FINDINGS.md`

## Owns

- packages/server/src/posts/channels/tell.ts, its place in posts/channels/down.ts and posts/register.ts, one point in posts/seams.ts; two kinds in notifications/kinds.ts and their texts
- in connectors/oauth/store.ts, `markRefreshFailed`: the condition under which its notice goes out, and the read it takes the people from; one function in packages/server/src/tenant-admins.ts; packages/server/test/posts/tell.test.ts
- added cases only: packages/server/test/notifications/kinds.test.ts (the two kinds)

## Do not change

- The kinds that exist; `notify`; `tenantAdmins` and its other callers.
- **How `connections.oauth.failed` reaches more than 200 administrators** (TPO1-F3). Chain F repairs that on `main` ("repairs 21"); you take it as it came and neither write nor change it, nor its tests.
- **The OAuth tests** (`oauth-job`, `oauth-flow`, `oauth-refresh`, `oauth-store`, `procedures/connections-oauth`, `isolation/oauth`): what `markRefreshFailed` takes and answers (`{ turned }` alone, `told` stays inside) and what a connector without posting sends is the same, so none has a reason to change.

## What to build

- **Who**: the holders of **`customize`**, then those of `manageMembers`, each once, **at most 200**: the page and its button need `customize`, so somebody who holds only `manageMembers` could not repair it, and a marketing role with `customize` alone must hear of it (DECISIONS line). A new function
  in tenant-admins.ts beside `tenantAdmins`; nobody at all: what `tenantAdmins` answers. To them comes who the list `channelAudience(db, { channelIds })` names (TPO2: authors of planned posts). All of it is read in `before` of the hook, or by who calls `channelsDown` itself (TPO1S09, S09d), before the change.
  **It reads the roles of all members in one read of `tenant.user_roles`, never one transaction a member** as `tenantAdmins` does: with 3,000 members that outlasts a job's 20 s, and a run cut off there turns nothing. `markRefreshFailed` takes its people, those `tenantAdmins` would name, from the same read, unless `main`'s repair already reads them in one.
- **`posts.channel.lost`** in the change that turned them: **one a person for each turn of a connection**. The subject holds the connection, our reason, the **number** of channels and **at most 20 ids**: an id takes 40 bytes, so at 45 channels `notify` would throw and the dead channels would stay active.
  Key `posts.channel.lost:<first channel turned>:<its version>`: lost twice is told twice.
- **The refused renewal.** **First see whether `main`'s repair of TPO1-F3 is in this branch**: does `markRefreshFailed` still hand all administrators to one `notify`? Then it is not, and with more than 200 of them that notice throws and nothing is marked (H-P1). **Do not build it, nor a cap in its place**: build the rest, leave out the cases marked (F3) under "Done when" (built, each has `(F3)` in its test's name: the gate of TPO1S18 looks for it),
  and write `Open points: TPO1-F3 is not in this branch yet; the cases of TPO1S08c marked (F3) are owed when it is` (TPO1S18 adds them). Either way your change there stays small, one condition around the notice as it stands, so that the two merge.
  For a connection of a **posting** connector `connections.oauth.failed` is left out **only when the hook answers that it has sent `posts.channel.lost` in this change** (`{ told: true }`: at least one channel turned **and** `posts.core` is on for the company and there was somebody to tell; else false: `notify` creates nothing for a kind whose feature is off). The features are read in `before` and given to `notify`. With only paused or lost channels, or none, it goes out as today: a refusal is marked once
  and never noticed again. A reused advertising connection sends both, since both stop (DECISIONS line).
- **`posts.channel.ends_soon`**, 30 and 7 days before `sign_in_ends_at`: `tellEndsSoon(tx, …)`, called by the check (TPO1S09d). One a person and connection, for channels that are `active` or `paused`, not for lost or removed ones. First seen with 5 days left: only the 7.
  **A sign-in can be short from the start**: at Google a person can give access for a few days. The 30 is due only when `connected_at` lies more than 30 days before the end, the 7 always, so a grant of 20 days gets one notice, 7 days before, and one of 3 days gets it at the first look. An end that is over gives none: the refused renewal tells of that.
  **A mark is passed once for a sign-in**: due when `warned_at` is null, earlier than `connected_at`, or more than a day earlier than the mark; LinkedIn names the seconds left at each renewal, so the end moves by a second or two and, near midnight, by a date. Read and written under the lock of the channels, for all
  channels of the connection. Key `posts.channel.ends_soon:<connection>:<30|7>:<warned_at as it was, or first>`.
- Texts hold no text of a network but the channel's name, read when the notice is shown. Seam for TPO1S09c in `postSeams`: `tellLost`.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole takes 80 to 120 minutes here with two test workers (an estimate), and a background command lasts 120 at most.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S08c >> .tmp/verify-TPO1S08c.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S08c.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes until the last line starts with `exit`.
  **Only a run that was cut off goes on** (time limit, restart, signal): start the same command again. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S08c.md`, alone on its line.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S08c: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Is there a number of channels, admins or members, or a pool so small, that the change fails or nobody is told? Is there a loss of which nobody hears?
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 80 to 120 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S08c.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S08c.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- 201 admins, our own connector with a channel: a refused renewal is marked, the channel is down, 200 get `posts.channel.lost`, and three runs ask the vendor once. (F3), only with `main`'s repair in the branch: the same without a channel and on a reused `meta_ads` with one: marked, `connections.oauth.failed` told as that repair does it, on `meta_ads` beside `posts.channel.lost`
- 60 channels on one connection, renewal refused: 60 turned, one notice a person with the number 60, the vendor asked once
- a refused renewal with one paused channel, with one already lost, with none: one `connections.oauth.failed` for each admin; with one active: only `posts.channel.lost`; `posts.core` off and one active: one `connections.oauth.failed` for each admin
- 3,000 members, a company's pool of one connection, a renewal refused inside a call: marked, turned, told; no member is read while the change is open, and the roles are read in one transaction; the people are those `tenantAdmins` names for `connections.oauth.failed`
- a role with `customize` alone is told, first; nobody is told twice
- lost, signed in, lost again: two notices; Facebook and Instagram on one sign-in: one
- `tellEndsSoon` at 31, 30, 29, 7 and 6 days: two, also when the end moves by two seconds each time and over midnight; after a new sign-in again two; two at once: one; a paused channel: told, a removed one: not; a sign-in given for 40 days: two, for 20 days: one, with 7 left, for 3 days: one, at the first look; an end that is over: none

## Out of scope

- The check that finds a loss, and the signal of a call (TPO1S09); authors of planned posts (TPO2).
