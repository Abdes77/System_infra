# TLFKS12a · Letter checker, part 1: numbers, prices, claims, language

## Outcome

A model writes the letter; this code refuses it when it says something no source holds. This part answers: does every number, price and claim stand in a fact that the letter names, and is the letter in its language?

## Read

- docs/design/part-39.md sections 4.5 ("What") and 9.5; autobuild/SPEC.md Q39.112; packages/finder/src/types.ts (`LetterDraft`, `LetterContext`, `LetterProblem`); src/internal/words.ts

## Owns

- packages/finder/src/internal/letter-claims.ts, src/data/claim-words.json, test/letters-good.ts, test/letter-claims-run.ts, test/letter-claims.test.ts, test/letter-claims.node.test.ts

## Interfaces

- `claimProblems(draft: LetterDraft, ctx: LetterContext): LetterProblem[]`: any of `price`, `claim_without_fact`, `language`, in this order, each once. Subject and paragraphs are read alike.
- Sources: the texts of `ctx.facts` for the ids in `draft.usedFacts`. An id that is not in `ctx.facts` → `claim_without_fact`. The quote is a source only when `draft.usedQuote` equals `ctx.quote` exactly, only for numbers and never for a price; a `usedQuote` that differs → `claim_without_fact`.
- **Numbers**: digits with the separators of the five languages (`1 200`, `1,200`, `1.200`, `12,5 %`), compared by value; `20` in a fact does not hold `2` or `200`; percent only by percent. Number words from two on in the five languages count like digits; "one" words do not, since they are also articles.
- **Price**: an amount beside a currency sign, code or word (kr, SEK, NOK, €, EUR, £, $, CAD …), or "free", "gratis", "ilmainen", "gratuit": a used fact must hold the same amount with the same currency; else `price`.
- **Claims**: per language the words and phrases that promise or compare (first, best, leading, cheapest, only, guaranteed, certified, award-winning, number one, always, never, and their forms; Finnish forms by listed forms, not by cutting endings): the same word or one of its listed forms must stand in a used fact. A list in which harmless words do not hit ("first of all", "at first", "best regards", "i första hand", "bästa hälsningar") through longer phrases that allow.
- **Language**: count frequent small words of the five languages; `language` when another language has clearly more hits than `ctx.language` and there are at least 20 words. A quote or a name in another language does not turn a letter.

- `test/letters-good.ts`: `GOOD_LETTERS: Record<FinderLanguage, { draft: LetterDraft; ctx: LetterContext }>`, one letter a language that is good for **all** of `checkLetter`, not only for claims (TLFKS12b reads it): subject 3 to 60 characters, at most 120 words, one `https` link on a domain of `ctx.domains`, no person greeted, no pressure, a number, a price and a claim that a used fact holds.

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

- `node packages/finder/test/gate.mjs purity surface internal internal.node letter-claims letter-claims.node` exits 0: `GOOD_LETTERS` give nothing; at least 12 changes of each, as short tuples (long texts are named constants), each naming the problem it must give or none; numbers in all writings, a number split over two sentences, a price in another currency, a price from the quote, a claim whose fact exists and is not named in `usedFacts`, a letter in another language for each pair with English
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

## Out of scope

Length, subject, link, greeting, pressure and `checkLetter` itself (TLFKS12b, which calls `claimProblems`).
