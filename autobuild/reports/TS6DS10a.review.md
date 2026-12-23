No changes needed.

Checked, by reading the diff with the code around it:

- **Payload:** the three fields must be present and valid, a day that does not exist and an offset other than `Z` are
  refused, other fields are never read. The error names the topic and the event id only.
- **Tenant boundary:** the admins, the workspace's name and the usage count all come from `event.tenantId`; no tenant or
  user id is taken from the payload. The isolation entry carries B's and C's ids beside A's event and requires exactly
  three mails to A's owner, so it cannot pass without a mail having been sent.
- **Once per window and person:** key `hosting-move:<moveId>:<windowAt>:<user id>`, printable ASCII and about 112
  characters, with the instant and the move id normalised.
- **The 409 point:** `sendError` turns only the provider's status 409 into `provider_409`, and only this handler counts it
  as sent; `sendEmail` is unchanged for other callers. 422 and 500 still fail the event (both tested). The new test's stub
  refuses the second text twice and accepts one mail per admin; without the new line the handler would throw there.
- **Mail text:** workspace, `YYYY-MM-DD HH:MM UTC`, the length or "a few minutes", reading, saving, sign-in, nothing to do.
  No link, no id, no staff reason. All texts are in the catalog.
- **Scope:** no file of the "not touched" list and no frozen contract file changed. The one line outside "Owns"
  (`packages/server/test/email/union.test.ts`) is allowed by the brief and loosens nothing. Nothing was copied from elsewhere,
  so `THIRD_PARTY.md` needs no row.

Run by the reviewer: `pnpm test` on `move-notice.test.ts`, `isolation/jobs.test.ts` and `email/union.test.ts` together:
`Test Files 3 passed (3)`, `Tests 80 passed (80)`. The full `pnpm verify` was not run again, because nothing was changed
(the brief asks for it only after a change); its result is the builder's.

Known limits, rightly named in the builder's report and not defects of this step:

- (low) The provider holds a key for 24 hours; a repeat after that would mail again.
- (low) Resend also answers 409 while a request with the same key is in progress. If that request belonged to a worker that
  stopped, and it then failed at Resend, the person would get no mail. The provider adapter drops the body that tells the two
  cases apart, and changing it is outside this step.
