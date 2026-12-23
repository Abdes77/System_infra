# TLFKS11b · What an answer means, in five languages

## Outcome

A "no" in an answer is found by lists, without a model. It is one of two readers, so it need not find everything, but it must never take the sentences we wrote ourselves for the answer.

## Read

- docs/design/part-39.md section 4.7; autobuild/SPEC.md Q39.111; packages/finder/src/types.ts (`AnswerMeaning`, `FinderLanguage`); src/internal/words.ts
- packages/server/src/inbox/email/body/clean.ts (how the inbox cuts quotes: read for the forms of mail programs; it cannot be imported)

## Owns

- packages/finder/src/answer.ts, src/data/answer-phrases.json, src/data/quote-marks.json, test/answer-examples.jsonl, test/answer-run.ts, test/answer.test.ts, test/answer.node.test.ts

## Interfaces

- `newTextOf(message: string): string`: the plain text without quoted lines (`>`, also nested, with or without a space) wherever they stand, above, below or between; without the line that introduces them (`On … wrote:`, `Den … skrev …:`, `… kirjoitti:`, `Le … a écrit :`, `… skrev:`, also broken over two lines); without a forwarded block or an Outlook header block (`From:/Från:/Lähettäjä:/Fra:/De :` followed by at least two more header lines) to the end of the message or to the next line that is clearly new. In doubt a line stays: a line too many costs less than a lost "no". Line ends `\r\n`; the result is trimmed.
- `answerMeans(text: string, language: FinderLanguage | null): AnswerMeaning`, over the text of `newTextOf`. Lists `stop` ("remove us", "ta bort oss"), `refusal` ("no thanks", "nej tack", "not interested") and `other` (phrases that hold such words and mean something else: "no problem", "don't stop", "inga problem", "not now, but in March") per language. The longest phrase at each place wins, whole words. Any `stop` found → `stop`; else any `refusal` → `refusal`; else `other`. The lists of all five languages are always read, since people answer in English; when two languages give the same phrase another meaning, the list of `language` decides, then `stop` before `refusal` before `other`.
- A single "no", "nej", "ei", "nei", "non" counts as a refusal only when it is the whole text or its first word followed by a stop sign or comma: `answerMeans` handles this itself, not the lists.

## Rules of this track

- The gate of this step is the list under "Done when". This holds for the builder and the reviewer: neither runs `pnpm verify` or `pnpm test:e2e` (TLFKS14 does); the commands under "Done when" take their place. Nobody can be asked: take the default and add a line `- <step id>: …` at the end of the section `## Final build, track TLFK` of docs/DECISIONS.md. Put the same lines into the report under `Decisions:`, since the calling session copies them from there.
- `src` is pure: it imports only relative files, `tldts` and `libphonenumber-js`; no clock (`Date.now`, `new Date()` without an argument), no randomness, no network, no `process`; `Intl` only in `src/days.ts`. `test/purity.test.ts` checks it. Plain Node runs the files: imports end in `.ts`, JSON with `with { type: 'json' }`, no `enum`, namespace or parameter property.
- `pnpm check` refuses the words `company`, `companies`, `contact`, `deal` as names and in strings of `src/**/*.ts`. Say `legal_person`, `business`, `approach`. `.json` is not read: every word list and every text for people stands in `src/data/*.json`. A list of phrases may be one text separated by `|`, which keeps the file short.
- Everything a module file exports is public, and `test/surface.test.ts` refuses a name that is not on its list. What modules share stands in `src/internal/`.
- Tests that run in both environments: `test/<name>-run.ts` exports `register…Tests(windowType)`, called by `test/<name>.test.ts` (happy-dom) and `test/<name>.node.test.ts` (node), as `packages/ads-signals/test/fatigue-run.ts` and its two callers do.
- At most about 770 lines of code, data and tests together. No real mailbox, website, model or account.
- Other steps may be built at the same time: a red check in a file you do not own is not yours to repair; name it in the report. Nothing under `packages/server`, no migration, no feature key, no screen.
- Frozen: `packages/finder/src/types.ts`, `src/index.ts`, `test/gate.mjs` (TLFKS01a) and the files of TLFKS01b (`src/internal/{hash,canonical,words,domain,languages,dates}.ts`, `src/data/shared-hosts.json`, `test/random.ts`). A fault there: do not edit it, describe it in the report; the calling session repairs it in the main tree between two steps and runs `gate.mjs internal internal.node same same.node`.

## Done when

- `node packages/finder/test/gate.mjs purity surface internal internal.node answer answer.node` exits 0: `answer-examples.jsonl` with 100 examples per language, `[language, text, meaning]`, one JSON value per line (`.jsonl`, read with `node:fs` from `import.meta.dirname` (`new URL` fails in happy-dom); biome leaves it alone), at least 30 of each meaning per language, written before the lists; all right. 40 whole messages for `newTextOf` in the forms of Gmail, Outlook, Apple Mail and a telephone, in all five languages, with the answer above, below and between; our own letter's stop sentence in a quote never gives `stop`; an empty text gives `other`; a text of 200,000 characters and one of 50,000 `>` signs take under a second (no pattern that explodes)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

The examples file and the lists are most of the 770 lines; keep the code small.

## Out of scope

The AI reader, stops, silence (TLFN). Out-of-office notes (TLFE): they give `other`.
