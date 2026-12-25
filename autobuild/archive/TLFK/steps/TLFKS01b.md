# TLFKS01b · The shared helpers

## Outcome

The small helpers that several later steps need stand in `src/internal`, tested in both environments, and are frozen after this step.

## Read

- packages/finder/src/types.ts, test/purity.test.ts, test/gate.mjs; packages/ads-signals/test/fatigue-run.ts with its two callers
- packages/tax/test/calc-generate.ts lines 23 to 35 (`mulberry32`)

## Owns

- packages/finder/src/internal/{hash,canonical,words,domain,languages,dates}.ts, src/data/shared-hosts.json, test/random.ts, test/internal-run.ts, test/internal.test.ts, test/internal.node.test.ts

## Interfaces (what later steps rely on)

- **src/internal/hash.ts**: `fnv1a64(text: string): bigint`, `fnv1a128Hex(text: string): string` (32 hex digits), `hash53(text: string): number` (the low 53 bits of `fnv1a64`), all over UTF-8 (`TextEncoder`), with BigInt. Vectors: `fnv1a64`: `''` cbf29ce484222325, `'a'` af63dc4c8601ec8c, `'foobar'` 85944171f73967e8; `fnv1a128Hex`: `''` 6c62272e07bb014262b821756295c58d, `'a'` d228cb696f1a8caf78912b704e4a8964, `'foobar'` 343e1662793c64bf6f0d3597ba446f18; `hash53('foobar')` 5701457269057512. (SHA-256 of `@noble/hashes` is not taken: Q39.101 allows two packages only. These hashes find a change, they do not resist somebody who looks for a collision; whoever can change a text can change the pinned file too. One DECISIONS line.)
- **src/internal/canonical.ts**: `canonicalJson(value: unknown): string`: keys sorted by code unit, `undefined` members left out, no spaces; throws a TypeError for what JSON does not hold (NaN, function, bigint).
- **src/internal/words.ts**: `foldText(text): string` (NFKC, lower case, typographic apostrophes and quotes made plain, white space runs to one space, trimmed); `wordsOf(text): string[]` (runs of letters, marks and digits, `'` inside a word kept, after `foldText`); `phraseList(joined: string): string[][]` (a `|`-separated text to word lists); `findPhrases(words, lists): { list: string; start: number; length: number }[]` for `lists: Record<string, string[][]>`: whole words only, at each place the longest phrase of any list wins and the search goes on behind it; two lists with the same phrase: the first named wins.
- **src/internal/domain.ts**: `registeredDomainOf(urlOrHost: string): string | null` with `tldts` in its default form (no private suffixes), lower case, null for an IP address, `localhost` or an unknown suffix. `sameOwnDomain(a: string, b: string): boolean` (web addresses or host names): the registered domains are known and equal; when that domain is in `src/data/shared-hosts.json`, both whole hosts (without a leading `www.`) must be equal and must not be the shared domain itself: `firm.wordpress.com` does not own `wordpress.com`, `a.myshopify.com` not `b.myshopify.com`, and nobody owns `facebook.com`. The list (site builders, shops, link pages, social networks, free mail; about 80) may grow; the one of `key-rules-1.json` (TLFKS04a) never changes, so it is another file.
- **src/internal/languages.ts**: `LANGUAGES = ['sv','fi','nb','fr','en']`; `languagesOf(country): readonly FinderLanguage[]`: SE sv; FI fi, sv; NO nb; FR fr; IE, GB, US en; CA en, fr; else empty; `toFinderLanguage(tag: string): FinderLanguage | null` by the first part of a BCP 47 tag, `no` and `nn` give `nb`.
- **src/internal/dates.ts**: `dayNumber(day: string): number | null` for a real `YYYY-MM-DD`, else null (`2026-02-30` is null).
- **test/random.ts**: `mulberry32(seed)`, `picker(random)` with `below(n)`, `pick(list)`, `chance(p)`.

## Rules of this track

- The gate of this step is the list under "Done when". This holds for the builder and the reviewer: neither runs `pnpm verify` or `pnpm test:e2e` (TLFKS14 does); the commands under "Done when" take their place. Nobody can be asked: take the default and add a line `- <step id>: …` at the end of the section `## Final build, track TLFK` of docs/DECISIONS.md. Put the same lines into the report under `Decisions:`, since the calling session copies them from there.
- `src` is pure: it imports only relative files, `tldts` and `libphonenumber-js`; no clock (`Date.now`, `new Date()` without an argument), no randomness, no network, no `process`; `Intl` only in `src/days.ts`. `test/purity.test.ts` checks it. Plain Node runs the files: imports end in `.ts`, JSON with `with { type: 'json' }`, no `enum`, namespace or parameter property.
- `pnpm check` refuses the words `company`, `companies`, `contact`, `deal` as names and in strings of `src/**/*.ts`. Say `legal_person`, `business`, `approach`. `.json` is not read: every word list and every text for people stands in `src/data/*.json`. A list of phrases may be one text separated by `|`, which keeps the file short.
- Everything a module file exports is public, and `test/surface.test.ts` refuses a name that is not on its list. What modules share stands in `src/internal/`.
- Tests that run in both environments: `test/<name>-run.ts` exports `register…Tests(windowType)`, called by `test/<name>.test.ts` (happy-dom) and `test/<name>.node.test.ts` (node), as `packages/ads-signals/test/fatigue-run.ts` and its two callers do.
- At most about 770 lines of code, data and tests together. No real mailbox, website, model or account.
- Other steps may be built at the same time: a red check in a file you do not own is not yours to repair; name it in the report. Nothing under `packages/server`, no migration, no feature key, no screen.
- Do not change `packages/finder/src/types.ts`, `src/index.ts`, `test/gate.mjs` (frozen). After this step your files are frozen too.

## Done when

- `node packages/finder/test/gate.mjs purity surface internal internal.node` exits 0: every helper with its edges, all vectors, `sameOwnDomain` with each example above
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

## Out of scope

Any function of the public list. The keys of a business (TLFKS04a has copies of its own, on purpose).
