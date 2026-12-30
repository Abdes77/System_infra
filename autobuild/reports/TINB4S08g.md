STATUS: DONE

TINB4S08g: every file that comes into the inbox from outside asks the workspace's storage limit, and past it only the file is left out, never the message; the notice about a stranger's emergency has a text of its own.

## What was built

- `packages/server/src/inbox/storage.ts` (new, small): `inboundRoom` (the attachments of messages) and `visitorRoom` (a visitor's upload). Both ask `storageLeft`; neither has a rule of its own.
- **Every place of `packages/server/src/inbox/**` that stores a file** (searched: writers of `tenant.file_objects`, callers of `storeSystemAttachment`, `keepAttachments`, the object store): `inbox/widget/service.ts` `startUpload`; `inbox/media.ts` `fetchMedia` (WhatsApp, Messenger and Instagram: pictures, stickers, voice messages, documents); `inbox/email/normalize.ts` `keepAttachments` (called by `processEmail` of `inbox/email/poll.ts` only). There is no other. `inbox/meta/media.ts` stores nothing and is unchanged: the size it checks is the declared one, and the limit is asked with the bytes that came.
- **The bound for visitors.** A start asks inside the change that writes its row, under a lock of the workspace, and counts the unsent uploads of all visitors in, so starts never pass the limit together, from one session or many. What can still pass it: uploads started while there was room and sent after attachments of messages or members' files filled it. That is at most the unsent uploads of ALL visitors together, which had room when the last of them started (corrected by the review: this said the 3 of one session). They are not asked again when they are sent, because a refusal there would lose the message. An upload never sent holds its room for other visitors until the sweep ends it, after more than 24 hours. Where the limits only observe, no lock is taken and the count is written after the change (review).
- **The bound for messages.** The poll of a workspace takes its files one after the other. Runs of `inbox.media.fetch` at the same moment can see the same room and pass the limit together, each by one file of at most 25 MiB; the next question reads the real sum. The brief asks no bound here; it is in `docs/ARCHITECTURE.md`.
- **A later attempt.** As a file that failed for good today: it is not tried again when there is room later. Since the review a refused file ends its run while others of the message are still to fetch, so a later attempt does not download it again; a run cut off before that mark or the note was written asks anew. When the limits cannot be read, the run is tried again, and on the last attempt of the media job the file is a note (review). In a probe the event of a finished message was run again with room: the message stayed as it was, and the stored file, which no record holds, is one `files.sweep` removes after 24 hours, as before this step.
- **The note** is the existing `message.attachmentNotStored`, once per file; no notification is sent, so nobody is flooded. It names no reason on purpose: the AI answers the customer from that body, and a visitor reads theirs back. So `inbox/locales/en.json` did not change.
- Outcome 3 (`records.count`): the line in `docs/DECISIONS.md` and in `docs/ARCHITECTURE.md`; no code.
- Outcome 6 (the title reworded by the review to "Urgent message from an unconfirmed sender in {record}"): `inbox.handoff.title.other_sender`, `.title.other_sender.noRecord`, `.body.other_sender`; `strangerText` of `notifications/kinds.ts`. Who is told, when and how often is unchanged.

## Done when

1. **Outcomes 1 and 2, red before the repair.** `packages/server/test/inbox/inbound-storage.test.ts` ran with the five changed source files as they are at `HEAD`: `14 failed | 20 passed (34)`; then `34 passed (34)`. The review added ten cases: `44 passed (44)`.
   - The widget, through `POST /api/inbox/widget/session` and `/messages`: `one byte past the limit`, `past a limit of 0`: `expected 200 to be 401`; five visitors at one moment with room for three: `expected [ 200, 200, 200, 200, 200 ] to deeply equal [ 200, 200, 200, 401, 401 ]`.
   - Email, through `pollEmail`: `expected { body: 'The roof', files: 1 } to deeply equal { …(2) }`; three files with room for two: the same with `files: 3`.
   - WhatsApp, through the signed webhook, the ingest and the media job: `expected { body: 'The ceiling', files: 1 } to deeply equal { …(2) }`; also with a declared size of 1 byte.
   - Green from the start, because they say what must not change: under and at the limit, without a limit, only observing, at most 3 unsent uploads a session, the two "the customer is answered, and nobody gets a notice of it" (the message was answered before too, with its file), the texts of every other `inbox.handoff`.
2. **Also shown**, in the same file: just under, at and one byte past the limit, a limit of 0, no limit and observe, for each of the three ways; the message with a refused file is stored with its note and `runReply` answers it; the refusal equals the one for a token that is none, and holds no number but its status, and the visitor's text after it is taken; the media job run twice writes one note, and a second poll stages nothing twice; a mail without a file never asks for the limits, one with three asks once. Added by the review: the message is assessed; a refused file is not fetched when there is room later (the earlier case ran nothing after the limit was lifted); one run of the media job reads the limits once; what happens when they cannot be read; the bound of the unsent uploads; the observe case.
   The limits of A never read for B: `packages/server/test/isolation/inbox.test.ts`, "TINB4S08g: the storage limit and the files of A are never read for a file from outside of B, nor B's for A" (both directions, visitor's upload and attachment). Written after the repair and not run on the old code.
3. **Outcome 6**: `inbound-storage.test.ts`, `inbox.handoff`: title and body of the new notice, with and without the label; a handover, a customer's own emergency, a `marked` notice and the notice of a meeting keep theirs. `calendars-flow.test.ts`, "an emergency in a mail that proves nobody is read, …", names the new body; red with the old `kinds.ts`: `expected 'The AI stopped answering this custome…' to be 'An urgent message came into this conv…'`. The other uses of `BODY` there are untouched.
4. **Guards taken out once each**, the tests that failed: the lock (1, the starts at one moment), the unsent uploads in the sum (1, the same), the offer's limits of a trial (2), the question in the two jobs (7). The question at the widget: the red run above. The review took 21 out or changed them, each red (`autobuild/reports/TINB4S08g.review.md`).
5. **Checks of `autobuild/plan.json`**
   - As the review left it: 44 passed, 0 failed, 0 skipped, 9.9 s (at most 20); before it 34 passed, 5.4 s.
   - The existing suites, with the new file and `packages/server/test/kept-files`: `Test Files 141 passed (141)`, `Tests 2800 passed (2800)`, exit 0.
   - `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (4593 cases, 0 failed; tenant tables covered 158 of 158; tenant procedures covered 358 of 358; tenant jobs covered 79 of 79)`; it wrote `autobuild/kpi.json`.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. After the suites, K1 and the check only one comment of `inbox/media.ts` was wrapped; the new file, typecheck and lint ran again after it. After the repairs of the review all of these ran again, exit 0 each (its report).

The full verify is run once on the final tree by the session, after the review; the run started before the review was stopped and proves nothing.

## Jobs and billing stages

No job is new and no `account` changed. The two whose work changed are `inbox.media.fetch` and `inbox.email.poll`, both `records` in `packages/server/src/jobs/accounts.ts`: they run in every billing stage (`ok`, `past_due`, `restricted`, `shut`), so a customer's message is recorded in each. They ask no model and send nothing.

SHARED WITH TEVL2: none.

Rule 14 and 15: the work is specific to this platform, so nothing was searched for; reused are `storageLeft`, `quotaLimit`, `tenantAllowance` and `lockAll` (a line in `docs/DECISIONS.md`). No screen in this step.

## Deviations:

- **The limits are the runtime row's with the billing state applied** (`tenantAllowance`), not the bare row the brief names. The storage limit of a trial is in its offer and not in the row, so with the bare row a trial's member would be refused where a stranger is not. It costs one more read (`billing_state`), only when there is a file; a case covers it.
- `inbox/storage.ts` is a new file outside "Owns": the widget, the media job and the email code share it.
- `storageLeft` is called inside the change of an upload start, over a handle that reads in that change. `docs/HOWTO.md` says to call it with no transaction open; its reason (a second connection) does not hold here, and the lock is worth nothing without it. The count of `over.storage.bytes` where the limits only observe was written while that lock was held; the review moved it behind the change.

FINDINGS: none.

Skipped: none.

Verify: exit 0 in 4867 s. This is the one whole run of 30 December 2026 on commit 069ba9b5d9 (163,378 passed, 0 failed, 89 skipped), which holds this step's code together with TINB4S08j, TINB4S09, TINB4S11's documents and main c504fa1d67 (order 1031: small steps of one package may share one whole run). Runs before it on this step's code: six red ones, named in `autobuild/FINDINGS.md`.
