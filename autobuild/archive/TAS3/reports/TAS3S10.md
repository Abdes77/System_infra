STATUS: DONE

# TAS3S10: Documents

Attempt 2. Attempt 1 had written the five documents, but the gate failed: the four items of `docs/HUMAN_TODO.md` began with `- **12.TAS3-`, and the gate asks for lines that begin with `12.TAS3-`. They now have the form of section 12. This attempt also read the new text against the code again and corrected a few sentences (listed at the end).

## Done when

1. **Each heading exists, and every path, command, key, code and number exists in the code.** The gate's own command (four headings, `settings/voice`, `autobuild/UI_DEFERRED.md` unchanged against the merge base, at least four `12.TAS3-` lines, `AZURE_SPEECH_REGION`) exits 0.
   Checked with grep and by reading the files the statements are about. A script took the 120 backticked tokens of the added lines and looked for each with `git grep` in `packages`, `apps`, `tools`, `e2e`, `package.json` and `.env.example`. Twelve are not there literally, each for a known reason:
   - composed commands: the two `pnpm test <folder>` lines, the `AZURE_SPEECH_KEY=... pnpm test:live speech` line, `AZURE_SPEECH_REGION=swedencentral`;
   - a file named without its folder: `harden-traces.test.ts` (in `packages/server/test/voice/`);
   - a key template: `voice-seconds:<tenant>:<user>` (`dayKey` in `voice/limits.ts`);
   - from the design or the spec: `api.eu.deepgram.com`, the two `.../data-privacy-security` pages, `parseBuffer`, `docs/plan/**`;
   - said to be wanted and not built: `defineJob({ account: 'records' })`.
2. `node tools/verify.mjs --only check`: exit 0 (`selftest ok: 219 fixtures of 41 checks`, `verify: pnpm check ok in 76.1 s`). `node tools/checks/owner-docs.mjs`: exit 0 (`owner-docs ok: CLAUDE.md, docs/HOWTO.md and docs/RUNBOOK.md are complete`). `report.mjs` was not run, as the brief says.
3. `pnpm settings:docs`: exit 0; `docs/SETTINGS.md` is unchanged (not in `git status`).
4. `git status --short` before this report: the five documents (`docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`, `docs/HOWTO.md`, `docs/HUMAN_TODO.md`) and `autobuild/state.json`, which is the orchestrator's and which this step did not edit. `autobuild/UI_DEFERRED.md` is unchanged.

Nothing was asked of the owner again: `docs/ACCOUNTS.md` has no speech account. No full `pnpm verify` (the brief: documents only). No code changed. Existing code (rule 14): nothing was written that could be searched for.

Deviations:
- **Sentences of attempt 1 made exact against the code:** a provider measurement over 121 s is `sound_long`; `config` also for one variable only or a region off `EU_SPEECH_REGIONS`; the month quota refuses only when limits are enforced; an unmeasured sound counts "at least" what its bytes hold; only a call the provider fails adds no `voice_seconds`; a new provider needs the live test's two variable names changed; the six voice names are among what is not verified.

Skipped: none new. The live run and the prices are items 12.TAS3-3 and 12.TAS3-4 of `docs/HUMAN_TODO.md`; the account and the privacy texts are 12.TAS3-1 and 12.TAS3-2.

For the chain session:

1. **The assistant's rules for `voice.*`.** Whichever of TAS3 and TAS8 lands second adds this file, `packages/server/src/assistant/rules/voice.ts`:

```ts
// The assistant's rules for `voice.*` (docs/design/part-46.md 4.1): it uses none of them.
import { defineRules } from './types.ts';

defineRules('voice', {
  'voice.transcribe': {
    class: 'never',
    why: 'The microphone is the person\'s: only they decide when they are heard.',
  },
  'voice.speak': {
    class: 'never',
    why: 'Reading aloud is started by the person at their own device, never by the assistant.',
  },
  'voice.recordingList': {
    class: 'never',
    why: 'Kept recordings are for the person who spoke alone, not for the assistant.',
  },
  'voice.recordingRemove': {
    class: 'never',
    why: 'Only the person who spoke removes a recording of theirs.',
  },
});
```

2. **`en.json` (TAS3S02).** TAS8 also adds a top-level `"assistant"` to `packages/i18n/locales/en.json`. Two such keys merge without a conflict and the last one silently wins. The second track to land joins both into one object, runs `pnpm i18n:test-language`, and keeps `'assistant'` once in the list of `packages/i18n/test/i18n.test.ts`. If a settings module named `assistant` exists by then, both lists go into one `defineModule('assistant', [...])`.
3. **Front door (TAS3S08, measured, not changed).** With `limits.enforce` on, four people whose calls hang take all four places of the workspace in that process. Five other requests (`me.get`) each waited 2.05 s and got 429 `TENANT_BUSY`. In `observe` they were answered in 70 to 80 ms.
4. **The sweep in an account that does not pay (orders 652 and 684).** `voice.recordings.sweep` must run in every billing stage, because it only deletes. Its wanted value is `defineJob({ account: 'records' })`, a form that is not in this branch: wanted, not built.
5. **For TAS7** (post on the board; Q46.144 does not say it yet):
   - before the first recording the microphone shows that the sound will be kept, for 30 days (`keeping` of `voice.recordingList`);
   - each code has its text: `sound_kind`, `sound_long`, `sound_empty`, `voice_language`, `voice_day`, `voice_text_empty`, `AI_UNAVAILABLE`, `QUOTA_EXCEEDED`, and the recorder's `unsupported`, `denied`, `no_microphone`, `busy`, `empty`, `failed`;
   - a button that reads an answer aloud cuts longer answers to 1,500 characters (TAS3S04);
   - a screen that closes while the microphone question is open cancels the recording when it comes: `startRecording().then((r) => r.cancel())` (TAS3S08).
6. **For TUI08** (post on the board): the limits `voice.user_day_seconds` (default 1,800, raised per workspace with `overrides.setLimit`) and `voice.seconds_month` in the staff's plan page (`apps/admin/src/views/tenants/plan.tsx` names neither today).
7. **Found earlier, not changed:** right to left, the thumb of `Switch` in `@erp/ui` slides out of its track when on (TAS3S06b); `decodeCursor` in `packages/server/src/procedures/print.ts` takes the year 0, so `print.outputs` can answer 500 to a made-up cursor (TAS3S08).

The `UI deferred:` lines of TAS3S02 (the switch) and TAS3S05 (the switch and the list of own recordings) are built (TAS3S06b) and are not repeated.
