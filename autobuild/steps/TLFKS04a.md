# TLFKS04a · Same business: the keys and their numbered rules

## Outcome

One function says by which keys a business is known. A "no" is kept for ever as a hash of these keys, so an old version of the rules must give the same keys for ever.

## Read

- docs/design/part-39.md section 4.4, "Same business"; autobuild/SPEC.md Q39.103
- packages/finder/src/types.ts (`BusinessFacts`, `KeyRules`); src/internal/{domain,words}.ts; packages/server/src/inbox/leads-resolve.ts (how the repository brings a number to E.164)

## Owns

- packages/finder/src/same.ts, src/data/key-rules-1.json, test/same-run.ts, test/same.test.ts, test/same.node.test.ts, test/key-vectors-1.json

## Interfaces

- `KEY_RULES: readonly KeyRules[]` (now version 1), `keysOf(facts: BusinessFacts, rules?: KeyRules): string[]` (default: the newest), `allKeysOf(facts): string[]` (the keys of all versions, newest first, each once). Never throws.
- A key is `<version>:<kind>:<value>`, in the order `d` registered domain, `e` address, `p` telephone, `n` name with postal code; what is missing or unreadable gives no key. The order is part of the contract: the first key identifies a prospect.
- `d`: `registeredDomainOf(site)`, unless it is in `sharedDomains` (free mail, marketplaces, social networks, site builders, link pages, maps, business directories; world-wide ones and those of the eight open countries). The domain of the e-mail address gives no `d` key of its own.
- `e`: trimmed, lower case; a domain in its ASCII form; not an address: no key. Nothing else is folded: no dots, no `+` part.
- `p`: E.164 of `libphonenumber-js` when `isPossible()`; `00` counts as `+`; read in `country` when there is no `+`; neither: no key; an extension is dropped.
- `n`: `<postal code: capitals, letters and digits only>|<name>`; name: `foldText`, every sign that is no letter, mark or digit is a space, legal endings of **all** countries removed as whole words at the end and at the start until none is left, unless nothing would remain. The country is not in the key and does not choose the endings, so that the same business seen once with and once without a country has the same key (decided in the plan).
- Version 1's lists stand in `key-rules-1.json` alone. TLFKS05 has a list of endings of its own: that one may change, this one never.

## What a change means

`tldts` and `libphonenumber-js` bring their own lists. `KeyRules.tldts` names the version the vectors were made with, and a test compares the newest one with the installed package: an update asks for a new version of the rules. `key-vectors-1.json` holds at least 60 facts with their keys, written from the rules above and not printed by the code; a test that fails there says: "an old key changed: stops would be forgotten; add a version, never change this file".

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

- `node packages/finder/test/gate.mjs same same.node` exits 0: the vectors; every kind missing; shared domains with and without a subdomain; `co.uk`; an umlaut domain; an IP address; national numbers of the eight countries; full-width letters; an ending at both ends; a name that is only an ending; two versions at once through a made-up version 2 (`allKeysOf` takes an internal list for this; the internal function is not exported by `same.ts`, put it in `src/internal/keys.ts`)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

## Out of scope

Hashing keys (TLFG). Fuzzy names. The 200 pairs (TLFKS04b).
