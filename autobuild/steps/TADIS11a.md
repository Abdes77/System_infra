# TADIS11a · When to read, from where, and around a lead that cannot be read

- Mark: free. Requirements: Q41.1620, Q41.1621, Q41.1624. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1620
  Q41.1621 Q41.1624`

## Outcome

Pure functions say when a read is due, from which instant it asks, what each answer does to the cursor, and how a read goes
round one unreadable lead without losing its neighbours.

## Read

- autobuild/SPEC.md: Q41.1601, Q41.1620, Q41.1621, Q41.1624, Q41.1625
- `packages/server/src/advertising/leads/rules.ts`
- autobuild/specs/part-41/wire.ts.txt, only `WireErrorClass`

## Owns

- `packages/server/src/advertising/leads/due.ts`
- `packages/server/src/advertising/leads/read-rules.ts`
- `packages/server/src/advertising/leads/narrow.ts`
- `packages/server/test/advertising/leads/due.test.ts`
- `packages/server/test/advertising/leads/read-rules.test.ts`
- `packages/server/test/advertising/leads/narrow.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- `due.ts`: `nextReadAt({ rule, bindingMinutes, campaignActiveAt, bells, expected, key, now })`. The poll interval (the higher
  of `pollMinutes` and the binding's) while a campaign is active or was in the last 7 days; 60 minutes while bells work
  (subscribed, and `missedBellAt` null or older than 7 days); 6 hours without an active campaign for 7 days; at once after a
  bell, and at Meta again after 1, 5 and 15 minutes while an expected lead is missing. Up to 10 % **earlier** by a hash of
  `key`, never later. `missedBell({ at, readBegan, bellAt })`: a read that began 10 minutes or more after the lead's `at` finds
  it as new and no bell came since that `at`. A quiet form has missed nothing.
- `read-rules.ts`: `readFrom({ heldFrom, lastCompleteAt, deepAt, rule, now })` = the later of `heldFrom` and `lastCompleteAt`
  less the overlap; once a day 7 days in place of the overlap; never further back than the platform keeps leads, and then `{
  maybeLost: { from, to } }`. `lastCompleteAt` null: `heldFrom`. `ANSWERS`: the table of Q41.1621 point 6 and Q41.1625 as data:
  what came (`not_sent` with its reason, an error class, `lost`, `route_gone`, `no_proof`, `too_old`) → cursor `keep`, `drop`
  or, where the rule says `restart`, `null`; counted or not; wait in ms (1, 5, 15, 60 minutes by the number of failures); alarm
  code or null. An unknown reason counts as an error with the cursor kept: never as success.
- `narrow.ts`: `narrow(state, outcome)`, called after 3 failures of class `unknown` on one page, gives the next range to ask or
  the end `{ skipped: { from, to }, goOnAt }`. The state is plain JSON of at most 4 KiB, is kept between runs
  (`ads_lead_reads.narrow`) and holds **both** ends known so far, the good and the bad one: after a half succeeded the bad end
  must not be forgotten. With an end (LinkedIn): halve down to 1 minute around the bad lead, skip that minute, read the rest.
  Only a beginning (Google in days, Meta in seconds): move `from` later, halving, to the earliest instant from which the list
  can be read; what lies before is skipped. TikTok: the form waits. `cutAtSkipped(range, skipped)` cuts later reads, the daily
  one too; `retrySkipped(…)` once a day until the platform no longer keeps it, then `maybeLost`. At most 100 places.
- All take `now` as text in UTC and read no clock.

## Rules that bind this step

- **Free**: only what `main` has on 22 December 2026 (`7cdb2546`). Nothing of TADK, TADH or TADS is imported, queried, copied,
  stubbed or named, not even in a comment: no `@erp/ads`, no file of `advertising/` outside `leads/`, no table `ads_settings`,
  `ads_accounts`, `ads_objects`, `ads_routes`, `ads_due`, `ads_platforms`, no feature key `advertising.*`. A platform is a plain
  string. Write "our id of the account", "the copy of the platform".
- Every function that decides takes `now` as ISO text in UTC. No file below `advertising/` calls `Date.now()` or `new Date()`
  without an argument: after the merge the server core's clock test reads this folder.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS11a: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `due.test.ts`: each line above on both sides; 1,000 keys spread over 10 % and none is late
- `read-rules.test.ts`: every row of the table; an outage of 1 hour, 3 days, 70 days at Google, 100 at Meta; a day of 23 and of
  25 hours for a platform that asks in days
- `narrow.test.ts`: 500 generated lists (seeded) with one to three bad leads at random places, for each kind of `from`: every
  readable lead outside the skipped places is read, a skipped place at LinkedIn is at most 1 minute, and it ends in at most 40
  requests for each skipped place (90 days down to 1 minute take 17 halvings); the state written as JSON and read back between
  any two requests changes nothing
- these pass: `pnpm test packages/server/test/advertising/leads/due.test.ts
  packages/server/test/advertising/leads/read-rules.test.ts packages/server/test/advertising/leads/narrow.test.ts`
- `node autobuild/steps/tadi-checks.mjs free`, `node autobuild/steps/tadi-checks.mjs scope TADIS11a` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS11a.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS11a.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS11a 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- Asking the platform, leases, jobs, pace: TADIS11b.

## Review

Look for a lead that falls between two reads: at a border of a skipped place, at a change of clocks, after a held-back time.
Compare the table with Q41.1621 cell by cell. **Before you read the builder's test, write your own generator of lists and a slow
reference for `narrow`, and run them**: nothing else checks this file independently, and a fault loses leads in silence.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
