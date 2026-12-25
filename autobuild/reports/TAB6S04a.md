STATUS: DONE

TAB6S04a: words laid over the billing mails, and an idempotency key that was used with other words.

Done when:

- `pnpm test packages/server/test/experiments/text-cases/golden.test.ts packages/server/test/email/words-over.test.ts packages/server/test/email/provider-fake.test.ts`: `Test Files 3 passed (3)`, `Tests 42 passed (42)`; `golden.ts`, `golden.test.ts` and `golden-mails.json` are unchanged. `words-over.test.ts` compares every key of today's catalog, in seven languages asked (`en`, `en-GB`, `de`, `de-AT`, `EN`, empty, `__proto__`), without words, with `{}` and with words for another key, against a plain lookup and fill written in the test.
- `words-over.test.ts`: each of the six steps of the order (through `catalogText` with catalogs of the test, since only English is built in, and through `emailText` where it can be reached); the twelve keys of both groups in the whole mail against the golden mail with only that part exchanged; the five shared keys change nothing; a name with `{{date}}` or `<b>` stays text; maps with `__proto__` or inherited members change nothing.
- `pnpm test packages/server/test/email/repeated-key.test.ts`: `Tests 16 passed (16)`. Against the stub of Resend: same key with another payload, still running, another 409, a 409 without a readable name. `sendEmail` with and without the member, through the Resend driver and through the fake: one mail, `emails_sent` once, or the error of today. The fake with the same and another payload, also after a send that died. The real billing notice job twice with other words: one mail, marked sent (without the member in the job this case fails; I tried it). The alert whose address list changed is tried again until the new address has it; the deletion notice whose reader changed is not marked sent.
- `pnpm test packages/server/test/experiments/text-cases packages/server/test/email packages/server/test/billing packages/server-admin/test/fleet packages/server-admin/test/lifecycle`: `Test Files 61 passed (61)`, `Tests 835 passed (835)`.
- `pnpm kpi:billing --gate`: exit 0, 205 s; see `KB3:`.
- `node autobuild/steps/tab6-checks.mjs phases`: `lint: exit 0`, `typecheck: exit 0`, `check: exit 0`.

Verify: exit 0 in 2506 s

KB3: target met. 176 notices claimed and 176 mails, 0 claimed twice, 0 mails twice per notice key and recipient, 0 recipients without their mail, 0 left unsent, 5 kills with SIGKILL. KB1 30.7 and KB2 100 met too.

Flaky: the first full verify ended with exit 1 (2632 s) on one test, `packages/server/test/inbox/ai/lead-scope.test.ts` ("a visitor who types V's email or V's phone gets nothing of V..."). It is not of this step. It looks for the digits `4417` in a text that also holds random ids, and the conversation id of that run was `01a2ab3f-a53d-740d-9bb4-54417b2f61ef`. Alone it passes (9 of 9), and the second full run passed with the same code. It can fail again by the same chance until its owner looks for something no id can hold; I did not change it.

Not verified:

- Whether Resend keeps a key whose first request it refused, or that failed on its side. resend.com cannot be reached from here and its repositories on GitHub are closed to this session; the SDK says nothing about it. If it does keep such a key, a billing notice whose first request was refused and whose second try has other words would be taken as sent although nobody got it.
- Which parts of a request Resend compares (for example the order of tags, the content of attachments, headers), and that it keeps a key 24 hours: taken from the brief.
- Verified: both error names stand in the types of Resend's SDK 6.51.2, and the types of 4.6.0 give both the status 409 (packages read from the npm registry, nothing installed).
- Nothing was sent to the real Resend; the driver was run against the local stub.

Settled details:

- `words` is an optional last argument of `catalogText` as well, because that is the one lookup; without it nothing changes, and the other catalogs pass none. `emailText` hands it on. The type `Words` is exported from `emails/index.ts`.
- `sameKeyMeansSent` is part of platform mail only; the type refuses it on tenant mail. Only `jobs/billing-notice.ts` sets it.
- The key of a billing notice names the person, not the address. When the address of that person changed between two tries, the mail that went to the old address counts.
- `sso.domains.recheck` is the one other platform mail whose key names notice and reader (`<run>:<domain>:<user>`). It is left out, as the brief says; its words change between tries only when the workspace is renamed.
- Tenant mail whose key is no id carries a new `erp_message` tag at each try (`tenant-mail.ts`), so after a crash between the provider and the row, or in a race, the fake now refuses the second call, as Resend does; the caller gets "try again" (`provider_409`, transient). `tenant-mail.ts` is as it was. This concerns, for example, workflow mails (`<step run>:<hash>`): after such a crash the retries fail until the provider forgets the key, and then the mail goes out a second time. That was so with Resend before this step.
- The deletion notice has a like case: when its mail went out and the run died before marking it, a later try with another day in the text is refused until the key is forgotten, and then the mail goes out again. The fake now shows this too.
- Three lines are in `docs/DECISIONS.md` at the end of the track's section.

Deviations:

- `packages/server/test/email/tenant-mail.test.ts`, case "two sends of one key at once": it repeats a key that is no id, so its two calls carry different `erp_message` tags, which is another payload, and the stricter fake refuses one of them (it failed with `provider_409`). I took this for the exception under "Do not change". The case keeps every expectation and now uses a key that is an id, so both calls are one payload. A new case beside it holds the key that is no id: one mail, one row, counted once, the other call either has the same answer or is told to retry, and the retry has the same answer. No other existing case outside the two named in the brief was changed.
- `docs/KPI_LOG.md` and `autobuild/kpi.json` were written by `pnpm kpi:billing`.

Rule 14: nothing generic was built. The comparison of two messages uses `isDeepStrictEqual` of Node; no package was added.

Skipped: none.
