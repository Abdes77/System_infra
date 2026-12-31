# TLFKS06 · The sources of the law read again; the law table

## Outcome

`LAW` says per country and channel what is open, on sources somebody really read. A row that no official page carries is closed. This is reading, not legal advice; a lawyer approves each country before the first letter.

## Read

- docs/design/part-39.md sections 6.1, 6.2, 6.4, 9.4 (the rows; the design gives no web addresses, find them); autobuild/SPEC.md Q39.106
- packages/finder/src/types.ts (`LawRow`, `LawSource`, `LawTable`)

## Owns

- packages/finder/src/law.ts, src/data/law.json, test/law-run.ts, test/law.test.ts, test/law.node.test.ts; docs/HUMAN_TODO.md (one item, below)

## How to read

Read with `curl -sL -m 60` into `.tmp/tlfk/`, then grep; WebFetch and WebSearch answer through a model: use them to find a page, not as the reading. Tried on 23 December 2026 and answered: legislation.gov.uk (PECR regulation 22), riksdagen.se (marknadsföringslag 2008:486), lovdata.no (lov 2009-01-09-2), finlex.fi (917/2014), tietosuoja.fi, kkv.fi, forbrukertilsynet.no, cnil.fr, irishstatutebook.ie (S.I. 336/2011), ecfr.gov (16 CFR 316), govinfo.gov (15 U.S.C. 7704), ised-isde.canada.ca. Refused (403): ftc.gov, crtc.gc.ca, laws-lois.justice.gc.ca, ico.org.uk, legifrance.gouv.fr, dataprotection.ie, konsumentverket.se. Do not work around a refusal; take another official page. Official pages may be read: the line "Network" in autobuild/RULES.md ("no other host") is out of date.

- `official`: the law's text or the authority's own guidance on the state's site, opened by you, in which the sentence that carries the row stands. `copy`: another site, or an unofficial copy. `search`: only seen in a result.
- **A page that cannot be reached is not a source.** The design's own reading does not count again. For each of the 12 open rows at least one `official` source with page, section and the day you read it; none found: `open: false`, the row says so, and the report names what was tried. Never write a reading that did not happen.
- **The table may close a row and never open one**, also when a page seems to allow more. The same for forms: `sole_trader` and `unknown` only for e-mail to US and CA.
- What differs from the design (a duty, a condition, a newer text) goes to the report under `Differs from the design:` with page and sentence, and as a DECISIONS line when it closes a row.

## Interfaces

- `src/data/law.json`: the rows; in JSON because titles of laws hold words that the check refuses in code. Rows: the 12 open ones of design 6 (e-mail SE FI NO FR IE GB US CA; calls SE FI NO FR), and closed ones for what the design names as closed (e-mail BE NL DK DE AT ES IT PL; calls US GB IE DE AT PL CA), with a source where you have one, else none. Any other country has no row, and that means closed.
- `duties` per row: `who`, `postal_address`, `where_found`, `stop_link`; for US also `is_advertising`.
- `law.ts`: `LAW: LawTable` (checked against the type when it is loaded, in code, so that a wrong JSON throws at import); `lawRowOf(country: string, channel: FinderChannel, law?: LawTable): LawRow | null`: when several rows match, a closed one is returned (tested); `openCountries(channels: readonly FinderChannel[], law?: LawTable): string[]`: open for at least one of them, sorted, each once.

## docs/HUMAN_TODO.md

Item 39-1 (a lawyer's approval) is not there yet. Add a section `## Lead finding (part 39)` with **39-1** in the words of design section 14, the ten questions of 6.4 by reference, and the list of rows with their sources' file. Nothing else.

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

- `node packages/finder/test/gate.mjs purity surface internal internal.node law law.node` exits 0: no row twice; every open row is among the 12 of the design, with no other form; every open row has an `official` source with an https page, a section and a real day; every duty set complete; and the rule itself bites on a made-up table (an open row with `copy` only fails)
- the report lists for each of the 12 rows: page, section, day, the sentence in the original language, and `kept` or `closed`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

## Out of scope

The guard (TLFKS07). Texts and hashes (TLFKS13). Opening a country.
