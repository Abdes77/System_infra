STATUS: DONE

Verify: exit 0 in 1819 s

Built: `voice.speak` (contract, procedure, `packages/server/src/voice/speak.ts`), under the quota `voice.seconds_month`. A member's text of at most 1,500 characters becomes an MP3 in base64.

## Done when

- **`speak.test.ts`** (25 tests, through `testApp`), passes in `pnpm test packages/server/test/voice`:
  - Language: each of the six by `lang` (with another one stored) and by the stored locale; none stored or one without a voice gives English; a named one without a voice is `voice_language`.
  - 1,500 letters and 1,500 emoji are taken and count 100 s; one more is `BAD_REQUEST`. Only spaces, or only characters XML forbids, is `voice_text_empty`.
  - Feature off `NOT_FOUND`; support session and both kinds of preview `FORBIDDEN`. After each refusal the tests check that the provider was not asked, no usage was written and the day's count is 0.
  - Allowance: 6 s heard and 5 s spoken pass a limit of 10 together, in both orders; eight mixed calls at once hold to the limit. Quota: refused in `enforce` before the day is counted, filled by both ways together, only counted in `observe`.
  - Metrics after success and after failure; `config` when hosted without a key; a cancelled request reaches the provider call as an abort and its seconds stay counted.
- **`ssml-hostile.test.ts`** (52 tests) passes: 50 texts, each through the app and the real adapter with a stand-in `fetch`, in turn in the six languages.
  - Each body is matched as a whole against the only shape allowed (our two tags, and between them characters or our seven references), then read with `htmlparser2`: one `speak`, one `voice`, our attributes, the text as sent.
  - `ssmlOf` and `voices.ts` needed no change.
- **`nothing-kept.test.ts`** (7 tests) passes, now with a marker in the spoken text in every form of `formsOf`: 16 reported errors, 32 or more error answers, console, stdout, stderr, the workspace's rows and every other schema.
- **`pnpm test packages/server/test/voice`** passes, as does **`packages/server/test/billing-stage`** (run together with `isolation/procedures.test.ts` and `packages/api-contract`: 1,260 passed, 1 failed). The failure was the contract test that reads `docs/ARCHITECTURE.md`: I had written the new row in the wrong form. Corrected; `packages/api-contract` and the voice tests then passed (298), and so did the full verify.
- **`node tools/checks/quota-sites.mjs`**: `quota-sites ok: 7 quota sites`. **`pnpm check:contract`**: `contract ok`, 660 procedures.
- `--only typecheck`, `--only lint` and `--only check` each passed before the correction of `docs/ARCHITECTURE.md`; the full verify ran after it. No code, test or document but this report changed after the full run.

The tests notice faults. Four were put in one at a time and removed again:

| Fault | What failed |
| --- | --- |
| only `<` escaped in `ssmlOf` | 41 tests, nearly all in `ssml-hostile` |
| the input written to the console | `nothing-kept` |
| the request's signal not passed on | `speak`, `nothing-kept` |
| an error that quotes the text | `speak`, `nothing-kept` |

Deviations:
- **1,500 characters are code points**, as the seconds are counted, so an emoji is one.
- **The text is sent without its outer spaces**, and only what is sent is counted. The brief names them only for the empty text.
- **Listening was changed so that both ways share code**, with the same behaviour: the count before the provider is asked is `countVoice` in `voice/limits.ts`; `languageOf` is exported from `transcribe.ts`; refusals and error mapping are one wrapper in `procedures/voice.ts`.
- **Test helpers moved for the same reason**: the calls and counters of `transcribe.test.ts` are now in `test/voice/calls.ts`, the XML reading of `test/adapters/speech.test.ts` in `test/voice/support.ts` (it now also lists comments, CDATA and instructions). No assertion of those two files changed.
- Outside "Owns": the `voice` row of `docs/ARCHITECTURE.md` section 10, which the contract test asks for, and lines in `docs/DECISIONS.md`.

For the reviewer:
- Marks that turn the writing direction, characters without a width and the control characters XML allows (such as U+0085) are sent as text; a text of only such characters is not `voice_text_empty`.
- Not tested: how long a sound 1,500 emoji or digits give. They are read out as words, so it can be far longer than the 100 s counted; above the adapter's 4 MiB or 10 s it is `AI_UNAVAILABLE`. TAS3S08 looks at the bill.

Skipped: none. The check against the real provider belongs to a later step (Q46.80).

UI deferred:
- TAS3, TAS3S04: a button in the assistant that reads an answer aloud, calls `voice.speak` and plays the MP3, with a message for each code (`voice_text_empty`, `voice_language`, `voice_day`, `AI_UNAVAILABLE`, `QUOTA_EXCEEDED`); longer answers must be cut to 1,500 characters.

Existing code (rule 14): nothing generic was written, so nothing was searched. Escaping, adapter, counters and quota are the repository's own; the tests read XML with `htmlparser2`, already installed.
