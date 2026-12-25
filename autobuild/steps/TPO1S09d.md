# TPO1S09d · The check every ten hours

## Outcome

Every sign-in is looked at in its turn, a network that hangs holds up nobody else, and a dead sign-in is told within a day at the latest.

## Read

- autobuild/SPEC.md Q58.107, Q58.108; docs/design/part-58.md 7.3 ("Token")
- packages/server/src/jobs/connections-oauth-refresh.ts (slices, budget, `again`); docs/HOWTO.md: "Add a job", "Add a schedule"; packages/jobs/src/run.ts lines 55 to 65 (20 s) and 187 to 200 (`again` without a time is at once)
- packages/server/src/posts/channels/{check,answer,down,tell,remove,list}.ts, posts/seams.ts
- autobuild/reports/TPO1.proven.md, H-P2

## Owns

- packages/server/src/posts/jobs.ts; one line in jobs/index.ts; packages/server/test/isolation-jobs/posts.ts; in posts/channels/check.ts: `wantCheck`, and the call of `tellEndsSoon` in the change of `checkConnection` that writes an answer
- the note of 5806 in posts/channels/list.ts, one point in posts/seams.ts; packages/server/test/posts/check-job.test.ts

## Do not change

- The jobs of other modules; packages/server/src/connectors/**; what TPO1S09 says an answer turns.

## What to build

- **Job `posts.channels.check`**, feature `posts.core`. **Its period is 10 hours; design 7.3 and the first spec said daily**: a schedule's next run is its claim plus the period, and a claim whose process
  dies before it sent the jobs is not made again (`claimSchedules`; proven, H-P2), so a daily one would miss 24 hours. With one lost claim the next look comes after at most 22 h (below), which leaves two for second
  questions; a period of 12 hours would give 26 (DECISIONS line: the period, against the "daily" of design 7.3 and Q58.107, and this reason). A tenant without channels costs one read.
- **What is due.** `checked_at` is when the question was last **asked**, answered or not (the moment before it was sent). An answer sets `check_due_at` to **2 hours** later, not 9: `add`, `test` and a second question fall between two ticks, and what is not yet due at a tick waits for the one after. The longest gap with one lost claim is two periods plus this delay, 22 hours (a network with a price is an open point for TPO15); **a miss, or a second question not answered, to 1 hour later**;
  `not_configured`, a switch or a missing feature count as an answer here. Due is a channel whose `check_due_at` is null or over, **or whose connection has a `connected_at` later than `checked_at`**; ordered by `check_due_at`, nulls first. `checkConnection` (TPO1S09) writes both columns after every outcome; the job writes neither. A miss writes nothing else but the note of a page that is not listed.
- **A fair turn.** One run ends within 20 s: `checkConnection` gets the run's end as `until` and the run's `signal`, and starts a call only when its own time (5 s for a read) and 2 s are left. No transaction is open during a call. The due connections stand in **one lane a vendor, the lanes at the same time**, in the order above: a vendor that hangs holds up its own only, and a connection that was not answered stands behind the others for an hour.
  `again` without a wait only while due connections are left that this run did not ask; else **read from the rows, not from this run**: at the earliest `check_due_at` that is less than 2 hours after its `checked_at` (a miss or a wanted look, also one of an earlier run), of connections that can be asked; else none.
- **Whom to tell is read once a run** (tell.ts), before the first question, and only when a channel is `active` or `paused`: read after the last answer it could outlast the run, and nothing would be turned.
- **Before it asks**, without a request: every `active` channel whose connection is missing, disabled, without a sign-in or has `refresh_failed_at` is turned through `channelsDown`, looked at again under the locks. No request can ever report these: the sender answers `sign_in_again` before one leaves. **Their connections are not due** until a new sign-in: neither asked nor a reason for `again`, else a dead one would call the job again and again.
- It notes for each network whether it is configured (`post_network_note`), at most once an hour and process; `list` does the same.
- **Unused sign-ins** (DECISIONS line): a signed-in connection of a posting connector that no channel names, 7 days after `connected_at`, is taken away by the function behind `remove({ connectionId })` (TPO1S08b): asked again under its lock, secrets gone with it, revoked at the vendor only when no other connection of that vendor is left. Never one of
  advertising. The one read of a company without channels looks for these too.
- `tellEndsSoon` (TPO1S08c) is called with each written answer. `wantCheck` queues the job for its time, once a connection, when `test` or the door calls it; inside the job `again` does that.
- Seam for TPO1S09c in `postSeams`: `checkPeriod`.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **35 to 65 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 7,200,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S09d.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S09d.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S09d.md`.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S09d: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Can a connection be asked without end, or never? Kill the process at each await, let a vendor hang, and count the requests a vendor gets in a day.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 35 to 65 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S09d.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- a sign-in dies one minute after a check and the next claim is lost: told within 24 hours of a moved clock; the same for a channel added two hours after a tick, with the claim after next lost
- 10 channels that answer after 4 s each: no run is cut off, all are checked, none twice; Meta hangs on the oldest of three connections and LinkedIn and Google answer: both are checked in the first run, Meta's first is asked once an hour and its others have their turn; 500 at once: one question an hour; a dead sign-in whose channels are all `sign_in_again` stands before nine others: asked once, and all nine have their turn
- two connections of one vendor, both signed in anew an hour ago, and the vendor hangs: each is asked once an hour, and no `again` without a wait follows once both were asked; the first is missed and the second answers in the next run: the first is asked again after an hour; a new sign-in while the question is out: due at once
- 3,000 members, and the last question of a run finds a dead sign-in: turned and told in that run
- a renewal refused with 50 minutes left on the access token, then the check: `sign_in_again` stays; an `active` channel written by SQL on a connection that is missing, disabled, without a sign-in, or with `refresh_failed_at`: turned and told by the next check, 0 requests, and no `again` for them
- unused for 6 days: stays; for 7: connection and box gone, one `/revoke`, with a second Google connection none; an `add` at the same moment: never an active channel without a connection; an unused `meta_ads`: unchanged
- the end of LinkedIn's sign-in without a refresh token (60 days) is warned of twice
- opening the list writes the row of 5806, once an hour at most

## Out of scope

- What an answer turns (TPO1S09); the notices themselves (TPO1S08c); KPO11 (TPO1S09c).
