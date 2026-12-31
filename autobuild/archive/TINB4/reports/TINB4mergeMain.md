STATUS: DONE

# TINB4mergeMain: main (d156b873f) merged into claude/final-build-tinb4

The merge is staged with `MERGE_HEAD` (d156b873f) in place. Nothing was committed, pushed or stashed. 21 files conflicted.

Verify: exit 0 in 2239 s

One full run on a test database built anew, with nothing beside it: 84,465 tests passed, 62 skipped, none failed. After it only this
report and the two verify times in `autobuild/steps/TINB4-common.md` were written.

## Read first

1. **Two readings were red** (section Results): K4 lost 1 request of 5,102 in its first run and none in its second. KINB1's full form
   stops in the test harness, on main alone too, so KINB1 is not measured in the tree.
2. **This merge changes who may act for a customer and what staff are told.** It needs the independent review by someone who did
   not see the work (points 1 to 5 below).
3. **The full verify is now near two limits**: 2,239 s against the 2,400 s of the check of TINB4S10, and K1 218 and 231 s against the 240 s of its suite.

## Joined by meaning

1. **One definition of an email's proof.** Bundle 4's, which TINB4S08c had taken word for word: `sender-proof.ts`, 3618, `stage.ts`,
   `poll.ts` and `ingest.ts` have no difference to TINB4's versions. `leadIsTheirs` (may a turn act for the lead) came in beside
   `leadProof` and `provenMail` (merges, assessments) in `lead-scope.ts`; all read the same columns.
2. **A message marked `automated`** (a forged From). No turn starts while it waits, as main has it. Its notice goes through TINB4's mechanism:
   the recipients of a handover, under the thread's lock, not beside a notice of an emergency that still waits there.
   - **It counts under the cap of 30** and is held back past it, with the closing notice. A forged From costs nothing and can bear any name, which is
     what the cap is for. No model reads such a mail, so nothing held back is known to be an emergency; the closing notice says any may be urgent.
   - **Once an hour and conversation instead of once a UTC day.** With the day, a forged mail that came after a member had answered the first
     was told to nobody until midnight.
   - The kind stays `inbox.handoff`, so main's test passes unchanged. The event `inbox.reply.left` is gone; it is `inbox.ai.unanswered` as for the other causes.
3. **A writer who opted out and has a marked message waiting** was told of by neither side's rule after a plain merge. Now they are told of as `opted_out`.
4. **Turns told only of proven senders.** They exist only when everything that waits is proven, so no emergency is kept from them. A mail that proves
   nobody gets a turn without the booking tools, told of everything. The reply turn itself records no key or fact: it only asks for an
   assessment, which reads by TINB4S08c's rules.
5. **After hours a turn gets no booking tool.** TSCH2 asked no model then; TINB4S06b does, to find an emergency, and throws the words away. A meeting could
   have been booked that the customer never heard of.
6. **The lead's live booking when the model could not answer.** Staff now hear of it in `inbox.unanswered`, in the notice of the daily limit and in that
   of an emergency told at once. The customer's fixed notice stays fixed.
7. **`decideTurn`** has main's `reach` and, last, `run` with TINB4's `leads`, `lastAttempt`, `asked`, `onEmergency`. Token and cost bookings of both sides are kept.
8. **CSV dry run.** Both sides had repaired the defaults. One path now gives every default the store would give; main's rules for legal entities and for locked required fields stand.

## Bookings in a lead merge (point 4 of the task)

- Step 2 of `leads/merge.ts` gives the merged lead's holds to the kept one (`moveCallerHolds`, new in `schedule/holds.ts`), in the change that moves the
  identities. It takes main's booking lock before any other lock, as a booking and a tenant restore do.
- A booking of a turn that began before the merge is either written first and moves, or finds under the lock that its lead is merged and writes nothing
  (`leads/merged.ts`); the customer hears that the team gets back to them.
- **When both leads have a future booking, both stand.** The kept lead is offered and books no other while either is ahead. `cancel_meeting` cancels both, as main's
  function cancels every live booking of a lead. The rule is in `docs/DECISIONS.md`.
- `merge-bookings.test.ts`: 5 tests, 3.2 s in the verify (limit 8 s). All five are red without the move, the two of the same moment without the lock, and
  the last without the question under the lock.

## The other conflicts

- Shared documents: both sides kept, ours first; two rows of `THIRD_PARTY.md` joined. `autobuild/kpi.json`: main's, then K1, K2 and K4 measured again.
- `tenant-tables.test.ts`, counted from `TENANT_TABLES`: 58 restore, 60 keep (58 without the feed's two), 2 counters, 3 transient, 3 guard.
- `quota.ts`, `contract.test.ts`, `billing-stage/matrix.test.ts`, `isolation/world.ts`, `records/src/index.ts`, `kinds.ts`: entries of both sides.
- `procedures/inbox.ts`: main's shared `takeHourlySlot`; TINB4's settings parts stay.
- No frozen contract file changed beyond main's own changes, and the check asked for no record line.

## Tests changed, and why

- `schedule/calendars-flow.test.ts` (main's): two cases expected `inbox.handoff` and silence to the customer after the last failed attempt. TINB4S06d sends `inbox.unanswered`
  and the fixed notice. They now expect exactly that, still with the meeting named to staff. The helper also checks that there is only one notice. Four cases added
  (after hours twice, an emergency in an unproven mail, an emergency after a booking).
- `isolation/schedule.test.ts` (main's): one case was red (`TSCH2 attack 13`), because the world binds the lead map and the assessment asked the scripted model too. The map is
  taken away for that group, as TINB4S08 did for TINB3's cases. No assertion changed.
- `leads/lead-fields.test.ts`: the call of `decideTurn` only.
- New: `inbox/marked-notice.test.ts` (5 tests, 4.7 s) and `merge-bookings.test.ts`. Four guards were taken out once, each turned its case red.
- None deleted, skipped or loosened, no limit raised.

## Briefs of the next steps (point 7)

- `TINB4-common.md`: section 7 on the merged code, the rebuild of the test database, how to measure KINB1 meanwhile.
- `TINB4S08d.md`: the booking tools as readers of an unconfirmed phone number. `TINB4S09.md`: attack 16 (bookings in a merge) and a seventh review point. `TINB4S10.md`: the migrations, and `e2e`
  compared with the merge base, because main moves on. `TINB4S11.md`: "Screens still open" in `docs/BUILD_REPORT.md` instead of `UI_DEFERRED.md`.
- `plan.json`: the same in the checks, main's schedule tests added, 16 attack cases instead of 15. `ab.mjs validate`: valid. Every `protect` path exists.

## Results

| What | Result |
| --- | --- |
| Migrations, `erp_dev` and `erp_test`, each twice | 28 applied, then 0; a new `erp_test`: 189 |
| `server/test/{inbox,schedule,notifications,isolation}` | 5,343 passed, 1 failed (`TSCH2 attack 13`, repaired; green in the next run and the verify) |
| `db`, `api-contract`, `permissions/test/matrix`, `config/test/templates`, `records`, and the server's procedures, limits, csv, ai, billing-stage | 20,355 passed, 4 skipped |
| `--only typecheck`, `--only lint`, `--only check` | exit 0 |
| K1 | 0 leaks, 3,424 cases, tables 126 of 126, procedures 302 of 302, jobs 67 of 67; twice |
| K2 | 19,594 of 19,594 |
| K4 | **first run red: 1 failed of 5,102**; second 0 failed of 5,106; no job lost in either |
| KINB10, KINB11, KINB14 | 97.1 %; 0 member values overwritten; 0 weak and 0 closed pairs merged |
| KINB1 | **red**: "still busy after 200 passes", on main d156b873f alone too |

- **K4's lost request**: an `update` on build A got `read ECONNRESET` in the rehearsal's proxy at the second of the switch, when API A was being stopped. By
  the code of `tools/rehearse/proxy.mjs`, a request already handed to A on a kept-alive connection can meet A's shutdown. That is read, not reproduced. It is the shape of F-TINB4-S01-3.
- **KINB1**: main's T09E gave the test's tenants `webhooks.core`; the first batch then needs more passes than the harness allows (250 with TINB4's assessment job).
  With that number raised for one reading, and put back: 0 lost, stored p95 2,695 ms, ingest p50 53 ms. The short form in the verify is green.

FINDINGS: F-TINB4-mergeMain-1: packages/server/test/inbox/kpi.test.ts with INBOX_KPI=1 ends in "runJobsUntilIdle: still busy after 200 passes" on main d156b873f alone, since T09E granted `webhooks.core` there; KINB1 cannot be measured. For the keeper.
FINDINGS: F-TINB4-mergeMain-2: `pnpm kpi:k4 --gate`, 1 of 2 runs lost one request at the switch (`update`, build A, 502 "proxy: A failed: read ECONNRESET"); same shape as F-TINB4-S01-3.
FINDINGS: F-TINB4-mergeMain-3: `pnpm kpi:k1 --gate` takes 231 s, and 218 s on a new test database, of the 240 s of its suite (`tools/accept/suites.json`); main stood at 191 s (board order 166).
FINDINGS: F-TINB4-mergeMain-4: the full `pnpm verify` takes 2,239 s; the check of TINB4S10 in `autobuild/plan.json` stops at 2,400 s.

## Open points

- The independent review (Read first, 2), and its row in `autobuild/FABLE_OWED.TINB4.md`.
- Between steps 2 and 3 of a merge (well under a second) a handover in the merged lead's conversation does not name the meeting, because the conversation still names the old lead.
- A held back notice does not name a live booking; the booking is in the calendar and on its record.
- `docs/DECISIONS.md` has nine lines on this merge; chain session A should know the changed notice of a marked message, which was the bundle's rule.

UI_DEFERRED: none.
