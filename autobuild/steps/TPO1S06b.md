# TPO1S06b · Who sees and uses a channel: list, branches, set, pause

## Outcome

The list tells an administrator everything and everybody else five things; a channel of a branch is used by its people only; an administrator sets branches,
automatic posting and comments, and pauses a channel.

## Read

- docs/design/part-58.md D26, 7.3 "Branches", section 8 (rows `list`, `set`), 14.1 (`can`, `blocked`), 14.4; case 14d
- packages/server/src/context.ts lines 140 to 170; packages/permissions/src/server/org.ts around line 1015 (`orgUnitsBelow`); packages/api-contract/src/contract/org.ts
- packages/server/src/posts/channels/{store,answer}.ts (TPO1S06), connect.ts (`unfinished`, TPO1S06c)

## Owns

- packages/server/src/posts/channels/{list,units,set,can}.ts; packages/server/test/posts/channels-people.test.ts

## Do not change

- packages/permissions/**; the store functions of TPO1S06 beyond an export.

## What to build

- **Two row builders with two types**, not one row with members taken away. Without `customize`: `id`, `network`, `name`, `usable`, `reason`; for another branch the reason is
  `not_yours`, which comes **first** and hides every other reason, without the branch's name. With `customize`: the row, its branches, who connected it, `unfinished`, the
  networks with their state (`ready`, `not_configured`, `not_built`), `can` and `blocked`. Only this second row carries names of branches.
- Who may ask: `customize`, or who may read a post. No record type is bound in this track, so `mayReadPosts(caller)` in `list.ts` answers false; TPO2 replaces its
  body. The members' form is built and tested here through the function.
- **`yoursOf(caller, channel)`** is the one function for `channel_not_yours`. Empty `org_unit_ids` is everybody; else an overlap with `orgUnitsBelow`. The members of an
  **archived** unit keep the channel (`getUserAttributes` counts archived units on purpose), nobody else gets it; for a unit that is gone it stays closed: never drop unknown ids and read the empty rest as everybody. Ask with `getUserAttributes` or its shared cache, not with
  the context's attributes: they are null when no role has a variable. `customize` does not pass it: an admin puts the channel into his units first.
- A branch's name is shown to holders of `customize` or `manageMembers` and to who has that unit himself, nobody else (DECISIONS line; `org.unitsList` answers more today).
- **`set({ channelId, orgUnitIds?, automatic?, commentsWanted?, rev })`**: units of this tenant only; `commentsWanted: true` needs the feature `posts.comments`, which has no
  key before TPO6, so it is refused here; `automatic: false` calls the list `onAutomaticOff` (empty). **`pause({ channelId, paused, rev })`**: going on
  again asks as `test` does, through answer.ts, since a sign-in can have died while the channel was paused; it asks for this channel's network and changes **this channel only**. Not listed, not allowed or a refused renewal: it stays `paused` and the answer has the reason
  (`sign_in_again`, `permission_missing`). Pausing asks no network. A stale `rev` is `CONFLICT`.
- **What `set` may write into `org_unit_ids`** (5808 checks the column; `set` refuses first, with a code of ours, never by the constraint): each id once, no null, at most `ORG_MEMBERSHIP_ITEMS_MAX` (200) after that. One id that is unknown or gone refuses the whole call: none is left out silently, since a list that becomes empty would open the channel to all.
  **`orgUnitIds` is `'everybody'` or a list with at least one id; an empty list is refused** (`no_branch`). In the column `{}` means everybody, so with `[]` as input a page that lost its last branch by mistake would look like somebody who chose everybody. `'everybody'` alone writes `{}`; without `orgUnitIds` the column stays. The administrator's row gives the same two forms back (DECISIONS line: design section 8 leaves `[]` to mean it).
  **An archived unit is not a gone one**: `set` keeps it when the channel has it already and refuses it as a new one (the rule of `setMembership`, packages/permissions/src/server/org.ts lines 600 to 620), both judged by the row as read under its lock in this change. Every refusal names the ids it is about: unknown or gone, archived and new. **`automatic`** stands apart from the consent in 5808, on purpose: `set` writes it either way and never touches the three `consent_*`. It starts nothing: TPO5 asks for the consent before the first automatic post and before each one.
- `can: { connect, change }` and `blocked` (`stage`, `support`, null): one function from the same rules the procedures use. A support sign-in and a preview get all false
  and `support`. It moves to `posts/can.ts` with TPO2.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole took 111 minutes here with two test workers (6,673 s), and a background command lasts 120 at most, so **expect it to be cut off once**; that is no failure.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S06b >> .tmp/verify-TPO1S06b.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S06b.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes: `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs TPO1S06b" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-TPO1S06b.log`.
  **Only a run that was cut off goes on** (time limit, restart, signal): nothing runs any more and the log does not end with an `exit` line, or ends with `exit 143`. Start the same command again: it goes on with the missing parts, and repeats nothing that is green. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S06b.md`, alone on its line.
- **When your prompt says that the full verify is shared** (with TPO1S06 and TPO1S06c; `autobuild/RUN.md`, "One full verify for a group"), do not run it. Run the commands this step's gate has, and the tests of every package you touched, and write in the place of its line `Verify: shared, not run by the builder`. The track session runs it once on the commit that holds the whole group, after the reviews, and puts the line in. The reviewer then starts none either. Without that sentence in your prompt you run it yourself, as above.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S06b: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. This is a permission: who sees and who may use a channel. Take `yoursOf`, a unit that is archived or gone, and `can` against what the functions refuse. Plant a marked word in every column, unit and connection name, and read the members' answer as text yourself.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes about 111 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S06b.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S06b.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- of all planted words the members' answer holds only names of channels; asked as a member of the branch, of a unit above with and without `include_below`, without units, in a support sign-in, a preview, as a portal visitor, with an API key
- the only unit of a channel is removed: nobody without it may use the channel, and the admin sees why
- `set` refuses a unit of tenant B, one that is gone beside a good one, a null and 201 units, each with a code of ours and the ids it is about, and the row unchanged; one unit named twice is stored once; **`orgUnitIds: []` is refused, also on a channel open to all; `'everybody'` opens it**; an archived unit the channel has is kept beside a new one and alone, an archived one it does not have is refused
- a member of an archived unit may use its channel, a member of none may not
- two paused channels on one sign-in, both listed: going on with one leaves the other `paused`; paused, its connection deleted, `add` on a new one, then going on: `active`; a renewal refused while the access token lives, then going on: `paused`, with the reason
- every reason and the order in which they hide each other, in one table
- `config.edit.workflows` without `customize` changes nothing

## Out of scope

- The contract and texts (TPO1S13); the automatic mode and its consent (TPO5).
