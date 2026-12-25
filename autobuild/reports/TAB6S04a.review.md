# Review of TAB6S04a

No changes needed.

What was checked, by the brief's questions:

- **An input without `words` for which a mail differs?** None found. Without `words` the three new steps of the lookup give nothing and the old order is left; the other callers of `catalogText` (`webhooks/text.ts`, `fleet/text.ts`, `lifecycle/notice.ts`) pass none. The golden mails are unchanged and pass.
- **`repeated: true` for a mail its reader did not get?** Only for status 409 with the name `invalid_idempotent_request` and with the member set. Two cases stay, both already in the builder's report:
  - It is not known whether Resend keeps a key whose first request it refused. A web search gave excerpts of Resend's documentation only: they confirm both error names, the status 409 and the 24 hours, and none says anything about a refused first request. The pages themselves could not be opened (resend.com is not reachable from here).
  - The key names the person, not the address. If the address changes between two tries, the mail to the old one counts. Before this step the second try was refused inside the 24 hours, so the new address got nothing then either.
- **Another caller that belongs in, or one that should be out?** All `platform: true` sends were read. Only `jobs/billing-notice.ts` sets the member. `sso.domains.recheck` has a key of the same form and is left out, as the brief says; `inbox.verify:<row>:<time>` always carries the same words; the alert and the deletion notice name no reader.
- **Does the stricter fake hide a fault in a test that repeats keys?** The email, background, notification and workflow tests that repeat a key send the same message, or find the row of tenant mail first. The kill runs that go through the mail path use billing notices only (`kpi:billing`).
- **The changed test outside "Owns"** (`tenant-mail.test.ts`, "two sends of one key at once"): the reason holds. A key that is no id gets a new `erp_message` tag at each call, so it is another payload. Every expectation was kept, and the new case covers the key that is no id.

The new tests were tried against three deliberate faults, each undone afterwards:

- the member ignored in `deliver`: 4 cases fail, among them the alert and the deletion notice;
- the dead send's message put back only after the comparison: 2 cases fail;
- `words` handed to `note` and `closedNoLink`: 3 cases fail.

Not changed: `docs/HOWTO.md` and `docs/ARCHITECTURE.md` do not name `sameKeyMeansSent` yet. TAB6S08b writes the track's documents and can add it there.

No frozen contract file changed, no file copied from elsewhere, no package added, no path of the "not allowed" list touched.

Commands (no code was changed by this review):

- `pnpm test` on `text-cases`, `packages/server/test/email`, `packages/server/test/billing`, `wait-notify-email.test.ts`, `packages/server-admin/test/fleet` and `packages/server-admin/test/lifecycle`: 62 files, 848 tests passed.
- `pnpm test` on `invitation-email.test.ts`, `packages/server/test/webhooks` and `packages/server/test/notifications` (with `text-cases` and `email`): 46 files, 818 tests passed.
- `node autobuild/steps/tab6-checks.mjs phases`: typecheck, lint and check exit 0.
- Not run again: the full `pnpm verify` (TAB6-common.md; the builder's run was exit 0 in 2506 s) and `pnpm kpi:billing --gate` (it writes `autobuild/kpi.json` and `docs/KPI_LOG.md`; the builder's run met every target).
