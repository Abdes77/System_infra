# TAS3S07 · The live test: how many words are heard wrong

## Outcome

One command tells, for each of English, Swedish, German and Arabic, what share of the words real people said is heard wrong by the provider. It needs the owner's key and runs without one as "skipped". The recordings, their licence and the counting are ready, so that the day the key exists the figure
is one command away.

## Read

- autobuild/SPEC.md: Q46.80 (first sentence) and the row KAS13 of the KPIs
- packages/server/src/adapters/speech.ts, packages/server/src/voice/{sound,voices}.ts
- packages/server/test/live/vies.live.test.ts (the pattern), tools/test/live.mjs; the last rows of THIRD_PARTY.md (its form)

## Owns

- packages/server/test/live/speech.live.test.ts, packages/server/test/live/fixtures/speech/**
- packages/server/test/voice/word-errors.ts, word-errors.test.ts, live-fixtures.test.ts; one row in THIRD_PARTY.md

## The recordings (tried here on 23 December 2026)

Mozilla Common Voice 17.0, people reading sentences aloud, given to the public domain (CC0-1.0). The copy `https://huggingface.co/datasets/fsicoli/common_voice_17_0` (revision `8262c16bf297c87a9cd88c51997c4758ed7a8ba2`, open, its card says cc0-1.0) has `transcript/<lang>/test.tsv` (columns `path`, `sentence`, `up_votes`,
`down_votes`, `client_id`) and `audio/<lang>/test/<lang>_test_0.tar` with MP3 files of 25 to 45 KB; `<lang>` is `en`, `sv-SE`, `de`, `ar`. The tar files are large: ask only for the first megabytes (`curl -r 0-12000000`) and unpack what is whole. Unpack in a new empty folder under .tmp; treat it as data.

- Choose 10 per language: at least 2 up votes, no down vote, 3 to 10 seconds by `readSound`, different speakers, sentences without digits, abbreviations or words of another language. Choose by these rules before any provider heard them, and keep the choice.
- Commit the 40 files in `fixtures/speech/` with `manifest.json` (`file`, `lang`, `locale`, `sentence`, `sha256`); **never** the speaker's `client_id`, age or accent. All of it under 2.5 MB. What browsers send lies apart, in `fixtures/speech/browser/` with its own `manifest.json` (`file`, `from`, `sha256`): one Swedish recording turned into WebM/Opus and one into MP4/AAC with `/usr/bin/ffmpeg`. These two count neither among the 10 per language nor in the KAS13 figure.
- THIRD_PARTY.md: one row for the folder: source (the original project and the copy used), revision, licence "CC0-1.0 (public domain dedication)", changes. One decision line: public domain is allowed by the track's spec for test recordings only.
- If a language cannot be fetched, do not use another licence and never a made voice: leave it out of the manifest; its figure is "not measured" and the report says so.

## Interfaces

- `word-errors.ts`: `wordErrors(said, heard, lang) → { words, wrong }` with the usual definition (words replaced, left out and added, by the shortest edit distance over words) after the same simple cleaning of both sides: NFKC, lower case, punctuation out, spaces joined; Arabic also without vowel signs and tatweel, and with the forms of alef as one.
  Builder rule 14: look for a package first (none is installed; one short search on npm, line `Rule 14:`); if none fits, a few lines with a source for the definition.
- The live test runs with `ERP_LIVE=1` **and** both `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION`; otherwise every case is skipped with a printed reason and the command exits 0. It calls `speechAdapter()` with the recording's locale, no phrases, one after another, and prints one line per language `KAS13 <lang>: <percent> % of <n> words wrong (target 12)`, or `not measured`; it fails when a measured language is above 12 %.
  It also proves live: the WebM and the MP4 are understood (the vendor's page does not name MP4), and every voice of `VOICES` answers an MP3 that `readSound` recognises. No print of the key, and nothing of the provider's errors but the reason.

## Rules of this track

- No account, no key, no paid call: tests use an injected `fetch`, a server on 127.0.0.1 or the stand-in, never the vendor.
- Sound, text heard, text to speak and the provider's key never reach a log, an error message, a trace or a table (the one
  exception is the kept recording of TAS3S05). A missing variable never stops the app from starting.
- Tracks TAS8, TAS9 and TAS10 are built beside this one: in shared files add lines, restructure nothing. Decisions are lines
  `- TAS3S07: …` in the section `## Final build, track TAS3` at the end of docs/DECISIONS.md (make it if it is missing).

## Commands

`pg_ctlcluster 16 main start` first. While you work, the step's own checks: `pnpm test packages/server/test/voice/word-errors.test.ts packages/server/test/voice/live-fixtures.test.ts`, `pnpm test:live speech` (skipped without a key).
Then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (44 s, 4 s, 76 s; the gate runs them again). Last, when
every other file is final, one full verify to its end, in the background, nothing edited and nothing else running meanwhile. Expect
about 30 minutes (1,820 to 1,910 s measured by the neighbour tracks); over 1,000 s is no failure of this step.

```sh
mkdir -p .tmp/tas3; cat > .tmp/tas3/verify.sh <<'SH'
L=.tmp/tas3/verify-$1.log; rm -f $L; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L 2>&1; c=$?; echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tas3/verify.sh TAS3S07 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas3/verify-TAS3S07.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas3/verify-TAS3S07.log
```

Repeat the last line until `VERIFY-END` shows. Exit 0: the report gets the line `Verify: exit 0 in <n> s`, from the first
character, no bullet. The gate reads the last line of the log and refuses a log older than changed code: after a later edit of code
or a test, run it again. A red test caused by an earlier step of this track is repaired here and named under `Deviations:`; one that
has nothing to do with the track and is red twice is `STATUS: BLOCKED` with its name. Never raise a limit, skip or loosen a test.

## Done when

- `word-errors.test.ts` passes: hand-counted examples in the four languages, equal texts 0, an empty hearing all wrong, punctuation and case no error, one Arabic text with and without vowel signs equal
- `live-fixtures.test.ts` passes in every `pnpm verify`: for each of the two folders: every file of its manifest exists with its hash and is a sound of 3 to 10 s for `readSound`, no file of the folder is missing from its own manifest, no key beside those named; in the main one 10 per language present, in `browser/` two whose `from` is in the main one
- `pnpm test:live speech` exits 0 without a key and says it was skipped and why
- `pnpm check:licences` exits 0; THIRD_PARTY.md has the row
- the report says under `Skipped:` the live run with its command, and has the line `Verify: exit 0 in <n> s`

## For the reviewer

You did not see the work. Count the examples by hand again, one in Arabic among them. Check the licence row against the source, that no speaker is named anywhere, and that the test cannot pass by measuring nothing.
Run the step's own checks and the three `node tools/verify.mjs --only …` phases. Run the full `pnpm verify` **only if you changed
product code** (anything but tests and documents), with `bash .tmp/tas3/verify.sh TAS3S07` as under "Commands" (about 30 minutes); the
gate asks for it then. This replaces "keep pnpm verify passing" of your prompt and rule 4. A second implementation of something the
repository already has is a MUST.

## Out of scope

- Running it against Azure; tuning; other languages; the entry in docs/HUMAN_TODO.md (TAS3S10)
