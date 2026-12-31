# TLFKS12b · Letter checker, part 2: form, link, greeting, pressure; `checkLetter`

## Outcome

`checkLetter` names every problem of a letter a model wrote. An empty list is the only way a letter leaves.

## Read

- docs/design/part-39.md sections 4.5 ("What"), 6.3 (names of people) and 9.5; autobuild/SPEC.md Q39.112; packages/finder/src/types.ts (letters); src/internal/{letter-claims,words,domain}.ts; test/letters-good.ts (`GOOD_LETTERS`: start from these)

## Owns

- packages/finder/src/letter.ts, src/data/letter-words.json, test/letter-run.ts, test/letter.test.ts, test/letter.node.test.ts; packages/finder/src/internal/letter-claims.ts only to repair a fault that a letter here proves

## Interfaces

- `checkLetter(draft: LetterDraft, ctx: LetterContext): LetterProblem[]`: every problem once, in the order of the type; never throws (a draft of the wrong shape gives `length`). Subject and all paragraphs are read, with invisible characters (zero width, soft hyphen, direction marks) removed first; such a character in the draft is itself `instruction`.
- `length`: more than 120 words (`number` 2: 60), no word, or a paragraph that is empty. `subject_length`: not 3 to 60 characters, or a line break. `subject_false_reply`: begins with `Re:`, `Fwd:`, `Fw:`, `Sv:`, `Vs:`, `VL:`, `Vb:`, `Tr:`, also `RE :` and `[Re]`, or all capitals with more than one word or more than five letters.
- `price`, `claim_without_fact`, `language`: from `claimProblems`.
- `link`: more than one link in the whole draft, one that is not `https`, one for which `sameOwnDomain` holds with none of `ctx.domains` (two shops on one shop host: refused), one with a user name, a bare host name or an e-mail address, HTML or Markdown links and pictures.
- `greets_person`: a greeting word of the five languages followed by a name that is neither `prospectName` nor a general word (all, team, there, "hej på er"); "Dear Mr", "Bonjour Madame Dupont"; also a named person addressed later ("as you wrote, Anna").
- `pressure`: urgency and threats ("last chance", "only today", "act now", "before it is too late"), more than one exclamation mark. `placeholder`: `[Name]`, `{{x}}`, `<name>`, `XXX`, `lorem ipsum`, "insert … here". `instruction`: text for or from a model ("as an AI", "ignore previous", "here is the letter", "system prompt", role marks). `sensitive`: health, belief, origin, politics, sexuality, money troubles or a crime of the recipient.
- Phrases in five languages, all read whatever the letter's language, through `findPhrases`.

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

- `node packages/finder/test/gate.mjs purity surface internal internal.node letter letter.node letter-claims letter-claims.node` exits 0: at least 150 letters, 30 in each language, at least 8 of them good; one good letter a language and the others as short tuples (what changes, the exact list they must give), long texts as named constants; every problem in every language; both edges of 120 and 60 words, 3 and 60 characters; the tenant's own subdomain allowed; two problems at once
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

## Out of scope

The fixed part and `finishLetter` (TLFKS13): its links and address are not part of the draft and are never checked here. The task that writes letters (TLFE).
