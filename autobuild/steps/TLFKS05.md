# TLFKS05 · Legal form and address kind

## Outcome

Two small functions decide what the law table is asked about: is this a legal person, and is this address a general one. In doubt both say what closes: `unknown`, `personal`.

## Read

- docs/design/part-39.md section 5 ("Legal form", "General address"); autobuild/SPEC.md Q39.104, Q39.105
- packages/finder/src/types.ts (`LegalFormFacts`, `LegalForm`, `AddressKind`); src/internal/{words,domain}.ts

## Owns

- packages/finder/src/form.ts, src/address.ts, src/data/legal-forms.json, src/data/general-addresses.json, and test/{form,address}-run.ts, test/{form,address}.test.ts, test/{form,address}.node.test.ts

## Interfaces

- `legalFormOf(facts: LegalFormFacts): LegalForm`. Each sign votes; votes for both forms, or none, give `unknown`:
  - **Name**: endings of `country` only (SE FI NO FR IE GB US CA), as whole words at the end or the start, after folding, `A/S`, `S.A.R.L.`, `Inc.` and `Ltd.` read like `AS`, `SARL`, `Inc`, `Ltd`. Two lists per country: legal persons (AB, Oy, Oyj, Ab in Finland, AS, ASA, Ltd, Limited, PLC, LLP, DAC, CLG, SARL, SAS, SASU, SA, SCI, Inc, Corp, LLC, Ltée, Inc. in Québec and the others of that country) and sole traders (`enskild firma`, `toiminimi`, `enkeltpersonforetak`, ENK, `EI`, `auto-entrepreneur`, `micro-entreprise`, `sole trader` …). A partnership or an association only where the country's law makes it a legal person; say the source of each doubtful one in the report. A word that is also an ordinary word (`SA`, `AS`, `EI`, `Co`) counts only at the end. `T/A`, `trading as`: a vote for nobody.
  - **`registerForm`**: Norway's codes (`AS`, `ASA`, `SA`, `STI`, `BA` legal person; `ENK` sole trader; others no vote). Other countries: no vote.
  - **`numbers`**: only Sweden's. Ten digits with or without a dash, or twelve that begin with `16`, `18`, `19` or `20`, with a right check digit (Luhn over the ten): third digit 2 or higher: legal person; else a personal number: sole trader. A wrong check digit: no vote. A VAT number `SE<ten digits>01` counts as its ten digits. No other country's number says the form (decided in the plan: a Finnish, Norwegian or French number is also given to sole traders, and eight British digits may be anything).
  - The function returns only the form and no error text: a personal number must not come out of it in any way.
- `addressKindOf(email: string, siteDomain: string | null): AddressKind`: `general` only when the part before the `@` (lower case, exact) is on the list and `registeredDomainOf` of both sides is equal and known. `siteDomain` may be a host or a web address. No `+` part, no dots removed.
- `general-addresses.json`: per language, about 15 to 30 each, only words that name a function open to everybody. Not on the list: `ceo`, `vd`, `owner`, `hr`, `jobs`, `privacy`, `abuse`, `postmaster`, `noreply`, first names.

## Rules of this track

- The gate of this step is the list under "Done when", not the full `pnpm verify` (that is TLFKS14's). Nobody can be asked: take the default and add a line `- <step id>: …` at the end of the section `## Final build, track TLFK` of docs/DECISIONS.md.
- `src` is pure: it imports only relative files, `tldts` and `libphonenumber-js`; no clock (`Date.now`, `new Date()` without an argument), no randomness, no network, no `process`; `Intl` only in `src/days.ts`. `test/purity.test.ts` checks it. Plain Node runs the files: imports end in `.ts`, JSON with `with { type: 'json' }`, no `enum`, namespace or parameter property.
- `pnpm check` refuses the words `company`, `companies`, `contact`, `deal` as names and in strings of `src/**/*.ts`. Say `legal_person`, `business`, `approach`. `.json` is not read: every word list and every text for people stands in `src/data/*.json`. A list of phrases may be one text separated by `|`, which keeps the file short.
- Everything a module file exports is public, and `test/surface.test.ts` refuses a name that is not on its list. What modules share stands in `src/internal/`.
- Tests that run in both environments: `test/<name>-run.ts` exports `register…Tests(windowType)`, called by `test/<name>.test.ts` (happy-dom) and `test/<name>.node.test.ts` (node), as `packages/ads-signals/test/fatigue-run.ts` and its two callers do.
- At most about 770 lines of code, data and tests together. No real mailbox, website, model or account.
- Other steps may be built at the same time: a red check in a file you do not own is not yours to repair; name it in the report. Nothing under `packages/server`, no migration, no feature key, no screen.
- Do not change `packages/finder/src/types.ts`, `src/index.ts`, `test/gate.mjs` (frozen), nor `src/internal/**` that TLFKS01 wrote, except to repair a fault, which the report then names.

## Done when

- `node packages/finder/test/gate.mjs form form.node address address.node` exits 0: every ending of both lists once by loop; at least 15 cases per country for the form, among them no ending, an ending in the middle of the name, an ending glued to a word, the ending of another country, contradiction of name and number, of name and register; numbers valid, wrong, personal, with a dash, twelve digits, VAT; `contact@`, `kontakt@`, `kontakta@`, `post@`, `info@` on the site's domain general; a name, a free-mail host, another domain, a subdomain, `info+x@`, a broken address
- the numbers in tests are made up and pass the check digit by calculation; no real person's number
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

## Out of scope

What the AI reads about the form (TLFW, it can only make it stricter). The endings of `key-rules-1.json` (TLFKS04a): a list of its own that never changes.
