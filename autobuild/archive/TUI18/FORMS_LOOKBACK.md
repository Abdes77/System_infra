<!-- S12 to S22 read this. IS = apps/client/src/views/settings/inbox-setup, SV = packages/server/src. -->
# Look-back: the forms of inbox-setup

Copy checked: `/tmp/claude-0/s/915432290708/scratchpad/forms`, commit 908bdf81f. Nothing was repaired.

**Result: 13 forms checked. The fault of the other part (a new record saved with empty limits) is not here: every new record is stored exactly as the server would store it by itself. Five faults were found, two of them medium.**

`IS` = `apps/client/src/views/settings/inbox-setup`, `SV` = `packages/server/src`.

How it was run: the real forms, with the faked link replaced by the server's real procedures, contracts, schemas and stores. Only the rows (kept in memory), routes, mail, rate limits, the Meta account check and the staging of a test message were stand-ins. No real database took part, so column defaults and constraints were read, not run.

## The forms

| # | Form | Case 1: new, only what is required | Case 2: stored record, saved untouched | Verdict |
|---|---|---|---|---|
| 1 | Channel list: pause, resume, remove | no record is made | not a form; sends only `{id, expectedVersion, status}` or `{id, expectedVersion}`; only `status` and `version` change | OK |
| 2 | AI mode of a channel (in the AI page) | a new channel gets the server's `off`; no form sends it | pressing the chosen mode sends nothing; another mode sends only `aiMode` | OK |
| 3 | "Connect the inbox" | `bind` with no input | none | OK (client side run, server side read) |
| 4 | Mailbox | `imap`, `smtp`, `fromName: null`; `folder` and `loopToken` absent. Stored settings equal those of a direct call without `fromName` (`folder: INBOX`) | all differ: only `version` changes. Optional missing: the server writes `fromName: null` and `folder: INBOX` (same meaning). Unknown member: **deleted** | New OK; edit: faults 3, 5 |
| 5 | Test channel, with "New secret" | `kind, name, externalId, secrets`; settings absent, stored `{}` | sends `name` only; only `version` changes. "New secret" sends only `secrets` | OK but fault 5 |
| 6 | Test console | sends `channelId, from, text` | none | OK |
| 7 | WhatsApp | connection with both ids and the token, then the channel; settings absent, stored `{}` | sends `name` only; only `version` changes | OK but fault 5 |
| 8 | Messenger | as 7; the empty Instagram id is absent, not empty. On a chosen connection it sends no connection change | as 7 | OK but fault 5 |
| 9 | Instagram | as 7, both ids. On a chosen connection it **rewrites that connection first** | as 7 | New: fault 2; edit: fault 5 |
| 10 | New token | none | sends only `secrets`; the connection's settings stay | OK |
| 11 | WhatsApp templates | none | read-only; "Sync now" sends `channelId`, the channel does not change | OK |
| 12 | Website chat, with "End all running chats" | `allowedOrigins: []`, greeting absent; stored equals a direct call without settings (no site allowed) | all differ, greeting missing, no site: only `version` changes. Unknown member: **save refused**. "End all" sends `id, expectedVersion` only | New OK; edit: faults 4, 5 |
| 13 | AI settings, one form with seven tabs | untouched: Save is off. Only the switch pressed: stored value equals the server's own `parseAiSettings({enabled: true})` | all differ, and optional missing: Save stays off after every field of all seven tabs was focused and left; one switch pressed changes that switch only. Unknown member or one bad value: **Save is on and replaces everything with defaults** | New OK; edit: fault 1 |

An emptied number field in the AI tabs (6 fields) is held back by the form; nothing is sent.

## Faults

### 1. AI settings: one unreadable member, and an untouched save wipes every stored setting (medium)

- Where: `SV/inbox/ai/settings.ts:412-424` (`readAiSettings` answers all defaults if one member does not parse), `IS/ai/ai-page.tsx:275` (Save is on with nothing touched), `SV/procedures/inbox.ts:218` (the audit compares with those defaults).
- Reproduce: store complete settings plus `later: {kept: 1}`, or `handoff.later: 1`, or `conversation.maxBotReplies: 4`. Open the page, press Save. All three runs sent the defaults and stored them. Own forbidden topics, extra rules, prices, hours, stop words and limits are gone.
- The audit row of that save says `sections: []`, so it records that nothing changed.
- What softens it: the page shows a warning, and AI replies are off before and after. The enabled Save is a recorded decision (`docs/DECISIONS.md`, TUI18S08). It needs a stored value this version cannot read, for example after a rollback to an older version or a narrowed limit.
- The header of `IS/ai/form.ts` says an unknown key "goes back unchanged". With the real server that is not so: the key never reaches the form.
- Why the tests are green: `ai-page.test.tsx` fakes the answer of `get`, including an unknown key the real server would never return.
- Smallest repair: in `readAiSettings`, keep every section that parses and default only the one that does not, still with AI off and the issue named. In `setAiSettings`, compare with the raw stored value, so the audit names what was replaced.

### 2. Instagram on a chosen connection: the shared connection is changed before the account is proven, and stays changed (medium)

- Where: `IS/meta/meta-flow.ts:281-283` (update first, add after) and `:320` (cancel undoes only a connection the form made).
- Reproduce: connection "Our Page" with Page 333 and Instagram 444, not used by a channel. Add Instagram, choose it, type 999 and 888, press Add. The server refuses the channel (`inbox_account_unproven`). Press Cancel. The connection now holds 999 and 888, and adding its real Page 333 as Messenger is refused with `inbox_connection_invalid`.
- Beside a Messenger channel the Page id is locked, but a mistyped Instagram id still replaces the stored one (444 became 445). The form shows the stored id as empty, so the person cannot see what is replaced.
- Smallest repair: when the add is refused or cancelled, write the old settings back. That needs the server to give them, because `connections.list` does not. Better: let the server take the ids with `channels.create` and store them only after the proof.

### 3. Mailbox: a stored member this version does not know is deleted by an untouched save (low)

- Where: `SV/inbox/email/config.ts:49` (a plain `z.object` drops unknown members). The form does send them back (`IS/mailbox/mailbox-form.ts:55`).
- Reproduce: store `dailyLimit: 25` and `imap.later: true`, open Edit, press Save. Both are gone, with no message; the audit row does name them.
- Latent: no such member exists today. A later limit would vanish after a rollback.
- Smallest repair: `z.looseObject` for the settings and both servers, or keep the stored unknown members in `updateChannel`.

### 4. Website chat: a stored member this version does not know blocks every save, a rename too (low)

- Where: `SV/inbox/widget/connection.ts:96` (`.strict()`), `IS/website/WebsiteForm.tsx:46-50` (sends the member back).
- Reproduce: store `later: 1`, open Edit, press Save: `VALIDATION`, path `settings`, code `invalid_setting`. Nothing is lost, but the person cannot fix it.
- Smallest repair: send `settings` only when the sites or the greeting changed; that keeps a rename possible.

### 5. Channel edit forms: an untouched save is still a write (low)

- Where: `SV/inbox/channels/store.ts:1383-1404` (always writes), called by `IS/mailbox/MailboxForm.tsx:83`, `IS/website/WebsiteForm.tsx:104`, `IS/test-channel/TestChannelForm.tsx:85`, `IS/meta/MetaForm.tsx:297`.
- Reproduce: open Edit on any channel, press Save. `version` goes 3 to 4 and an audit row with `changed: []` is written. A second administrator who had the form open then gets `CONFLICT`. No setting changes its meaning.
- Smallest repair: in `updateChannel`, answer the row as it is when nothing differs and no secret was given.

## Server: missing, empty, null or zero read as "no limit" or "allowed"

| Line | What it does | Reachable |
|---|---|---|
| `SV/inbox/ai/prompt/business-block.ts:291` | "High-value job" ticked with `highValue: null`: the rule is dropped silently, so such jobs are not handed over | **From the form**: tick it and leave the amount empty, or clear a stored amount. Both were saved without a refusal. The help text does say "With no amount, this does nothing", so this is counted as designed, not as a fault. Safer: refuse the pair in `handoffProblems` (`IS/ai/HandoffTab.tsx:45`) and in the schema |
| `SV/inbox/ai/prompt/business-block.ts:213-215` | `forbiddenTopics: []`: no topic is forbidden | From the form, only by removing every topic by hand. A missing list gets the server's four topics |
| `SV/inbox/handoff/locks.ts:105` | `autoReleaseMinutes: null`: the AI stays silent until a person releases it | From the form ("until released"). The safe direction |
| `SV/inbox/ai/prompt/build.ts:109`, `SV/inbox/ai/reply/generate.ts:215` | `slice(-historyMessages)`: 0 would mean the whole history | Neither. The schema's minimum is 10, for direct calls too |
| `SV/inbox/ingest.ts:287` | Unreadable settings: the default stop words are used, so the company's own stop word is not recognised | Not by a save; only with a stored value as in fault 1 |
| `SV/procedures/inbox.ts:213` | `ai.settings.set` with members left out sets those to the defaults | Direct call only; the form always sends all. Defaults, never "no limit" |

Read as "nothing allowed", which is safe: `allowedOrigins` missing or empty (`SV/inbox/widget/origins.ts:53`), `allowedLinkDomains: []` and `prices: []` (`SV/inbox/ai/guard/guard.ts`). `maxBotReplies` cannot be 0 or null (minimum 5). `replyWaitSeconds: 0` means no wait and is allowed by design.

## Ran

- 40 temporary tests, all green, one worker, `--project browser`. Many of them record what happened instead of asserting it, so the findings rest on the recorded output, not on the green result.
- Forms 1, 2 and 4 to 13 against the real procedures; form 3 with a faked `bind`.
- The existing suite `apps/client/test/inbox-setup`, one worker, after the temporary tests were taken out: 17 files, 647 tests, all green, with all five faults present.
- The temporary tests are no longer in the copy; `git status` there is clean. They are kept in `/tmp/claude-0/s/915432290708/scratchpad/forms-lookback-tests/`: `zz-lookback.test.tsx` (belongs in `apps/client/test/inbox-setup/`), `zz-lookback-server.ts` (belongs in `packages/server/test/`), `output.txt` (what was sent and stored). They need `TENANT_SECRETS_KEYS` from `.env.test`.

## Read only, not run

- The "Test" button of a channel and the mailbox proof (`verify`): they send only the id.
- `SV/inbox/binding.ts`, `SV/binding/by-keys.ts` (`bind` writes `bindings`, not `ai`), migrations 3601 and 3620 (column defaults).
- The AI form after a conflict whose newer record is unreadable: by the code it ends as fault 1.
- `SV/inbox/ai/settings.ts`, `ai/prompt/*`, `ai/guard/guard.ts` (in part), `ai/reply/job.ts`, `claim.ts`, `generate.ts` (in part), `handoff/locks.ts`, `signals.ts`, `ingest.ts` (in part), `widget/*`, `email/config.ts`, `email/adapter.ts` (in part), `connectors/store.ts`, `connectors/registry.ts` (in part).
- `packages/api-contract/src/contract/inbox.ts` and `connections.ts`; all files of `IS` (a few in part); `docs/DECISIONS.md` entries TUI18S08, TUI18S09, TINB3S01.
