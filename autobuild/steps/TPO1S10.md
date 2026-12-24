# TPO1S10 · Switches: the staff procedure and the reader

## Outcome

Staff can stop posting for everyone, for one network or for one company, and it holds within ten seconds. When the switch cannot be read,
nothing is sent.

## Read

- docs/design/part-58.md section 10 (row "Off without a deployment"), 14.3 screen 8; autobuild/SPEC.md Q58.109
- packages/server-admin/src/procedures/experiments.ts lines 505 to 565 (the model) and packages/db/migrations/platform/4302_experiments_staff_permissions.sql
- packages/db/src/logs.ts around line 134 (an answer with an age); packages/server/src/experiments/open.ts around line 172 (what **not** to copy)
- docs/HOWTO.md: "Add a staff permission"; packages/api-contract-admin/src/roles.ts, contract.ts (search `experiments`); packages/server-admin/src/audit.ts (`READ_ONLY_PROCEDURES`)

## Owns

- packages/server/src/posts/switches.ts; packages/server/test/posts/switches.test.ts
- packages/api-contract-admin/src/posts.ts, one line in contract.ts, roles.ts; packages/server-admin/src/procedures/posts.ts and its lines in procedures/index.ts, audit.ts; packages/db/migrations/platform/5807_posts_staff_permissions.sql
- packages/server-admin/test/posts/switch.test.ts; rows in test/staff-roles/matrix.test.ts, test/gate/gate.test.ts, test/overrides/no-record-data.test.ts, test/coverage.test.ts and the texts of the permissions in every locale

## Do not change

- 5800's function (TPO1S04). If it is wrong, say so in the report and stop.

## What to build

**The reader**, `isPostingOff(tenantId, network): Promise<boolean>`:

- An answer is used for less than 10 s counted from the **start** of its read: `now >= at && now - at < 10_000`. A clock set back means read again.
- An error, no answer within 2 s, or anything but a boolean is **off** and is not kept: the next call reads again. Never the old answer on an error, as
  `experiments/open.ts` does.
- It says no reason. Off or not readable makes a call `not_sent` with `switched_off`; it never turns a channel and sends no notice.
- A removal does not pass a switch either: the design lets it pass a missing feature, not a switch (7.3, 14.4: what is public is then taken off at the
  network) (DECISIONS line).

**Staff**: permissions `posts.read` and `posts.manage`; `support` gets `posts.read` by 5807 and in `STAFF_ROLES`, in the same change.

- `posts.switch({ scope, off, reason })`, `posts.manage`: `all`, `network:<one of the seven>`, `tenant:<id>` in lower case; the tenant's row `for key share`; reason 3 to 500
  characters; the row and its audit row in one transaction.
- `posts.status()`, `posts.read`, in `READ_ONLY_PROCEDURES`: the switches in force, and per network whether it is configured and since when that is
  known (5806; no row: not known yet). TPO1S11 adds ceiling and spending. **An addition**: the spec names two writing procedures and a page
  that shows more (DECISIONS line).

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run `pnpm verify` (20 to 35 minutes on 4 CPUs, over its limit of 1,000 s; `autobuild/CHAIN_C.md`, difference 8).
  You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S10.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S10.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S10.md`.
- While you work, independent slow suites may run side by side when they share neither the database nor what they measure; the full run is alone. A test or script of
  yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- Every step may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S10: <choice and why>`.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Look for a way in which an error, a hang or a strange answer counts as "on". Check with the matrix that `support` can read and gets `FORBIDDEN` from `posts.switch`.
- If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S10.review.md`: `Verify: exit 0` after a full
  run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict.

## Done when

- with a fake clock: read at 0 s, the database away: 9.9 s is used, 10.0 s is off; back: read at once; a hanging read is off within 2 s; a clock set back an hour reads anew
- `network:facebok` is `VALIDATION`, an unknown tenant `NOT_FOUND`, an upper-case id is stored in lower case or refused; no row from a refusal
- the audit row fails: no switch is stored
- the staff matrix covers the three procedures

## Out of scope

- Asking the switch before a request (TPO1S07); the ceiling (TPO1S11); the page (TPO1S17). Side by side: TPO1S05, TPO1S14, TPO1S12.
