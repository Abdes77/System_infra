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
- `d`: the registered domain of `site`, then that of the e-mail address, each once, unless it is in `sharedDomains` (free mail, mail domains of internet providers, marketplaces, social networks, site builders, link pages, maps, business directories; world-wide ones and those of the eight open countries). From the address too, because a stop is for the whole domain (TLFG): a "no" entered for `anna@firm.se` must stop `info@firm.se`.
- `e`: trimmed, lower case; a domain in its ASCII form; not an address: no key. Nothing else is folded: no dots, no `+` part.
- `p`: E.164 of `libphonenumber-js` when `isPossible()`; `00` counts as `+`; read in `country` when there is no `+`; neither: no key; an extension is dropped.
- `n`: `<postal code: capitals, letters and digits only>|<name>`; name: `foldText`, every sign that is no letter, mark or digit is a space, legal endings of **all** countries removed as whole words at the end and at the start until none is left, unless nothing would remain. The country is not in the key and does not choose the endings, so that the same business seen once with and once without a country has the same key (decided in the plan).
- Version 1's lists stand in `key-rules-1.json` alone. TLFKS05 has a list of endings of its own: that one may change, this one never.

- `src/internal/keys.ts` holds `keysV1(facts, rules)`, frozen with its first use: it calls `tldts` and `libphonenumber-js` itself and has its own copy of the folding, so that a repair in `src/internal/words.ts` or `domain.ts` moves no old key.

## What a change means

`tldts` and `libphonenumber-js` bring their own lists, so an update may change old keys, and old stops would not be found; a new version of the rules alone does not bring them back. `KeyRules.tldts` and `.phoneLib` name the exact versions a rule is bound to, and a test compares both of version 1 with the installed packages. No alias is needed today. The procedure for an update stands as a comment over `KEY_RULES`, the failing test points to it, and a DECISIONS line names the limit:

1. Keep the old library beside the new one under an alias (`"tldts-v1": "npm:tldts@7.6.10"`, the same for `libphonenumber-js`; `test/purity.test.ts` allows `-v<number>`, `tools/checks/pins.mjs` must learn to read an alias) and bind `keysV1` and its label test to it.
2. Add `keysV2` with the new library, its list and its vectors; `allKeysOf` asks both.
3. Change nothing in what `keysV1` does, in `key-rules-1.json` or `key-vectors-1.json`.

`key-vectors-1.json` holds at least 60 facts with their keys, written from the rules above and not printed by the code; a test that fails there says: "an old key changed: stops would be forgotten; add a version, never change this file".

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

- `node packages/finder/test/gate.mjs purity surface internal internal.node same same.node` exits 0: the vectors; every kind missing; shared domains with and without a subdomain; site and address on one domain, on two, on a shared one; a provider's mail domain; both version labels; `co.uk`; an umlaut domain; an IP address; national numbers of the eight countries; full-width letters; an ending at both ends; a name that is only an ending; two versions at once through a made-up version 2 (`allKeysOf` takes an internal list for this; the internal function is not exported by `same.ts`, put it in `src/internal/keys.ts`)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

## Out of scope

Hashing keys (TLFG). Fuzzy names. The 200 pairs (TLFKS04b).
