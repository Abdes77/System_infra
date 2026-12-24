# TPO1S06b · Who sees and uses a channel: list, branches, set, pause

## Outcome

The list tells an administrator everything and everybody else five things; a channel of a branch is used by its people only; an administrator sets branches,
automatic posting and comments, and pauses a channel.

## Read

- docs/design/part-58.md D26, 7.3 "Branches", section 8 (rows `list`, `set`), 14.1 (`can`, `blocked`), 14.4; case 14d
- packages/server/src/context.ts lines 140 to 170; packages/permissions/src/server/org.ts around line 1015 (`orgUnitsBelow`); packages/api-contract/src/contract/org.ts
- packages/server/src/posts/channels/store.ts (TPO1S06)

## Owns

- packages/server/src/posts/channels/{list,units,set,can}.ts; packages/server/test/posts/channels-people.test.ts

## Do not change

- packages/permissions/**; the store functions of TPO1S06 beyond an export.

## What to build

- **Two row builders with two types**, not one row with members taken away. Without `customize`: `id`, `network`, `name`, `usable`, `reason`; for another branch the reason is
  `not_yours`, which comes **first** and hides every other reason, without the branch's name. With `customize`: the row, its branches, who connected it, `unfinished`, the
  networks with their state (`ready`, `not_configured`, `not_built`), `can` and `blocked`.
- Who may ask: `customize`, or who may read a post. No record type is bound in this track, so `mayReadPosts(caller)` in `list.ts` answers false; TPO2 replaces its
  body. The members' form is built and tested here through the function.
- **`yoursOf(caller, channel)`** is the one function for `channel_not_yours`. Empty `org_unit_ids` is everybody; else an overlap with `orgUnitsBelow`. A unit that is archived or
  gone keeps the channel closed: never drop unknown ids and read the empty rest as everybody. `customize` does not pass it: an admin puts the channel into his units first.
- A branch's name is shown to holders of `customize` or `manageMembers` and to who has that unit himself, nobody else (DECISIONS line; `org.unitsList` answers more today).
- **`set({ channelId, orgUnitIds?, automatic?, commentsWanted?, rev })`**: units of this tenant only; `commentsWanted: true` needs the feature `posts.comments`, which has no
  key before TPO6, so it is refused here; `automatic: false` calls the list `onAutomaticOff` (empty). **`pause({ channelId, paused, rev })`**. A stale `rev` is `CONFLICT`.
- `can: { connect, change }` and `blocked` (`stage`, `support`, null): one function from the same rules the procedures use. A support sign-in and a preview get all false
  and `support`. It moves to `posts/can.ts` with TPO2.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run `pnpm verify` (20 to 35 minutes on 4 CPUs, over its limit of 1,000 s; `autobuild/CHAIN_C.md`, difference 8).
  You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S06b.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S06b.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S06b.md`.
- While you work, independent slow suites may run side by side when they share neither the database nor what they measure; the full run is alone. A test or script of
  yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- Every step may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S06b: <choice and why>`.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Plant a marked word in every column, unit and connection name, and read the members' answer as text yourself.
- If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S06b.review.md`: `Verify: exit 0` after a full
  run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict.

## Done when

- of all planted words the members' answer holds only names of channels; asked as a member of the branch, of a unit above with and without `include_below`, without units, in a support sign-in, a preview, as a portal visitor, with an API key
- the only unit of a channel is removed: nobody without it may use the channel, and the admin sees why
- a unit of tenant B in `set` is refused
- every reason and the order in which they hide each other, in one table
- `config.edit.workflows` without `customize` changes nothing

## Out of scope

- The contract and texts (TPO1S13); the automatic mode and its consent (TPO5). Side by side: TPO1S12, TPO1S12b; not TPO1S08, which changes `pause`.
