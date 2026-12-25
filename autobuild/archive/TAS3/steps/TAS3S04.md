# TAS3S04 · Speaking: `voice.speak`

## Outcome

A member of a workspace with `assistant.voice` sends at most 1,500 characters and gets an MP3 of them in the language asked, within the same daily allowance and monthly quota as listening. No text, however
hostile, can become markup for the provider, and none stays anywhere.

## Read

- autobuild/SPEC.md: Q46.73, Q46.74, Q46.75, Q46.76
- packages/api-contract/src/contract/voice.ts, packages/server/src/procedures/voice.ts, packages/server/src/voice/*.ts, packages/server/test/voice/{transcribe,nothing-kept}.test.ts (TAS3S01, S03a, S03b: follow them)
- packages/server/src/adapters/speech.ts; packages/api-contract/src/quota.ts; packages/server/test/isolation-inputs/voice.ts

## Owns

- the `speak` member of the contract, of procedures/voice.ts and of `QUOTA_SITES`; packages/server/src/voice/speak.ts
- packages/server/test/voice/{speak,ssml-hostile}.test.ts; its case in nothing-kept.test.ts; its entry in isolation-inputs/voice.ts; `voice.speak` in the list `spends` of packages/server/test/billing-stage/matrix.test.ts ("classifies the procedures the design names")

## Interfaces

- `voice.speak({ text (1 to 1,500 characters), lang? }) → { audio: base64, contentType: 'audio/mpeg' }`: feature `assistant.voice`, scope `tenant`, effect `spend`, quota `voice.seconds_month`.
- The same order and helpers as `voice.transcribe` (reuse, do not copy): support session or preview `FORBIDDEN`; language as there, and a language without a voice is `VALIDATION` `voice_language`; a text with nothing to say after the
  forbidden characters and outer spaces are gone is `VALIDATION` `voice_text_empty` (path `text`); quota; the day's seconds; the provider, with the request's `signal`.
- Spoken seconds are the characters sent (code points) divided by 15, rounded up; they count in `voice_seconds` and in the day's allowance. `voice_out_characters` counts the characters, `voice_requests` 1.
- `ssmlOf` and `voices.ts` exist: change them only for a mistake the hostile cases show, and say so.

## Rules of this track

- No account, no key, no paid call: tests use an injected `fetch`, a server on 127.0.0.1 or the stand-in, never the vendor.
- Sound, text heard, text to speak and the provider's key never reach a log, an error message, a trace or a table (the one
  exception is the kept recording of TAS3S05). A missing variable never stops the app from starting.
- Tracks TAS8, TAS9 and TAS10 are built beside this one: in shared files add lines, restructure nothing. Decisions are lines
  `- TAS3S04: …` in the section `## Final build, track TAS3` at the end of docs/DECISIONS.md (make it if it is missing).

## Commands

`pg_ctlcluster 16 main start` first. While you work, the step's own checks: `pnpm test packages/server/test/voice`, `pnpm test packages/server/test/billing-stage packages/server/test/isolation/procedures.test.ts`.
Then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (44 s, 4 s, 76 s; the gate runs them again). Last, when
every other file is final, one full verify to its end, in the background, nothing edited and nothing else running meanwhile. Expect
about 30 minutes (1,820 to 1,910 s measured by the neighbour tracks); over 1,000 s is no failure of this step.

```sh
mkdir -p .tmp/tas3; cat > .tmp/tas3/verify.sh <<'SH'
L=.tmp/tas3/verify-$1.log; rm -f $L; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L 2>&1; c=$?; echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tas3/verify.sh TAS3S04 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas3/verify-TAS3S04.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas3/verify-TAS3S04.log
```

Repeat the last line until `VERIFY-END` shows. Exit 0: the report gets the line `Verify: exit 0 in <n> s`, from the first
character, no bullet. The gate reads the last line of the log and refuses a log older than changed code: after a later edit of code
or a test, run it again. A red test caused by an earlier step of this track is repaired here and named under `Deviations:`; one that
has nothing to do with the track and is red twice is `STATUS: BLOCKED` with its name. Never raise a limit, skip or loosen a test.

## Done when

- `speak.test.ts`: each of the six languages by `lang` and by the stored locale, a language without a voice, 1,500 and 1,501 characters, only spaces, feature off, support session, preview, allowance shared with listening (heard plus spoken pass the limit together), quota, metrics after success and failure, no key when hosted, a cancelled request ends the provider call and its seconds stay counted; provider and failures through `setSpeechForTests`
- `ssml-hostile.test.ts` captures the body Azure would get (injected `fetch`) for at least 30 texts: closing tags, a second `<voice>`, `<audio src>`, `<break>`, entities already escaped, CDATA and comment ends, processing instructions, a doctype with an entity, NUL and control characters, lone surrogates, marks that turn the writing
  direction, emoji, Arabic, 1,500 times `&`. Each body parses as XML with exactly one `speak` and one `voice` element, no other element, attributes only ours, and its text is the text that was sent
- `nothing-kept.test.ts` also covers the spoken text, in every form of `formsOf`
- `pnpm test packages/server/test/voice` passes and `node tools/checks/quota-sites.mjs` exits 0; `pnpm test packages/server/test/billing-stage` passes
- the report has the line `Verify: exit 0 in <n> s`

## For the reviewer

You did not see the work. Attack the markup: write ten texts of your own. Check that spoken and heard seconds share one allowance, that nothing was copied from the listening procedure that could be called, and that no text is left in a sink.
Run the step's own checks and the three `node tools/verify.mjs --only …` phases. Run the full `pnpm verify` **only if you changed
product code** (anything but tests and documents), with `bash .tmp/tas3/verify.sh TAS3S04` as under "Commands" (about 30 minutes); the
gate asks for it then. This replaces "keep pnpm verify passing" of your prompt and rule 4. A second implementation of something the
repository already has is a MUST.

## Out of scope

- Playing the sound in the browser (TAS7); longer texts and streaming; keeping spoken sound (never kept)
