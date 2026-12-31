# Review of TINB4S08b

Four problems found and fixed. My findings were written down before I opened the builder's report.

## Found and fixed

1. **An emergency cut off in a website chat could tell staff twice** (serious: a second email per emergency, and office hours unlike after hours).
   In office hours the attempt that broke off sent `inbox.unanswered`, and the retry that succeeded sent `inbox.handoff` as well.
   After hours the first attempt hands over itself, so there was one notice. An ordinary `inbox.unanswered` of the same hour could
   also keep the emergency from being told.
   Fix: the attempt that breaks off tells staff by `inbox.handoff` (`tellEmergency` of `reply/commit.ts`), with the message number in
   its subject. A handover within the hour leaves out the members who were told, while those messages are still unanswered
   (`notToldYet` of `reply/handoff.ts`). Checked per member, under the thread's row lock. What the writer hears, the retries and
   the other channels are as they were.
2. **An emergency could still end under the cap when its reply could not be written** (serious: binding point 1). When the
   channel's daily limit of messages refused the reply, or the writer opted out during the call, nobody was told on that attempt. A
   retry past the AI limit was then held back by the cap. Both cases now tell staff at once in the same way.
3. **`startMerge` compared nothing when its caller left `peopleKey` out** (permissions; no wrong caller existed). It takes no
   `peopleKey` any more (a type error) and is for server code. A member's request goes through the new `startMemberMerge`, whose
   `peopleKey: string | null` cannot be left out; `inbox/leads/api.ts` uses only that. It is a separate function because the
   protected `merge.test.ts` (lines 1611 and 1675) confirms strangers through `startMerge` without a key. `merge.test.ts` passes unchanged.
4. **No test proved the cap under parallel runs.** New case "runs that overlap do not pass the cap together": eight changes, each
   held between reading the count and its first notice until every other one has read the count too or waits for the lock.
   **With the lock: green 10 of 10. With the lock taken out: red 10 of 10** (8 notices instead of 5 each time).
   It calls `notifyUnanswered` in eight real transactions, not the whole reply job; the case of 30 chats runs the job.

New cases for 1 and 2 in `notice-cap.test.ts`: "nor does the attempt that succeeds after it tell staff again, in office hours as
after hours", "a later handover, of messages after the ones staff were told of, is told", "an emergency whose turn cannot be written,
or whose writer opts out meanwhile, is told at once". On the step's own reply code these three and the changed case were red.
The existing case "also when the call breaks off after it ..." now expects the kind `inbox.handoff` instead of `inbox.unanswered`; it
still asserts one notice that is not held back. For 3, `people-key.test.ts` has a case that only `leads/jobs.ts` calls `startMerge`.

Also changed: two places in `docs/ARCHITECTURE.md`, two lines at the end of `docs/DECISIONS.md`.

## The brief's questions

- **Can staff miss something without a sign?** Not through the cap: a chat held back always gives or updates the closing notice of the same recipients.
  Past the daily AI limit no model runs, so an emergency among the chats held back is not recognised; the closing notice and the
  writer's safety notice cover it.
- **Can the cap be passed?** Not by parallel runs or several workers: count and notice are under one tenant lock in the database.
  Not by the turn of the hour: the hour is any 60 minutes. A conversation counts once per cause.
- **Can a visitor silence other channels?** No. The cap is read only for website chats and counts only those. A flood does push
  other website chats into the closing notice, as designed.
- **Can a confirmation join people the member did not see?** The key is compared under the locks of both leads, and only the
  identities it was made of are confirmed. Someone who joins a lead later is on the merged lead but not confirmed, so the AI keeps them apart.
- **Does `peopleKey` tell anything?** It is a SHA-256 over ids, listed only for two leads the caller can read. A refusal carries it
  only after the update right on both was checked.

## Left as it is

- The closing number counts the chats held back in that hour, also ones answered since. A chat that had its own notice for
  one cause and is held back for another counts too. Both err towards more attention.
- A pair without any suggestion is never "between strangers" (TINB4S04), so merging it asks for no confirmation.
- The notice of a cut-off emergency says the AI handed the conversation over, while a retry may still answer.

## Runs

- `packages/server/test/inbox/ai`, `inbox/leads`, `notifications`, `inbox-leads.test.ts` and `notice-cap.test.ts`: 47 files, 1,011 passed.
- The other existing test files of the plan's third check ran inside the full verify, not on their own.
- `--only typecheck`, `--only lint`, `--only check`: ok. `pnpm kpi:k1 --gate`: 0 leaks, 2614 cases, procedures 238 of 238.
- Full verify: 58,674 tests passed, 0 failed, 50 skipped (none in the two new files). The two new files took 15.9 s of their 20 s.
- No frozen contract file changed, no file copied, no server or test process left running.

Verify: exit 0 in 1675 s
