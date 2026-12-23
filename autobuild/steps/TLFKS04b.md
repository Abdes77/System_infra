# TLFKS04b · Same business: 200 pairs written from the spec

## Outcome

200 pairs of entries say, by hand and from the rules, whether two entries are the same business, and `keysOf` agrees.

## Read

- autobuild/SPEC.md Q39.103; docs/design/part-39.md section 4.4, "Same business"; autobuild/steps/TLFKS04a.md, "Interfaces" (the rules). Write the pairs before you open packages/finder/src/same.ts.
- packages/finder/src/types.ts (`BusinessFacts`)

## Owns

- packages/finder/test/same-pairs.jsonl, test/same-pairs-run.ts, test/same-pairs.test.ts, test/same-pairs.node.test.ts; repairs in packages/finder/src/same.ts, src/internal/keys.ts and src/data/key-rules-1.json when a pair proves a fault (version 1 is not in use yet, so it may still be repaired; bring test/key-vectors-1.json in line by hand and say so)

## Interfaces

- A pair: `[name, facts A, facts B, same: true | false, by: 'd' | 'e' | 'p' | 'n' | null]`, only the members that are not null. One JSON value per line, read with `node:fs` from `import.meta.dirname` (`new URL` fails in happy-dom): biome does not format `.jsonl`, but would break a long pair of a `.json` over many lines. Same = at least one equal key; `by` = the first kind that is equal.
- 200 pairs: at least 90 not the same, at least 15 for each of the eight countries SE FI NO FR IE GB US CA. Among them: two shops on one marketplace; two pages on one social network; the same number written nationally and internationally; a branch with another telephone and the same domain; the same name in two towns; the same name with and without its ending, with the ending in front; the same name and postal code without a country; `info@` at one free-mail host; two addresses on one provider's mail domain; `anna@` and `info@` of one firm without a site (the same); the site of one entry on the domain of the other's address (the same); a subdomain; `http`, `www`, a path; two names that differ by one letter (not the same: no fuzzy names); a postal code with and without a space.

All names, numbers and domains are made up: invented names with real suffixes (`.se`, `.co.uk`), and telephone numbers from the ranges kept for fiction where a country has them. Only the shared domains are real.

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

- `node packages/finder/test/gate.mjs purity surface internal internal.node same-pairs same-pairs.node same same.node` exits 0: all pairs, both ways round, and with `allKeysOf`; the counts above are tested
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

## Out of scope

New rules. A pair that shows a limit of the rules (two entries of one business with nothing in common) is a pair with `false`, not a reason to add a rule.
