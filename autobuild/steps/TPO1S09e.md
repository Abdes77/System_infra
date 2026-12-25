# TPO1S09e · Unused sign-ins go by themselves

## Outcome

A posting sign-in that no channel has used for seven days is taken away, and no other sign-in ever is.

## Read

- autobuild/SPEC.md Q58.108; docs/design/part-58.md 7.3 (Reuse, Removing)
- packages/server/src/posts/channels/remove.ts (`remove({ connectionId })`, TPO1S08b), posts/jobs.ts (TPO1S09d); packages/server/src/connectors/oauth/flow.ts lines 60 to 70 (`OAUTH_TIMEOUT_MS`, 10 s)
- packages/jobs/src/registry.ts (`JobContext.endsAt`, `JobResult`); docs/HOWTO.md: "Add a job", "Add a schedule"

## Owns

- the second job in packages/server/src/posts/jobs.ts, its line in packages/server/test/isolation-jobs/posts.ts; in posts/channels/remove.ts two optional arguments: how long the revoke is waited for, and `unusedSince`: under the lock, a connection whose `connected_at` is later than this time is left as it is, and nothing is revoked; packages/server/test/posts/unused.test.ts; its name in packages/server/test/background/schedules-may-wait.test.ts, among those that wake

## Do not change

- packages/server/src/connectors/**, packages/jobs/**; the job of TPO1S09d; what `remove` decides and answers to a person.

## What to build

- **Job `posts.sign_ins.unused`**, a job of its own, so that a slow revoke takes no time from the check: feature `posts.core`, queue `bulk`, once a day (a lost claim only means a day more), without `mayWait`: seven days pass by the calendar, not because somebody wrote (docs/HOWTO.md, "Add a schedule", step 5). A company without such a connection costs one read.
- **What goes** (DECISIONS line: 7 days, since design 7.3 names no time): a **signed-in** connection of a **posting** connector that no channel names, 7 days after its `connected_at`. A channel that is `paused` or `sign_in_again` names it, so it stays. Never one of advertising or of another module; one that never got a token is not this job's.
- **How**: by the function behind `remove({ connectionId })` alone, with the job's actor: asked again under its lock, **the 7 days too** (`unusedSince`), since somebody can sign in on it anew or add a channel meanwhile; secrets gone with it; revoked at the vendor only when no other connection of that vendor is left. The oldest first, one at a time.
- **Time.** The delete is committed before the revoke is sent (TPO1S08b), so a revoke that gets no answer only leaves the grant at the vendor, which the audit row already says. One is begun only while 5 s are left before `endsAt`, and its revoke is waited for no longer than until 1 s before it, nor more than its own 10 s.
- **An error of one stops no other**: the run fails at its end with a fixed text and the error's class, as in TPO1S09d. While some are left that this run did not try: `again` with `loop: true`, at once when it removed one, after 60 s when it had no time; none when it tried all.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole takes 80 to 120 minutes here with two test workers (an estimate), and a background command lasts 120 at most.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S09e >> .tmp/verify-TPO1S09e.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S09e.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes until the last line starts with `exit`.
  **Only a run that was cut off goes on** (time limit, restart, signal): start the same command again. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S09e.md`, alone on its line.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S09e: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Can it ever take a sign-in that a channel uses, is about to use, or that belongs to another module? Kill the process at each await and let the vendor's revoke hang.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 80 to 120 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S09e.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S09e.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- unused for 6 days: stays; for 7: connection and secrets gone, one `/revoke`; with a second Google connection none; LinkedIn and Meta: none
- a connection of a `paused`, a `sign_in_again` and an `active` channel, one that never got a token, an unused `meta_ads`, `google_ads` and `google_calendar`: unchanged; B's connections are untouched by A's run
- an `add` at the same moment, in both orders: never an active channel without a connection; a new sign-in on it between the read and the lock: stays
- `/revoke` hangs, with `timeLimitMs` 12,000: the connection is gone, the run ends as `again` or done, never as failed; five to take away: all gone after a few runs, none revoked twice
- one whose removal throws stands first: the others go, and the failure row holds no text of the error

## Out of scope

- Taking one away by hand (TPO1S08b); the check (TPO1S09d); sign-ins that never got a token (the limit of TPO1S06c).
