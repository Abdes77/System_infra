# TINB4: what every step shares

Read this file whole beside your brief. Where they differ, your brief wins.

## 1. The gate and the full verify

The gate does not run `pnpm verify`: with every test passing it takes 2,900 to 3,550 s on these
4-CPU containers since the merge of main 44bf6a0d12 (section 7; main's own runs of 25 December: 2,943 to 3,435 s, track TEVL2's on
a merge of main: 3,541 s; ours was 2,239 s before), against a gate limit of 1,000 s (`autobuild/COORDINATION.md` section 7,
`autobuild/CHAIN_C.md` difference 8). Plan about an hour for one run. The gate runs instead:

1. your step's new test files (all must pass, none skipped or `todo`), then the time budget: they
   take at most 20 s together in the full verify you ran (`.tmp/tinb4-verify-<step id>.json`; when
   that file is gone, in the gate's own run);
2. the existing test files your change could break, and your brief's other checks;
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`;
4. a check that your report holds the line `Verify: exit 0 in <n> s`.

**You run the full `pnpm verify` once, to its end**, when the work and the rest of the report are
done. It contains typecheck, lint and check. Run nothing beside it (no test, build, server or second
run): tests fail under load. With `ID` your step id:

0. With no test and no server running, build the local test database anew first (board order 165; it
   takes under a minute, and a full one turns tests of other tracks red):
   `su postgres -c "dropdb --force erp_test"; pnpm db:setup && pnpm db:migrate --target test`.
1. Start it detached (the command returns at once):
   `pg_ctlcluster 16 main start; ID=TINB4S01; mkdir -p .tmp && rm -f .tmp/tinb4-verify-$ID.* && setsid nohup bash -c 's=$(date +%s); pnpm verify > .tmp/tinb4-verify-'$ID'.log 2>&1; c=$?; [ $c -eq 0 ] && cp .tmp/verify/vitest.json .tmp/tinb4-verify-'$ID'.json; echo "exit $c in $(( $(date +%s) - s )) s" >> .tmp/tinb4-verify-'$ID'.log' >/dev/null 2>&1 &`
   The copy is needed: every later `node tools/verify.mjs`, also with `--only`, empties `.tmp/verify/`.
2. **Do not wait for it** (`autobuild/handoff/START_29DEC.md`, last section). Leave the first line of the
   report at `STATUS: DONE`, add the line `Verify runs: <log path>` and end your turn with "verify runs", the log path and the process id. The
   session waits for the last line `exit <code> in <n> s` and changes no file under test meanwhile. A
   reviewer never runs a full verify: it reads, runs the tests of what it doubts once the run is over, and
   names the ones it wants run.
3. What it printed decides (the session acts on it; for a red run it starts a fresh builder with the failing part of the log):
   - `exit 0`: the session adds the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report as its last
     change. It is written only after such a run, without exception.
   - A test of this track, or one your change broke, typecheck, lint or check is red: repair the code
     and run again. Never loosen a test.
   - Only tests outside the track are red: run each alone (`pnpm test <file>`). Passing alone means
     load: write a `FINDINGS:` line (section 2) and run the full verify again.
   - The run ended only on an overall time limit (a tool, the container, a `timeout` around it) with
     every test that ran passing: run it again. Report it as it happened ("stopped at the limit
     after <n> s, no test failed"), never as `exit 0`.
   - No green run after four, or an outside test that fails alone too: `STATUS: BLOCKED` with each
     red test, the runs, and its lone run.

**From TINB4S08j on GitHub's run takes its place** (order 1031 of 29 December 2026; `autobuild/handoff/START_29DEC.md`, last section): every
job green on the pushed head of the track's draft pull request, which holds exactly the step's code. The session starts it and
adds `Verify: every job green, GitHub run <id> on <full commit id>`; a builder starts none. When a run waits longer than 20 minutes for a
machine it is cancelled and the local run above takes its place.

No limit is raised, no test removed, loosened, skipped or retried, no timeout added
(`docs/HOWTO.md`, "Keep pnpm verify under its limit"). Before you finish, no vitest, verify or server
process you started still runs. Commands of your brief marked "background" are started the same way.

## 2. Ids that carry the track

- **`FINDINGS:` lines** of a report (a problem or flaky test outside the track, a timing near a
  limit): `F-TINB4-<step number>-<n>` first, as in `F-TINB4-S04-1: packages/…/x.test.ts, "<test>",
  red in 1 of 2 full runs, passes alone`. The orchestrator copies them into `autobuild/FINDINGS.md`;
  you do not write that file.
- **Security findings** (`docs/security/findings.json` and its lock; only TINB4S09 and TINB4S10 may
  add one): `F-TINB4-1`, `F-TINB4-2` and on. Since TINB2 `tools/checks/findings.mjs` accepts an id with
  the track id in it, as `F-TINB2-1`.
- **An item of `docs/HUMAN_TODO.md`**: `9.TINB4-<n> (from <step id>, track TINB4) **…**`. Only the
  item an open security finding cites has digits after the dot, because the check still reads `item
  <n.n>`: the numbers of the track's migration block, first `9.3630 (from TINB4S09, track TINB4) **…**`.
- KPI ids are `KINB10`, `KINB11` and `KINB14`; no new ones.

## 3. Rules that are on main since 22 December 2026 (or easily missed)

- SQL in product code never names `tenant.outbox` or `tenant.audit_log`: use `commitChange`,
  `enqueueJob` and, for a read, `OUTBOX_SOURCE` / `AUDIT_LOG_SOURCE` of `@erp/db` (check
  `log-tables`; tests may name them).
- An AI turn runs on the tenant's route: `routeOf(features)` of `packages/server/src/ai/route.ts`,
  passed as `route` (a tenant with `ai.route_eu` is served in the EU or not at all).
- TINB2 (WhatsApp, Messenger, Instagram, chat widget) is merged into this branch (section 5), and so is
  main of 25 December 2026 (section 7), with matching rows by a field (T09F, part 40): use them. Lead
  finding (part 39: `packages/finder`, `tools/finder`) is another track's: port or import nothing from it.
- `docs/DECISIONS.md` is very large: `tail -n 20` and append at the very end, never open it whole.
  Every reuse line has the form `- TINB4 (<date>), <step id>: reuse existing <thing> instead of port …`.
- The source `cs-src` in the scratchpad can be gone after a container change; then `git clone
  --depth 1 --branch claude/autobuild https://github.com/Abdes77/customer-support` into a scratch
  folder and check out `5e75fe36b576617e6b0c1c77781239d5c18196c1`, or read single files with `gh api`.

## 4. Reviewers

Run the step's new and existing test files, its other checks and the three `--only` phases. When you
changed product code or a test, also run the full verify as in section 1 (same file names) and write
its `Verify:` line into your review report; when you changed nothing but documents, not. For
"Rules for reviewers" 4 of `autobuild/RULES.md` ("keep the verify command passing") this is enough.

## 5. TINB2 is merged in: what a key typed by a website visitor may do (23 December 2026)

The finished track TINB2 (b9abb275c) is merged into this branch; `autobuild/reports/TINB4mergeTINB2.md`
says how. Its code is here to be called, never written again. Its rules on typed keys are security
rules (`docs/DECISIONS.md`, the lines `TINB2 merge repair` and `TINB2 review repair (F-1)` to `(F-4)`;
`docs/ARCHITECTURE.md`, "Who a lead joins, and what reaches across it").

| What | Where | Use it for |
| --- | --- | --- |
| `UNPROVEN_KEY_CHANNELS` (today `widget`), `VERIFIED_KEY_KINDS` (built from it), `provenIdentitySql(alias)` | `inbox/leads-resolve.ts` | whether an identity or a key is proven; no second list, no own test of a channel kind |
| `tenant.inbox_identities.channel_kind` (3616) | written by the ingest | the kind of an identity, also after its channel was removed |
| `leadScope(db, conversationId, leadId)` → `{ whole, conversationIds, name, channels, keys }`, null without a thread; `SCOPE_IDENTITIES_SQL` | `inbox/lead-scope.ts` | which conversations of a lead are this conversation's person |
| `leadPeople(db, leadId)` → `{ identities, proven }` | `inbox/lead-scope.ts` | whether the lead is a proven person's |
| `leadTimeline(…, { among })` | `inbox/leads.ts` | the messages of those conversations only |
| `leadsHolding(tx, keys, verifiedHere, except)`, `ResolvedLead.others` | `inbox/leads-resolve.ts` | the other leads that hold a key, for suggestions |

1. **The join stays.** A new widget visitor joins the lead whose key they typed, for the members to
   see (design 13 L2, L6), a lead that proved the key before one where it was only typed. Whoever
   proves a key later on another channel never lands on a visitor's lead: they get their own, and the
   pair an `unverified_channel_key` suggestion for a member. A reviewer does not undo that.
2. **Nothing a visitor only typed acts without a member.** On a lead with a proven identity
   (`leadPeople(…).proven`) the messages of a widget visitor are not that person's, unless a member's
   merge confirmed that visitor (4), which `leadScope` answers: they never reach the
   model with that person's messages, they give no facts, keys, score or status to the lead's record,
   and that person's messages are never used to answer the visitor. This narrows "the lead's whole
   history" of QINB.67; TINB4S06 writes the line in `docs/DECISIONS.md`.
   On a lead with no proven identity each visitor is a scope of their own (a second one who typed the
   same address counts as someone else): an assessment reads the scope of the conversation it was asked
   for and no other, and an email or phone from it goes to the lead's record only while that visitor is
   alone on the lead (`identities === 1`), as the ingest does.
3. **A key found in a conversation is no proof, anywhere** (`source = 'conversation'`): every statement
   that takes a row of `tenant.inbox_identity_keys` for proof says `source = 'channel'`. Today those are
   `SCOPE_IDENTITIES_SQL` (both sides), the keys of `leadScope`, `leadsHolding` and `ensureLead`.
4. **A merge a member confirms widens the scope; TINB4S04 builds that**, in `lead-scope.ts` itself.
   Until then the AI keeps the two sides of such a merge apart, which is safe.
   **Two proven people are not joined on a visitor's word unnoticed.** A visitor on A's lead who types B's
   phone (or whom B follows) pairs A and B with `unverified_channel_key`, and what A wrote about B with
   `conversation_key`; the suggestion stays (the owner of an email and a WhatsApp lead is found no other
   way), but A and B may be strangers, and joining them lets the AI tell each what the other wrote. So a
   suggestion with one of these two reasons whose leads are both proven (`leadPeople(…).proven`, read when it
   is shown or accepted, never stored), and whose pair has no `shared_channel_key` row, is *between
   strangers*: the list says so and `startMerge` refuses it until the member confirms that they are one person.
5. **The event `inbox.thread.human_replied` can come twice for one reply** (`docs/ARCHITECTURE.md`, "The
   Meta route"). Nothing of this track subscribes to it; a step that does accepts the repeat.
6. **A website visitor in a test is a real one.** The widget adapter exists, so no test seeds a `widget`
   identity by hand: `stageInbound` on `addChannel(t, 'widget')` and `ingestStaged`, as `byWidget` of
   `packages/server/test/inbox/ai/lead-scope.test.ts`; or, where the way in is the subject, the public
   routes with `postSession` and `postMessages` of `packages/server/test/inbox/widget/http-support.ts`.

## 6. KINB1: the ingest is at its limit

KINB1 (600 messages, p95 from the webhook to the stored record at most 5 s) stood at 4,188 ms when TINB2
closed, 0.8 s under its target. The reading follows the machine: on the container of the merge it was
5,346 and 5,304 ms on the merged code and 5,382 ms on TINB2's own tree at one time, and 2,907 against
2,791 ms an hour later, so only readings taken in turn compare. The merge itself added nothing
measurable. Each message waits for the ingest runs of its batch, so 1 ms more in one run is about 45 ms
at the p95. So a step that touches `ingest.ts` (TINB4S04) or adds a job on `inbox.message.stored`
(TINB4S07b):

- adds no transaction and no record-store call to a message that needs none: put a read into a
  statement that runs anyway, and queue events in a change that is written anyway;
- measures, alone on the machine, three times before its change and three times after it, in turn:
  `INBOX_KPI=1 pnpm test packages/server/test/inbox/kpi.test.ts --silent=false 2>&1 | grep 'KINB1 '`
  (about 3 minutes each; "before" is the tree at the step's start, taken with `git archive HEAD` into the
  scratchpad and `pnpm install --offline`);
- writes the six stored p95 and `inbox.ingest` p50 into the report, and one row into
  `docs/KPI_LOG.md`. A median `inbox.ingest` p50 more than 10 % over the one before (about 6 ms, over the
  spread of the runs) is repaired, not reported. A p95 over 5 s that the tree before it has too at that
  hour is a `FINDINGS:` line, not a reason to stop.

Since main was merged in (24 December) the full form ends in `runJobsUntilIdle: still busy after 200 passes`, on
main's own tree too: T09E gave the tenants of that test `webhooks.core`, which makes 225 passes and more of the
first batch (finding `F-TINB4-mergeMain-1`, for the keeper). Until main repairs it, measure "before" and "after" in two copies
in the scratchpad (`git archive HEAD`, and the same with your files laid over it), with `DEFAULT_MAX_PASSES` of
`packages/jobs/src/testing.ts` at 1000 in both copies and never in the tree. So measured, the merged tree read
a stored p95 of 2,695 ms and an `inbox.ingest` p50 of 53 ms, 0 lost.

The command is not in the gate: a slow hour of these machines turns it red for the tree without the
change too, so it would say nothing about the step. The gate runs the short form
(`packages/server/test/inbox`).

## 7. main is merged in (d156b873f, 24 December 2026, and 44bf6a0d12, 25 December 2026)

`autobuild/reports/TINB4mergeMain.md` (the first) and `autobuild/reports/TINB4mergemain2.md` (the second; mind the small m) say how the two were
joined. What is main's and what is ours: `git diff $(git merge-base origin/main HEAD)`. What a step meets from the first:

| What | Where |
| --- | --- |
| The proof of an email's sender, one definition | `inbox/email/sender-proof.ts`, migration `3618`, `provenMailSql` of `inbox/leads-resolve.ts`; its readers: `leadProof`, `leadScope`, `unheardMail` (merges and assessments) and `leadIsTheirs` (the booking tools) of `inbox/lead-scope.ts`, `messageStates` of `inbox/ai/reply/generate.ts` |
| The booking tools of a reply turn | `inbox/ai/tools/{providers,schedule}.ts`: only for a lead whose person is known to write, and never in a turn after hours that is asked for an emergency only |
| What a turn with those tools is told | `ReplyContext.toldWithTools`: nothing of an unproven sender. A mail that proves nobody gets a turn without them, which is told all of it, so an emergency in it is seen |
| `decideTurn(tenantId, context, mode, signal, route, reach, run)` | `reach`: `{ db, features }`; `run`: `leads` (the settings when leads are assessed), `lastAttempt`, `asked`, `onEmergency` |
| A message marked `automated` (a forged From) | no turn while it waits (`gatesHold` of `reply/claim.ts`); staff are told by `inbox.handoff` with the cause `marked`, once an hour and conversation, under a cap of 30 of its own, so that forged mail holds back no other customer's notice (`reply/handoff.ts`). No assessment hears it either (`unheardMail`) |
| The lead's live booking in a notice | `HandoffNotice.bookingId`, `inbox/ai/reply/meeting.ts`: in `inbox.handoff` and in `inbox.unanswered` |
| Bookings in a merge | step 2 of `leads/merge.ts` calls `moveCallerHolds` (`schedule/holds.ts`) under the booking lock, which it takes first; `leadMergedAway` (`leads/merged.ts`) refuses a booking for a lead merged meanwhile. A lead with several live bookings: the AI cancels none (`schedule_several_bookings`), it names them and hands over |

- `calendarBusy` is a required input of `scheduleSlots`, `scheduleSearch` and `bookSlot`.
- A fake a test closes gives the shared one back; lint refuses a promise in a test that is neither awaited
  nor returned; no procedure is named `bind`, `valueOf`, `toString` or `toJSON`.
- K1 runs with a configuration of its own. A new file under `packages/server/test/isolation` is named in a
  list of `tools/kpi/k1-selftest.mjs` or in its `LEFT_OUT` with a reason; add cases to an existing file.
- The scripted model of an isolation case that counts its calls is asked by `inbox.leads.assess` too,
  because the world binds the lead map: take the binding away for those cases, as `isolation/inbox.test.ts`
  (TINB3) and `isolation/schedule.test.ts` (TSCH2) do.
- Builder rule 16 of `autobuild/RULES.md` is another one now: a feature's screen is built with it, and
  no new row goes into `autobuild/UI_DEFERRED.md`. The three screens of this track (the assessment
  panel with 'Assess now', possible duplicates with the merge dialog, the lead qualification settings)
  come in a second run of TINB4, on TUI17 and the shell of TUI01, which are in main now. No step of this run builds one; a
  step that finds something they need writes a `UI_DEFERRED:` line into its report, and TINB4S11 collects
  them. The first load, the client and the screens are not touched.

And from the second:

| What | Where |
| --- | --- |
| Every job says what it does for an account that is not open: `account` is `waits`, `drops` or `records` | `packages/jobs/src/account.ts`; named at `defineJob` for a new job (check `job-account`), for the older ones in `packages/server/src/jobs/accounts.ts`; `packages/server/test/jobs/accounts.test.ts`. `inbox.leads.assess` waits, `inbox.leads.merge` records |
| A job that asks a model asks `refuseAiCall` first (the month's tokens, then the day) | `packages/server/src/ai/allowance.ts`; `docs/HOWTO.md` |
| A caller from whom the text of messages is hidden is told nothing of a sender's proof (`senderProven` null) | `hidesText`, `messageItems` of `inbox/leads.ts`; `packages/server/test/procedures/inbox-sender.test.ts` |
| A new tenant table or column has its line in the export's lists | `packages/server-admin/src/lifecycle/export-columns.ts`; `packages/server/test/export/export-secrets.test.ts` |
| A stored limit of 0 allows none; "no limit" is the key not being there | `isLimitValue` of `packages/config/src/limits.ts` |
| A test file that builds an index concurrently has a database of its own | `ownDatabase()` of `packages/db/test/migrate/support.ts` |
| An address is parsed with `parseUrl` of `@erp/egress` or `new URL` in a `try`, never `URL.canParse` | check `url-can-parse` (tests and tools too) |

- Lint refuses a promise that is neither awaited nor returned in product code too.
- Builder rule 17 of `autobuild/RULES.md` ("Blocks first") and the settings registry hold for the second run's screens.
- The client's first load has about 2 kB left of its 350 kB (K6): a step that adds to the contract adds no text and no import there.
- Free migration: tenant `3639` (`3630` to `3638` and `3734` are used).
