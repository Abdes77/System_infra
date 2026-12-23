# TAS5S07r · The send job: each address once, whatever dies

## Outcome

`shareSendRun` sends the mails of one share: a link or a copy, one mail for each address. A process killed at any moment, a job run
twice, a provider that does not answer: each address gets the mail once, and the row says what became of it. Nothing is sent
after the sender lost a right, left, took the share back, or it expired. A copy holds only what the sender may **export** at that
moment, by the rule report exports follow (`docs/contracts/permissions.md` 3.11), and says so.

## Read

- `packages/server/src/share/store.ts`, `share/copy.ts`, `share/page.ts` (its last function), `reports/may-export.ts`, `print/access.ts` (`exportAccess`), `packages/server/test/reports/export-action.test.ts` (whole), `packages/server/src/emails/screen-share.tsx`, `tenantMemberByEmail` in `packages/server/src/auth/members.ts`, the two kinds in `notifications/kinds.ts` (TAS5S03r, S04, S06)
- `packages/server/src/adapters/email.ts` (`EmailMessage` with `messageId`, `signal`, `keyTaken`; `EmailResult`, `EmailSendError` with `keyConflict`: TAS5S06a), `packages/server/src/email/tenant-mail.ts` lines 1 to 20 and `sendOrRefuse`
- `packages/jobs/src/run.ts` lines 198 to 361 (20 s a run; `ctx.commit` records the event done; a feature that is off ends the job; `again`), `packages/db/src/queue.ts` lines 170 to 218, `docs/HOWTO.md` "Add a job" (line 635)
- `packages/server/src/jobs/reports-export.ts` lines 84 to 235 (claim in a change of its own; the last attempt), `packages/server/src/reports/export.ts` lines 119 to 146 (features, access, `exportAccess`), `packages/server/src/jobs/tenant-link.ts`
- `packages/server/src/notifications/recipient.ts`, `packages/server/src/context.ts` lines 128 to 175 (`permissionsVersion`, `AccessOptions`) and 227 to 295, `packages/permissions/src/server/index.ts` lines 172 to 207 (the 30 s cache; that of the attributes in `org.ts` line 1105)
- tests: `packages/server/test/reports/notify.test.ts` lines 30 to 75 (module mocks as seams), `packages/server/test/email/key-taken.test.ts` (a stub that keeps key and payload)

## Owns

- `packages/server/src/share/send.ts` (new), `packages/server/src/share/store.ts` (the changes on recipients), `packages/server/test/share/send.test.ts`, `packages/server/test/share/crash.test.ts` (new)
- `packages/server/src/notifications/recipient.ts`: one optional last argument `options?: AccessOptions`, handed to `accessFor`; its callers unchanged
- from the finished step TAS5S03r, for the right to export: `packages/server/src/reports/may-export.ts` (`mayExportTypes`), `packages/server/src/share/copy.ts` and `page.ts` (the line `exportOnly`), the key `reports.screen.exportOnly` in `packages/server/src/print/locales/en.json`; additions to `packages/server/test/share/copy.test.ts`, no existing case edited

## Do not change

- The mail path (`adapters/email.ts`, `adapters/email-provider.ts`, `email/tenant-mail.ts`), `packages/jobs/**`, `packages/server/src/jobs/index.ts`: **the job is not registered here**, TAS5S12r does it with the real `cut`.

## Interfaces

```ts
/** Cuts the stored screen to what the sender may see now; null when nothing is left. */
export type CutForSender = (access: MemberAccess, features: readonly string[], screen: Json) => Promise<{ screen: ScreenTree | null; removed: number; typeIds: string[] /* the record types the cut screen names */ }>;
export interface SendDeps { cut: CutForSender; leaseMs?: number /* 60,000 */; copyMs?: number /* 13,000 */ }
export function shareSendRun(ctx: JobContext, deps: SendDeps): Promise<JobResult>;
export function defineScreensShareSend(deps: SendDeps): void;   // job SCREENS_SHARE_SEND_JOB, queue 'bulk', feature 'assistant.share'
// reports/may-export.ts, beside `mayExport`, which keeps answering for the workspace
/** Whether the person may export records of at least one of the types; true when none is named. */
export function mayExportTypes(exporting: Pick<ExportAccess, 'store'>, typeIds: readonly string[]): Promise<boolean>;
```

**The right to export** is one rule, that of main: `exportAccess(db, access, actor)`, the policy under `actionPolicy(policy, 'export')` and a store of it. Write no second one.

- `makeScreenCopy` narrows by itself already: hand it the plain access of `recipientAccess`. A record the sender reads but may not export is in no row and no figure. Hidden fields stay hidden (`actionPolicy` keeps them; the product has no masked values of records, a field is hidden or not).
- `mayExportTypes` asks that store, `allows(typeId, 'read')`, which without a record reads no row; an unknown type counts as no.
- **What the copy says.** A type of which nothing may be exported is refused by the store, so its parts are counted in `missing` already (`reports:notice.refused`; measured). Single records left out are counted nowhere, in report files neither, and are not counted here: the number would need a second read. Instead `makeScreenCopy` prints one last muted line, "Records that the sender may not export are not in this copy, and no figure counts them.", when the sender's right to export is narrower than their right to read for any type of `access.policy` (`all` included): `namedRule(<entry>, 'export')` of `@erp/permissions` is not deep-equal to its `read`. `screenPage` gets the optional member `exportOnly?: boolean` for it. `missing` stays as it is.

`cut` is the one seam: what knows the shape of a checked screen comes with another track. Tests pass their own; `src` holds no default and no stand-in, and until TAS5S12r no process defines the job. Queue `bulk`: two at a time a worker and one a tenant, as `pdf`, but five attempts instead of three (a DECISIONS line). Payload `{ shareId }`, nothing else.

**A run:**

1. Read the row; not `queued`: end. Features: `(await platformApi().tenant_runtime(tenantId))?.features ?? []`, as `reports/export.ts`. The sender: `recipientAccess(ctx.db, ctx.tenantId, ownerId, newId(), { roles: createRoleCache(), attributes: createAttributeCache() })`, **both caches new for this run**: the shared ones keep roles and attributes for 30 s, and rights as of now must not be 30 s old. Null: ends `failed`, `member_missing`, nobody told.
2. Taken back or expired: ends `done`, code `revoked` or `expired`.
3. A copy only: `mayExport({ features })`, else ends `failed`, `no_export`; `permissionsVersion(heldRoleIds, configVersion, attributesHash)` of that access differs from the row's: ends **`rights_changed`**. The sender is told of both (kind `screens.share.rights_changed` for the second). The right to export is in that number: `actions.export` stands in the role, so a changed rule is a new version of the configuration, and a role or an attribute taken away changes the other two parts. A link needs neither: it holds nothing, and whoever opens it reads with their own rights.
4. A copy only, and only if somebody can be sent to now: `cut`, then `makeScreenCopy` with a deadline of `copyMs` from the start of the run. Nothing left: `failed`, `nothing_left`. `mayExportTypes(exportAccess(...), typeIds)` false: `failed`, `no_export` (a condition such as "only won deals" is about records, not about the right: it is applied when the PDF is built, at the values of now). `removed` is added to `missing`. `too_large`, `renderer_refused`, `renderer_missing` end the share at once; the others throw, and on the last attempt end it. A link only: `tenantLink(tenantId, '/shared/<id>')`; `no_host` ends the share `failed`, `no_host`. The sender is told.
5. For each recipient in order: **take, send, record.** Before each: `ctx.signal.aborted` ends the run; with less than 5 s of the 20 left, for each but the first, return `{ again: { afterSeconds: 1 } }`.
6. All final: ends `done`.

Rights are read once a run, at its start: one lost while a run is under way (at most 20 s) stops the next run, as with report files.

- **Ending** is one function, in one `ctx.commit`, for all six: every `queued` recipient `cancelled`, state and code, `sent_at`, **`note` null**, audit `screen.share_finished` `{ shareId, state, code, sent, notSent }` (numbers of mails; `missing` and `removed` stay out: a number that tells of records would have to name its type and be cut for readers, rule T12GS06b), and the notification in the same change (`screens.share.not_sent` when any is not `sent`; subject `{ shareId, sent, notSent }`, `dedupeKey` `share:<id>`).
- A recipient at `sending` when steps 1 to 4 end the share is **never sent again**: what allowed it is gone. While its lease runs, wait (`again`). Then one exported helper, which TAS5S08r uses too, reads the row of its key in `tenant.email_messages`: that status, else `unconfirmed`.

**Two times, not one.** `claimedAt` is the first claim and never moves (the 23-hour rule). `leaseId` and `leaseUntil` say which run may act now.

- **Take** (`commitChange`, action `screen.share_claimed`, `{ shareId, n, audience }`), `for update` on the row: still `queued`, not taken back, not expired; the recipient is `queued` (first claim: writes `sending`, `claimedAt`, the audience, `member` when `tenantMemberByEmail` finds one, else `external`, and a new `messageId`; all three stay) or `sending` with `leaseUntil` past or given up (a take-up). Both write a new `leaseId`, `leaseUntil = now + leaseMs` and `tries` one higher. A lease that still runs: not taken; `again` after it ends.
- **Send**: `sendEmail({ ...message, attachments, tenant: { id, audience, kind: 'screen_share', ref: { kind: 'shared_screen', id } }, tenantId, messageId, idempotencyKey: 'screen-share:<id>:<n>', signal })`, on a take-up also `keyTaken: 'sent'`. `signal` ends the call at the earlier of `ctx.signal` and the time left less 2 s. The file is always called `shared-screen.pdf`; the language is the row's.
- **Record** (`commitChange`, action `screen.share_sent`, `{ shareId, n, status }`), under the row lock and **only while `leaseId` is one's own and the state is `sending`**; else nothing is written. `sent`, `held`, `limited`, `suppressed`, `paused`, `invalid` are final. An `EmailSendError` that is not transient (also the repeat of a `failed` row) makes this recipient `failed`, and the run goes on with the next.
- **A transient error**: the run throws, so the queue tries again. After an answer (5xx, 429) the lease is given up under the same guard, so the next run may act at once. After none (the time ran out, `in_flight`, the network) the lease runs on: that call may still be at work, and only after it may `other_payload` be read as `sent`. On the last attempt: 429 is `failed`, every other `unconfirmed`, and the run goes on.
- A take-up whose `claimedAt` is older than 23 hours (the provider forgets a key after 24) or with `tries` at 8 (`again` starts the queue's count anew) sends nothing: the helper above decides.

| Killed | Left behind | Next run |
| --- | --- | --- |
| before the claim commits | `queued` | claims |
| after the claim, before the provider has it | `sending`, no mail | same key, id and audience: goes out now |
| while the provider works on it | `sending`, perhaps a mail | 409 `in_flight`: transient; later the first id, or 409 `other_payload`, or it goes out |
| after the provider took it, before the log's row | `sending`, mail out | a link, the same bytes: the first id; a copy, whose PDF differs because we keep none: 409 `other_payload`, which `keyTaken` records as `sent`. No second mail |
| after the row, before the record | `sending`, row there | `sendEmail` answers from the row |
| after the record | final | the next address |

- **The feature switched off between asking and sending**: `@erp/jobs` ends the job without calling us; the row stays `queued`, nothing is sent, also not when the feature comes back. TAS5S08r closes such rows. Do not add a check here.

## Done when

- `pnpm test packages/server/test/share/send.test.ts` passes: `describe('the send job')`, at least 30 tests with the job defined by the test (`readFakeInboxSince`; `runJobsUntilIdle({ tenantIds })` runs those tenants only): link and copy; five addresses; member and outsider; the five refusals; **a 422 on the first of three, the other two go out; the repeat of a `failed` row**; no host; each ending with no mail out, the right notification, `sent_at` set and the note empty; `rights_changed` after a role change **and** after an attribute change, both with the shared caches warm in the same process, also after two of four were sent; taken back between two addresses; rights changed while one stands at `sending`; the feature off (run `skipped`); a finished share run again; an aborted `ctx.signal` claims nothing more; the PDF holds the values of now. **For the right to export** (roles as `WON`, `NONE`, `PLAIN` in `test/reports/export-action.test.ts`), at least 6 of them: a sender who may export the won deals only: the other deals in no row and no figure, the line in the PDF, `missing` 0 in the mail; one who may export nothing of the screen's types: `no_export`, no mail, no PDF, told; the right taken away between asking and sending, once by the published role and once by another role: `rights_changed`, no mail; a deal that stopped being won in between: not in the PDF; an amount hidden from the sender: nowhere in PDF or mail; the same sender's **link** goes out.
- `pnpm test packages/server/test/share/copy.test.ts` passes with new cases: `describe('the copy')`, at least 17 (14 today: the line is there for `sales`, not for `admin`; a type of which nothing may be exported gives no row, the line, and counts as missing), `describe('the right to export a type')`, at least 3 (one of two types; none; no type named).
- `pnpm test packages/server/test/share/crash.test.ts` passes against a stub that keeps key and payload: `describe('crash points')`, at least 8 (a throw at each row of the table for a link and a copy, then the job again: one mail an address); `describe('two runs')`, at least 5 (both on one ended lease: one takes it; a late record under an old lease writes nothing; `in_flight` and then the first call fails: the mail goes out later, nothing said `sent` before; two runs of a fresh share); `describe('a provider that never answers')`, at least 3; `describe('a claim nobody can confirm')`, at least 4 (23 hours; the eighth try; with and without a row).
- `pnpm test packages/server/test/email packages/server/test/notifications packages/server/test/comments packages/server/test/limits/import-job.test.ts` passes unedited.
- `pnpm verify` exits 0 (last section).

## Out of scope

- Registering the job, the isolation case (S12); stuck and old rows (S08); real kills (S09).

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold (tests, existing code first, licences, no screen and no browser test). The queue, the mail path with its keys and the crash tests of the workflow engine are the pattern; no package is needed. The report has the lines `Rule 14:`, `Reuse:` and, when a person would see something, `UI deferred:`.
- No change of a frozen file, no migration, no new dependency.
- **Track TAS10 (the shape of a screen, checking and cutting it) is not on this branch**: `packages/server/src/assistant/`, `packages/api-contract/src/schemas/screen.ts` and the feature `assistant.screens` do not exist here; do not import, imitate or create them. A screen is a JSON value `{ format: 1, title, root }` whose `root` is a `BlockNode` of `@erp/config`.
- TAS8 (`packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `middleware/gate.ts`) and TAS9 (all named `assistant-files`) are built at the same time: touch none of it. New files lie in `packages/server/{src,test}/share/` or carry `share` in their name.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Each choice this brief leaves to you: one line `- TAS5S07r: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); then the K commands; last one full `pnpm verify`. It takes 35 to 45 minutes: in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone more than 5 minutes after the last run (it clears what earlier runs left), then all of it again; neither file nor limit changes. The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
