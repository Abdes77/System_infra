# TINB4S08f: review

Blind review. My own findings were written down outside the repository before the builder's report
was opened; they are the first two sections below. One fault repaired with two tests, one test made
to prove what it claims, four faults named and not repaired (all low). No frozen contract file was
changed, by the step or by me.

## Problems found

1. **Repaired, medium. An emergency notice of a stranger stood for notices of the customer.**
   The step tells staff of an emergency in a stranger's mail by `inbox.handoff` with `emergencySeq`
   and no handover follows it. `staffTold` and `notToldYet` of `inbox/ai/reply/handoff.ts` took any
   such notice for one about the customer's waiting messages:
   - for an hour after it, the customer's own mail that the model could not answer to the last
     attempt raised no `inbox.unanswered` (`unreachable`): the customer got the fixed notice and no
     member heard. Whoever knows a Message-ID could keep that state up with one mail an hour.
   - when the stranger's run ended between its notice and its turn row, the members it had told
     were left out of the handover of the customer's next mail: a paused conversation, nobody told.

   Change: the notice now also bears `cause: 'other_sender'` (`notifyHandoff`, called so by
   `tellStranger` of `reply/commit.ts`), and `staffTold` and `notToldYet` leave out an emergency
   notice with a cause. The cause is the one of the ordinary notice, so the two count as one under
   the cap of `NOT_THE_CUSTOMER` and the ordinary notice is not raised beside it within the hour.
   Tests, both in `packages/server/test/inbox/ai/stranger-in-thread.test.ts`:
   - "an emergency a stranger wrote stands for no notice of the customer's own mail": red before
     (`expected [ [ 'inbox.handoff', 'emergency' ] ] to deeply equal [ …(2) ]`).
   - "a run cut off after it told of a stranger's emergency: the customer's handover is told all
     the same": red with the line of `notToldYet` taken out again.
   `docs/ARCHITECTURE.md` ("A stranger in the thread") and `docs/DECISIONS.md` (last line) say it;
   the comment of `INBOX_HANDOFF` in `notifications/kinds.ts` names the new use.

2. **Repaired, low (test). The batch cases did not prove that a stranger's mail is not counted as
   waiting.** With `unanswered` counted with the strangers (`job.ts`) all 13 cases stayed green,
   while the turn was then asked again about a mail of the customer that had been answered. Both
   cases "in one batch, before/after the customer's own mail" now also read the last message of the
   prompt: the customer's new mail alone waits. With the guard out both fail.

Not repaired, by number, area and severity (details went to the orchestrator):

- 3: reply job, the claim of a turn (older than this step): low.
- 4: reply job, the context a turn is built from (older than this step): low.
- 5: bookings for website visitors, how a typed address is compared: low.
- 6: notifications, the text of one notice: low (a protected test fixes it).

## Where the tree differs from the brief, and which is right

- **The model is asked of a stranger's mail, for an emergency only** (brief: asked nothing). The
  tree is right. `packages/server/test/schedule/calendars-flow.test.ts` ("an emergency in a mail
  that proves nobody is read, without the tools, and reaches the members") is exactly a stranger by
  this step's rule and wants the model to read it and a member to hear. Nothing else of that call
  is used: the turn is committed as a plain `silent` one, with no tool of a provider and with the
  booking tools refused a second time by `leadIsTheirs`. For the customer it is the better of the
  two: an emergency written from their other address reaches a person past the cap.
- **A batch with the customer's own mail is answered, without the stranger's words and without the
  booking tools; an emergency in the stranger's part is not looked for.** Right for the customer:
  the other choice lets one mail after each of theirs silence the AI. The brief asked for no reading
  of such mail at all, so nothing is lost against it; staff get the ordinary notice.
- **Migration `3734`, not `36xx`.** Right: `tenant.schedule_holds` is made in `3721`.
- **A time a person has to confirm ends the turn in a handover** (`RunMeetings.toConfirm`). Right:
  "members hear of it" would otherwise hang on the model's own choice.
- **Eight start forms with one address** give no meeting rather than one (the older rule of the
  website chat: a lead with several visitors has no booking tools). Stricter than the brief, and the
  address typed in the chat is the tested case. Accepted.
- The `stop` word still opts the thread's person out whoever wrote it, as the brief says.

## What I tried as the brief's reviewer

- **Each guard out, one at a time** (21 changes to the source, each restored): the other address
  (`other_sender`), the unproven mail in a proven thread, the words kept out of the prompt, the
  assessment, the notice in a batch, the cap of its own, the emergency once an hour, the forced
  silent turn, the day's limit, one ahead per address, the visitor flag, the handover for a time to
  confirm, the name, the plus sign, cancelled bookings, the phone number, the word at `offer_times`,
  the helper at `signals.ts`, the groups of the helper (all three places). Each turned a test red
  but the one of problem 2.
- **As a stranger:** nothing is sent, booked, cancelled, paused, handed over or marked; the reply of
  a batch goes to the thread's own address with no copy (`inbox/send/prepare.ts`), so nothing is
  learned; no reply limit is used up; staff hear once an hour and conversation under a cap of their
  own, an emergency once an hour past it. Silencing the customer for good: only by the `stop` word
  (kept by the brief) and by fault 1, now repaired.
- **As a visitor:** a fourth meeting is refused under the booking lock by the database's clock; a
  retry, a cut-off run and a cancel count more, never less; a merge moves the holds with their keys.
  A person proven elsewhere, a member and the public page are not counted and not limited. What the
  visitor types is written to the booking only when the record store takes it (same patterns), so a
  bad address cannot burn the day's count through refused records. Case, spaces, a plus sign, the
  dots at Gmail and a phone in eleven spellings compare as one.
- **As the honest customer from another address:** not answered by the AI, a member is told (once an
  hour, or by the closing notice past the cap); nobody is told only where nobody may read the
  conversation, as for every other notice.
- **Part 3:** one helper at the three places, no raised limit; 201 administrators marked and told at
  each.

## Where the builder's report and I differ

- It has no word of problem 1 or 2; both are in its own code and tests.
- Its deviations 1 to 5 are the ones I found, and I judge them as it does.
- Its finding `F-TINB4-S08f-1` (another module with the same shape as point 3) I also saw; it is
  outside this step and I did not touch it.
- Billing stages: I add and start no job. The repair is two conditions and one member of a
  notice's subject inside `inbox.reply`.

## SHARED WITH TEVL2:

none. (`extractLeadFacts`, `assessLead`, the lead settings, `decideTurn` and `ReplyContext` are as
the builder left them; its report names what it changed.)

## Copied code

Nothing was copied, by the step or by me. `libphonenumber-js` was installed before the step.

## Checks

- New files alone: 3 files, 19 passed before my changes; `stranger-in-thread.test.ts` 15 passed
  after them.
- `pnpm test packages/server/test/inbox/ai packages/server/test/schedule/calendars-flow.test.ts
  packages/server/test/inbox/marked-notice.test.ts`: 24 files, 514 passed (the readers of the two
  changed conditions, before the full run).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (31 s, 9 s,
  55 s).
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (3428 cases, 0 failed; tenant tables covered 126 of 126;
  tenant procedures covered 302 of 302; tenant jobs covered 67 of 67)`, exit 0 in 204 s.
- Full verify, one run on a test database built anew: `Test Files 2145 passed | 33 skipped (2178)`,
  `Tests 84577 passed | 62 skipped (84639)`. `inbox/ai/kpi.test.ts` passed in it (one reading, no
  second run needed). The three new files took 17.5 s of their 20 in it (1.5, 8.6 and 7.4 s); alone
  they take about 13 s. The other test files of the plan's list ran in this run and not a second
  time.

FINDINGS:

- F-TINB4-S08f-2: `packages/server/test/inbox/ai/stranger-in-thread.test.ts`, 8.6 s in the full
  verify of the review against 4.8 s in the builder's (the run as a whole 2,320 s against 2,056 s):
  the three new files stand at 17.5 s of 20 on a slow hour.

Verify: exit 0 in 2320 s
