# TINB4S08g · Files from outside stop at the workspace's storage limit, and no customer's message is lost for it

**If you review this step: do not open `autobuild/reports/TINB4S08g.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

## Read

`autobuild/steps/TINB4-common.md`; `packages/server/src/kept-files/storage.ts` (`storageLeft`, which has no caller yet, also not in main) and its test; `packages/server/src/limits/quota.ts`; `docs/HOWTO.md` "Attach a file from a job";
`packages/server/src/inbox/widget/service.ts` (`startUpload`; `loadChannel` reads the runtime row, but `FoundChannel` does not carry its limits yet); `packages/server/src/inbox/media.ts`, `inbox/meta/media.ts` (checks the declared size only), the attachments of an email in
`inbox/email/normalize.ts` (`keepAttachments`) with its caller `inbox/email/poll.ts`; every other place of `packages/server/src/inbox/**` that stores a file (search for them, name them in the report); how a job reads the runtime row: `tenantFeatures` in `inbox/send/job.ts`;
for 6: `packages/server/src/notifications/kinds.ts` (`INBOX_HANDOFF`, `INBOX_UNANSWERED`), `notifications/locales/en.json`, `tellStranger` in `inbox/ai/reply/commit.ts` and `notifyHandoff` in `inbox/ai/reply/handoff.ts` (both to be read only).

## Outcome

1. **A website visitor's upload asks the storage limit** before a file row is written or a link signed, with `storageLeft` and the limits of the runtime row the service already reads. Past the limit the visitor gets a refusal in the shape the widget route already
   uses, which tells nothing of the workspace's limit, numbers or plan. Starts at the same moment do not pass it together by more than the unsent uploads a session may have; say in the report what bound holds.
2. **An attachment that comes with a message asks the same** (email, WhatsApp, Messenger, Instagram). Past the limit the message itself is stored, assessed and answered as always; only the file is not kept, and the message says so to the members with a text of
   the catalog, by the way a refused or failed attachment is already shown. It is not tried again for ever; whether a later attempt keeps it once there is room follows what the media job does today with a failed file (say which). Nobody is flooded with notices.
3. **A customer's message and the lead it makes are never refused for a full `records.count`.** That is a decision and not a gap: a customer who writes must not be lost because the plan is full. A line in `docs/DECISIONS.md` says it, and that members' own ways of
   creating records keep asking. No code for it.
4. Without a limit, and where limits only observe, nothing changes. An ordinary message without a file costs no further read (KINB1): a job's context has no limits, so the runtime row is read only when there is a file to store.
   "Without a limit" is a workspace whose limits have no such key. A stored limit of 0 is a limit that allows none (`isLimitValue` in `packages/config/src/limits.ts`): every file from outside is refused there, and every message still kept.
5. `docs/ARCHITECTURE.md` says 1 to 3 and 6 in the places that describe them.
6. **The notice about a stranger's emergency has a text of its own** (F-TINB4-S08f-6). An `inbox.handoff` whose subject has `cause` `other_sender` says today that the AI stopped answering this customer, which is not so. It gets its own title and body from the catalog
   (`notifications/locales/en.json`, the title also as `.noRecord`): an urgent message came into this conversation from somebody who is not proven to be the customer, the AI goes on answering the customer, please read it now and act yourself. Every other
   `inbox.handoff` (a handover, an emergency of the customer, `marked`, the notices of meetings) keeps its text, and who is told, when and how often does not change.

## Owns

- The source files named under Read (but for those to be read only, `storage.ts` and `quota.ts`) and `packages/server/src/inbox/locales/en.json` (with what its checks ask for), `docs/{ARCHITECTURE,DECISIONS}.md`
- `packages/server/test/inbox/inbound-storage.test.ts` (new, at most 20 s); `packages/server/test/isolation/inbox.test.ts`: added cases only
- `packages/server/test/schedule/calendars-flow.test.ts`, for 6 only and in the same commit as the text: the expectation at the end of "an emergency in a mail that proves nobody is read, without the tools, and reaches the members" names the new body; the other uses of `BODY` stay

## Do not change

- `storageLeft`, `quota.ts`, the member's own upload, the widget's limits per session, every other test; `extractLeadFacts`, `assessLead`, the lead settings, `decideTurn` and `ReplyContext`, on which track TEVL2 builds: name any change to one of the five in your report under `SHARED WITH TEVL2:` (or "none").

- Nothing that sends to a customer or asks a model starts outside a job (`runJob`), which holds the rule on the workspace's billing stage: every job has an `account` (`waits`, `drops` or `records`; `packages/jobs/src/account.ts`), named at
  `defineJob` for a new job (the check `job-account`), for the older ones in `packages/server/src/jobs/accounts.ts`. No job's `account` changes here. For every job this step adds or changes, the report says in which billing stages it runs.

## Done when

- 1 and 2 (for the widget through its public routes, for email through the poll's own path, for one Meta channel through its webhook) each have a test that was red before the repair; the report quotes the red line and says of any that was green from the start that it was.
- Also shown: just under, at and past the limit; a workspace without a limit and one that only observes; the limits of A never read for B; the message with a refused file is there and gets its answer; the refusal to the visitor holds no number; the job that ran twice; a limit of 0.
- 6: the title and body of the new notice in `inbound-storage.test.ts`, or in `calendars-flow.test.ts` as above, and that a customer's own emergency and a `marked` notice keep theirs.
- The checks of `autobuild/plan.json` for this step, and the full verify of `TINB4-common.md`.

## Out of scope

- Record limits in workflows and calls of scheduled imports (chain F has them); a screen.

## For the reviewer (independent: you did not see the work)

As a visitor or a sender of mail: store bytes past the limit (many sessions, a declared size smaller than what is sent, an upload started and never sent, a file inside a mail, a sticker or voice message, a retry). As a customer of a workspace that is full: is your
message lost, late or unanswered? As a member: do you see that a file was not kept? Does a refusal tell an outsider anything of the workspace? Is each `inbox.handoff` still true of what happened? Take each guard out and see its test fail.
