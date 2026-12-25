STATUS: DONE

Verify: exit 0 in 1611 s

Built: `voice.transcribe` (contract, procedure, `packages/server/src/voice/transcribe.ts` and `limits.ts`), the feature `assistant.voice` (off unless granted), the quota `voice.seconds_month` with its text, and the reason `config` of `AI_UNAVAILABLE`.

## Done when

- **`transcribe.test.ts`** (36 tests, through `testApp`), passes in `pnpm test packages/server/test/voice`:
  - 2,000,000 characters of sound are taken and reach the provider byte for byte. 1,500,001 bytes and 122 s are `sound_long`; no byte and an empty WAV are `sound_empty`; a text, a picture track and anything but strict base64 are `sound_kind`.
  - Feature off `NOT_FOUND`; support session and both kinds of preview `FORBIDDEN`, also for input that is no sound.
  - Language: named, stored, stored but unknown (English), none (English), named but unknown (`voice_language`).
  - Names for the provider: exactly the workspace's and those of the types the member sees; a member whose role reads deals only gives "Deal" only.
  - After each refusal the tests check that the provider was not asked, no usage was written and the day's count is 0.
- **The allowance**, same file:
  - Spent is `voice_day`. Two people, and one person in two workspaces, have their own. Eight calls of 1 s at once with 3 s left: three pass, 3 stored.
  - 47.2 s more measured adds 48. With 10 s left it adds 10 and the next call is refused.
  - The quota is refused in `enforce` before the day is counted, and only counted in `observe`.
  - Whole numbers in usage after success, failure and cancel; the adapter saw the abort. One test reads them back from `platform.usage_daily`.
- **Hosted without a key** (`VERCEL=1`): `AI_UNAVAILABLE` with `config`; `me.get` and `/api/health` answer 200 from the same app.
- **`nothing-kept.test.ts`** (6 tests) passes: real adapter, stand-in `fetch`, a marker each in the sound, the text heard, the provider's failure and the provider's key. Nothing found in 9 envelopes, the 9 whole errors behind them, the error answers, console, stdout, stderr, the workspace's rows and every other schema. Each of these except the error answers was first shown live with a canary, plain or inside a base64 request body.
  - Tried with deliberate faults, since removed: logging the sound, and writing it to the audit log, each made the test fail and name the marker.
- **`latency.test.ts`**: `ERP_KAS13=1 pnpm test packages/server/test/voice/latency.test.ts` printed `KAS13 own share p95=29 n=200` (46 in an earlier run). Without the variable one call runs.
- **The listed suites** (voice, limits, api-contract, billing-stage, isolation procedures, with billing, config and the connector leak test): 2,694 passed and 1 failed, the contract order test, which expects `billing` last. I moved `voice` before it; `packages/api-contract` then passed (105) and so did the full verify.
- **`pnpm check:contract`**: `contract ok`, 660 procedures. **`node tools/checks/quota-sites.mjs`**: `quota-sites ok: 6 quota sites`. **First load**: `shellBytesGzip` 319,725 (limit 320,011; the brief's figure before the step is 319,711, I did not record my own).
- `--only typecheck`, `--only lint` and `--only check` each passed before the full run. No code or test changed after it.

Deviations:
- **One second of sound is taken with `fillDailyKey`**, not `countDailyKey`: with amount 1 that is the old count of calls, which also counts refused ones (review of TAS3S03a).
- **What the provider measured counts at most as 24 hours**, and fills the day in steps of 3,600 s, the most `fillDailyKey` takes.
- **A record type that has neither the language nor English** gives the only name it has (`pickText`, which exists already). Names above 60 characters are left out, not cut.
- **In `observe`, a workspace already at its quota counts `over.voice.seconds_month` twice for one call**: once by the request path, once by the handler with the seconds. `records.importStart` does the same.
- **Outside "Owns":**
  - `decodeBase64` of `connectors/secret-box.ts` is now exported and used here.
  - The search of database and output moved out of `test/connectors/leak.test.ts` into `test/connectors/sinks.ts`, so that it is not written twice. The WAV maker of `sound.test.ts` moved to `test/voice/support.ts`.
  - `assistant.*` is left out of the two test plans (`src/testing.ts`, `test/billing/support.ts`). `limits/status.test.ts` lists the new quota. `docs/ARCHITECTURE.md` section 10 has the row the contract test asks for.

For the reviewer:
- The reporter's envelope hides long base64 by itself (`scrubSecrets`), so searching envelopes alone could never show a sound. The test therefore also searches the errors as they were handed to the reporter.
- `config` also costs the person the seconds of the call: the brief counts before the provider is asked.

Skipped: none. The check against the real provider belongs to a later step (Q46.80).

UI deferred:
- TAS3, TAS3S03b: a microphone in the assistant that records at most two minutes, calls `voice.transcribe` and shows the text, with a message for each code (`sound_kind`, `sound_long`, `sound_empty`, `voice_language`, `voice_day`, `AI_UNAVAILABLE`, `QUOTA_EXCEEDED`).
- TAS3, TAS3S03b: the quota `voice.seconds_month` in the plan tab of the staff app; `limits.status` already lists it.

Existing code (rule 14): nothing generic was written, so nothing was searched. The sound reader, the counters, the quota and the speech adapter are the repository's own.
