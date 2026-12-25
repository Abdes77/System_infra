# TAB6S04a · Laying words over in the mails, and a key that was used with other words

## Outcome

`emailText` and the billing mails can be given other words for some keys; without them every mail of the platform is what it was, byte for byte (Q43.605). And when a **billing notice** is tried again with other words after the first mail went out, the second try counts as the repeat it is: no second mail, no notice that fails for good. Every other mail is treated as today.

## Read

- autobuild/steps/TAB6-common.md
- packages/server/src/emails/{text.ts,billing-notice.tsx}, `billingNoticeMessage` in packages/server/src/emails/index.ts
- packages/server/test/experiments/text-cases/{golden.ts,golden.test.ts}
- packages/server/src/adapters/email-provider.ts (lines 60 to 90 `EmailProviderError`, 203 to 262 the Resend driver, 396 to 480 the fake: `claimKey`) and email.ts (`deliver`, `sendError`, `EmailResult`); packages/server/src/email/tenant-mail.ts lines 60 to 70 and 455 to 475 (how tenant mail treats a 409; it stays as it is)
- packages/server/test/email/{provider-resend.test.ts,resend-stub.ts,union.test.ts}; `notifyAlert` in packages/server-admin/src/fleet/alerts.ts (~605) and the send in packages/server-admin/src/lifecycle/notice.ts (~151): two callers whose key names no reader

## Owns

- packages/server/src/emails/{text.ts,billing-notice.tsx,index.ts}; packages/server/src/adapters/{email-provider.ts,email.ts}; packages/server/src/jobs/billing-notice.ts (the one new member of its message, nothing else)
- packages/server/test/email/{words-over.test.ts,repeated-key.test.ts} (new)
- packages/server/test/email/provider-fake.test.ts: only the two cases that repeat a key with another subject ("answers the first provider id for a repeated key…", "after a kill between claiming a key and writing its message…"). A repeat with the **same** message keeps the expectations of today; one with another subject is refused with 409, `invalid_idempotent_request`, and in the second case the first message is still put back exactly once

## Do not change

- packages/server/test/experiments/text-cases/** (the mails as they were); existing cases of packages/server/test/email/**, unless one repeats a key with another payload through the fake on purpose: name it in the report; packages/server/src/emails/locales/**

## Interfaces

```ts
export function emailText(key: string, lang?: string, values?: Record<string, string | number>, words?: Words): string;
export interface BillingNoticeEmailProps { …; /** Words laid over the catalog (part 43). */ words?: Words | undefined }
```

- Q43.605, quoted: "`emailText` gets an optional fourth argument, a map key → language → text, used first; without it nothing changes, byte for byte. The mail components pass it on. Values are filled in after that, in the same way."
- The order of a lookup: laid over in `lang`, laid over in its base language, built in in `lang`, built in in the base language, laid over in English, built in in English. So a reader never gets another wording's English while the catalog has their language. `Object.hasOwn` for every step; a map with `__proto__` changes nothing.
- `catalogText` is used by other catalogs too: its behaviour stays. A value that itself contains `{{date}}` is not filled in again (as today).
- `billing-notice.tsx` hands `words` to the six texts of its kind **only**, never to `button`, `linkHint`, `noLink`, `closedNoLink` and `note`; so even a map with those keys changes nothing. The catalog keys stay written out: `tools/checks/literal-text.mjs` reads them.
- **The repeated key.** Every mail of a notice has the key `billing-notice:<tenant>:<notice>:<user>`. Resend keeps a key 24 hours and answers a second request with another payload with status 409 and the error name `invalid_idempotent_request`, and one that comes while the first is still running with 409 `concurrent_idempotent_requests` (check both names in Resend's documentation or its SDK's types; if you cannot reach them, say so under `Not verified:`). Today both end as a refusal for good, so the notice stays open although its mail went out; when it is tried again after the 24 hours, the person gets it twice. Words that change between two tries make this case likely. So:
  - `EmailProviderError` gets an optional `reason`: the error name of the answer when it matches `/^[a-z_]{1,60}$/`, read from the body for a status of 409 only; the message still names the status alone.
  - **Opt-in per message**: `EmailMessage` gets `sameKeyMeansSent?: true`, "the key names the notice and the reader, so a mail that went out under it is this one, whatever its words". Only `billing-notice.ts` sets it. With it `deliver` answers `{ providerId: null, repeated: true }` for `invalid_idempotent_request`: nothing is sent and nothing counted, as with any repeat. **Without it that answer stays the error it is today**, because other keys name no reader: `alert:<id>:<index>` means another person after `ALERT_EMAILS` changed, and `lifecycle-notice:<operation>` after the billing user changed; taken as sent, that person would never hear of it.
  - `concurrent_idempotent_requests` is an `EmailSendError` with `transient: true` for every platform mail; any other 409 stays as it is. Tenant mail is not changed.
  - **The fake answers as Resend does**: a key that comes again with another payload (from, to, subject, html, text, reply address, names of the attachments, tags) is refused with the same `EmailProviderError` (409, `invalid_idempotent_request`), and the first message stays as it was, put back if a send died before it was in place. The marker holds from, to, subject, html, text, reply address, tags and the **file names** of the attachments: compare exactly these, and add no member to the stored file (provider-fake.test.ts compares it whole). `id` and `sentAt` differ at every try and are not compared. A marker of an older fake that holds only an id answers the repeat, as today. So stories, KB3 and KTB13 walk this path for real.
  - Tenant mail whose key is no id carries a new `erp_message` tag at each try (tenant-mail.ts ~391), so after a crash between provider and row the fake now refuses its retry, as Resend does. Leave tenant-mail.ts as it is and write this under `Settled details:`.
  - Not known: whether Resend also keeps a key whose first request it refused. Look it up; if it cannot be found out, write it under `Not verified:`.

## Done when

- `pnpm test packages/server/test/experiments/text-cases/golden.test.ts` passes, unchanged; and in `words-over.test.ts` for **every key of today's catalog** `emailText(key, lang, values)` equals `emailText(key, lang, values, {})` and the call with words for another key, and equals a plain lookup and fill written in the test
- `words-over.test.ts`: each step of the order above; every key of both groups laid over in the whole mail (subject, HTML, text) with exactly that part different from the golden mail; the five shared keys in the map change nothing; a workspace name with `{{date}}` or `<b>` stays text
- `repeated-key.test.ts`: against the stub of Resend: same key and other payload, still running, another 409, a 409 without a readable body; through `sendEmail` with the member: one mail, `emails_sent` counted once; without it: the error of today; the fake with the same and with another payload, also after a send that died; an alert whose address list changed between two tries is still tried again, and a lifecycle notice whose reader changed is not marked sent
- `pnpm test packages/server/test/email packages/server/test/billing packages/server-admin/test/fleet packages/server-admin/test/lifecycle` passes; `pnpm kpi:billing --gate` exits 0
- `node autobuild/steps/tab6-checks.mjs phases` exits 0; one full `pnpm verify` ends with exit 0 (TAB6-common.md)
- the report has `Verify:`, `KB3:`, `Not verified:` and `Settled details:`

## For the reviewer

Is there an input without `words` for which a mail differs? Can a `repeated: true` ever be answered for a mail that its reader did not get? Is there another caller whose key names the notice and the reader and is left out, or one that is in and should not be? Does the stricter fake hide a fault in a test that repeats keys?

## Out of scope

- Asking the engine for words, and `jobs/billing-notice.ts` (TAB6S04b).
