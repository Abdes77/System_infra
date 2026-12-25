# TLFKS02a · Expected cases of the approach guard, and a second table

## Outcome

What the guard must answer is written down by hand before it exists: named cases, and a second, independently written table that answers the same question another way. TLFKS07 must satisfy both and may edit neither.

## Read

- docs/design/part-39.md sections 5, 6.1, 6.2, 9.4; autobuild/SPEC.md Q39.106, Q39.107
- packages/finder/src/types.ts (`ApproachCase`, `ApproachNo`, `Duty`, `LawTable`), test/random.ts, src/internal/dates.ts

## Owns

- packages/finder/test/law.cases.ts, test/law.reference.ts, test/law-cases.test.ts

## Interfaces

- `law.cases.ts`: `CASES_LAW: LawTable`, the open rows exactly as in design 6 (e-mail SE FI NO FR IE GB: `legal_person`; US CA: all three forms; calls SE FI NO FR: `legal_person`), some closed rows (DE e-mail, US and GB calls), made-up `official` sources. The cases use this table, never `LAW`, because TLFKS06 may close a row. `LAW_CASES: { name: string; case: ApproachCase; expect: { ok: true; duties: Duty[] } | { ok: false; because: ApproachNo } }[]`, at least 120, unique names, compact (a base case and what differs).
- `law.reference.ts`: `referenceAnswer(c: ApproachCase): …` the same answer type, from a table of its own (country codes per channel and form in a plain object, not derived from `CASES_LAW` and importing nothing from `src` but types); `generateApproachCases(seed: number, count: number): ApproachCase[]` with `mulberry32`, in which at least a fifth is allowed and every refusal of the list below occurs.

## The rule (decided in the plan where the design leaves it open)

Order, first no wins: `siteSaysNo` → `said_no`; no country → `country_unknown`; any country without an open row for the channel, or unknown to the table → `country_closed`; the form not in the row of **every** country → `legal_form`; e-mail: `address` null, not `general`, or not `domainIsSite` → `address_kind`; e-mail: evidence null, a blank address, a day that is not real, after `today`, or more than 30 days before it → `no_evidence`. For `call`, address and evidence are not asked. Codes are exact capitals: `se` is unknown to the table, so closed. Duties, always in the order `who`, `postal_address`, `where_found`, `stop_link`, `is_advertising`: the first four for every approach, calls too (the caller's text fulfils them), the fifth when any of the countries is US. Each duty once.

Traps, each with a case: exactly 30 and 31 days; seen tomorrow; 2026-02-30; a leap day; a turn of the year; the same country twice; SE with US (`sole_trader` refused by SE, `legal_person` allowed with five duties); US with DE; US with an unknown form; a call to US, GB, IE, CA; a call without address and evidence; a general address on another domain; two noes at once for every neighbouring pair of the order; `siteSaysNo` with no country at all; the present law row closed (`open: false`) with forms listed.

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

- `node packages/finder/test/gate.mjs purity surface internal internal.node law-cases` exits 0: at least 120 cases, unique names, every refusal of the rule and every open row of both channels occurs, `referenceAnswer` agrees with each case, and 100,000 generated cases (seed fixed and printed) hold the shares named above
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

## Out of scope

`src/guard.ts` and `src/law.ts`. The refusals only the database knows (`not_approved`, `switched_off`, `stopped`, `dead`, `known`, `known_old`, `recent`).
