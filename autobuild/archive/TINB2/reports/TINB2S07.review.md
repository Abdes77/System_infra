# TINB2S07 review

## Problems found

1. **The template sync disabled templates it never read** (correctness, medium). When Meta kept
   naming a next page after the `MAX_SYNC_PAGES` (20) pages the sync reads, `listTemplates`
   returned only the templates it had read. `storeTemplates` then set every stored template that
   has an `external_id` and was not in that partial list to `disabled` / `DELETED`. On an account
   with more templates than the page limit, approved templates on later pages would have been
   marked disabled at every daily sync, and `resolveTemplateSend` would then have refused them
   (`inbox_template_not_approved`).
   Fix (`packages/server/src/inbox/whatsapp/templates.ts`): `listTemplates` now reports
   `complete` (no next page was left unread), and `storeTemplates` disables templates missing
   from the list only when the list is complete. The templates it did read are still upserted.
   Test: `packages/server/test/inbox/whatsapp/templates.test.ts`, "a listing cut at the page
   limit disables no template it did not read". The fake Graph names a next page every time; the
   test checks that the sync stops at `MAX_SYNC_PAGES`, stores every page it read, and leaves
   every earlier template in its state. With the fix switched off, the test fails.

2. **A replayed `commandId` after the window has closed** (minor; noted, not changed). The
   procedure checks the window before `queueOutbound`, as the brief requires. So a retry with the
   same `commandId` that arrives after the 24-hour window has closed gets `inbox_window_closed`
   instead of the first message. No free text leaks this way: the first message's job checks the
   window again before each part. Changing this would mean moving the replay lookup out of
   `queueOutbound`, which is outside this step's intent, so I left it.

3. **Verify duration** (information). `pnpm verify` took 951 s. That is over the 900 s in the
   brief and under the 1,000 s that `autobuild/plan.json` now sets
   (`docs/DECISIONS.md`: "TINB2: verify_timeout_s 900 -> 1,000", owner, 17 December). The step
   did not raise any limit.

## Checked and found right

- **Window checked twice.** The procedure runs `assertReplyWindow` before `queueOutbound`. The
  job runs `partWindow` before each unsent part and reads `last_inbound_at` again each time.
  Tests cover a window that closes between the procedure and the job, and one that closes between
  two parts.
- **Messenger tag.** `HUMAN_AGENT` is used only for a member's text between 24 hours and 7 days.
  The AI and the system never get it: they are refused or failed, `messagingTypeFor` returns
  `RESPONSE` when `sentByHuman` is false, and the test asserts that only the Messenger "between"
  customer was tagged.
- **Instagram** is refused outside 24 hours, with its `DECISIONS` line. Email, widget and test
  channels have no window.
- **Templates.** A template must be `approved` for the conversation's own `channel_id`, and
  another channel's template is refused (tested). The parameter checks work for positional and
  named templates. Template data is kept only in the message record's three fields, not in
  `tenant.inbox_messages` (`payload` is null; tested).
- **Sync job.** It runs on the queue `automation` with the feature `inbox.whatsapp`. The job
  registry schedules it only for tenants whose features include `inbox.whatsapp`
  (`schedules.ts`). A failing channel is recorded and the other channels go on (tested). It makes
  one `commitChange` per channel and calls the connector transport with source `inbox`. Its
  isolation entry is present, and `pnpm test packages/server/test/isolation/jobs.test.ts`
  passes (36 tests).
- **Optional binding keys.** A stored binding without the three keys keeps working, a template
  send on it is refused `inbox_template_unbound`, and a bound optional field that no longer fits
  is dropped rather than making the binding stale (tested in `binding.test.ts`).
- **No duplicate send path.** The step reuses `CHANNEL_CAPABILITIES`, the `inbox.send` job,
  `queueOutbound`, `connectorTransport` and the adapters' template and tag code. There is no
  second window and no second send path.
- **Earlier tests.** Three existing send tests were changed: their fixtures now take today's
  timestamp. This is justified, because the fixed 12 November date is outside the new window;
  the change only keeps them sending inside the window and does not weaken them.
- **Licences.** `THIRD_PARTY.md` has rows for the four ported files (owner's own code, source
  commit `5e75fe3`). Nothing was copied from n8n or from the projects in SPEC section 4.
- **Frozen contract files** (`packages/*/test/contract/**`, `docs/contracts/**`): none changed.

## Commands run

- `pnpm verify`: exit 0, `verify: ok in 951.1 s`. This run includes the new test.
- `pnpm test packages/server/test/inbox/send/window.test.ts packages/server/test/inbox/whatsapp/templates.test.ts packages/server/test/inbox/send/job.test.ts packages/server/test/procedures/inbox.test.ts packages/server/test/inbox/binding.test.ts packages/config/test/templates`:
  7 files and 96 tests passed. It printed `KINB5 free texts outside the messaging window: 0 (inside: 16)`.
  This run was before the new test; after it, `templates.test.ts` passed with 13 tests.
- `pnpm test packages/server/test/isolation/jobs.test.ts`: 36 tests passed.
