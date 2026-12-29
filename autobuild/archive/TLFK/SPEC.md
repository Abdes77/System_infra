# Spec of track TLFK: the kernel (`@erp/finder`)

Part 39 (lead finding, one order with advertising; `docs/REQUIREMENTS.md` sections 15 and 16). Read `CLAUDE.md`,
this spec and, of `docs/design/part-39.md`, only: 3 (words), 4.2, 4.3, 4.4 (Same business), 4.5, 4.7, 5, 6, 9.1, 9.3, 9.4, 9.5. Where this spec and section 9 of the design disagree,
section 9 wins. Branch `claude/final-build-tlfk`. Needs: nothing; it starts on `main`. Step ids `TLFKS01` and on.

Rules quoted from other documents, so that you need not open them:

- A step is built by one agent and reviewed by another that did not see the work. No test, check or limit is weakened.
- Per step: its own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The last step and the
  closing run the full `pnpm verify` and `pnpm test:e2e`, with the current `main` merged in.
- A step has at most about 770 lines of code and tests; a longer one is split, not cut.
- Tests use stand-ins only: no real mailbox, website, model, or account. Nobody is asked anything: take the default, write one
  line in `docs/DECISIONS.md` under "Final build, track TLFK".
- `pnpm check` refuses the words company, contact and deal in code and strings of `packages/*/src`: write `legal_person`,
  `approach`, `business`.
- Every track with a table, procedure or job adds its cases to K1, K2 and the job isolation suite (KLF11: 0 leaks) and proves them with
  `pnpm verify`. The staff permissions `advertising.read`, `.manage`, `.money` come from TADH, TADY and TADS: if one is not in `main`
  yet, add the same line with an idempotent grant. If `defineRules` of part 46 is in `main`, each new tenant procedure gets its row there.

## Where the track starts

- No package `packages/finder` exists on `main` or any branch. Shape of a package without workspace imports: `packages/ads-signals`
  (in `main`): `package.json` with `"sideEffects": false`, one entry `src/index.ts`, `test/imports.test.ts`, `test/surface.test.ts`,
  and one test body that runs in happy-dom and in node.
- `packages/tax/test/calc-generate.ts` holds `mulberry32`, the repository's seeded generator. `fast-check` 5 comes into the
  catalog with TADK (its branch); add the same line if it is not there yet.
- Shared files, one entry each: `tools/checks/layout.mjs` (`expected.packages`), `.dependency-cruiser.cjs` (`folders`, `allowed`:
  `'packages/finder': []`), `pnpm-workspace.yaml` (`tldts`), `pnpm-lock.yaml`.
- Beside it runs TLFC. Touch nothing under `packages/server`.

## Requirements

**Q39.101 The package.** `packages/finder`, pure: no Node module, no clock, no randomness, no network. Only `tldts` and
`libphonenumber-js` are imported. Every function gets the day or the salt it needs.

**Q39.102 The plan** (design 9.1). `checkFinderPlan` never throws; a plan with an `error` is never used. It checks shape, counts, lengths,
at most 64 KiB, that every country is open for a channel in use, that `offer.url` is on a domain of the tenant, that categories
are in the list it is given, and `question_personal` (words for persons, health, belief, origin, money troubles, in the languages
sv, fi, nb, fr, en). `trade_refused`: gambling, adult, weapons, tobacco, loans to consumers, as offered by the tenant.
`finderPlanHash` is over canonical JSON.

**Q39.103 Same business.** `keysOf({ site, phone, name, postalCode, country, email }, rules?)` gives every key there is, of four kinds: registered domain (`tldts`; not for
shared domains: a list of free mail, marketplaces, social networks, site builders), e-mail address, telephone in E.164, folded name with postal code. Folding: lower case, NFKC, legal
ending removed. One equal key: the same business. **Rules have a number.** `KEY_RULES` lists every version ever used; a key begins with its number; `allKeysOf` gives the keys of all versions,
and that is what stops and claims ask. A change of a list, an ending or of `tldts` is a new version; fixed test vectors per version fail when an old one changes.

**Q39.104 Legal form.** `legalFormOf({ name, country, registerForm, numbers })`. Endings per open country, matched as whole words at the end or the
start. Sweden: a number whose third digit is 2 or higher is a company number, else a personal number, which gives `sole_trader`.
The function returns no number. Nothing found: `unknown`. Contradiction: `unknown`.

**Q39.105 Address kind.** `addressKindOf(email, siteDomain)`: `general` only when the local part is on the list for general addresses (per
language, exact match) and the registered domain equals the site's. Everything else is `personal`. The list is a data file, `src/data/general-addresses.json`: the check `no-crm-code` refuses the word
"contact" in code and does not read `.json`. A test asks for `contact@`, `kontakt@`, `kontakta@`, `post@`, `info@`.

**Q39.106 The law table** (design 6.1, 6.2, 9.4). `LAW` is data: one row per country and channel, with its sources. **Its rows open are exactly those of the design**; e-mail: SE, FI, NO, FR, IE, GB
(`legal_person`), US, CA (all three forms); calls: SE, FI, NO, FR (`legal_person`). This track reads each source again and records page, section and day. It may close a row; it may not open one. **An open row whose best source is
not `official` fails the tests.** No row: closed. `ruleHash(country, channel)`: over the row and, in the country's languages, the fixed part of the letter, the stop page and (for `call`) the
text a caller reads; that is what a lawyer approves. All these texts are written here (step 13), TLFG and TLFL only show them.

**Q39.113 The hashes are pinned.** `src/data/rule-hashes.json` holds `ruleHash` of every open row. A test fails when a row or text changes and the file does not; its message says what follows: the country is closed until a lawyer has approved the new text. The change of the file gets a line in
`docs/DECISIONS.md`.

**Q39.107 The approach guard.** `mayApproach` answers in the order of design section 5 for what it can know (`said_no`, `country_unknown`,
`country_closed`, `legal_form`, `address_kind`, `no_evidence`). More than one country: every one must allow, and the duties add up.
Evidence is needed for every e-mail, at most 30 days old. Duties: always `who`, `where_found`, `stop_link`, `postal_address`; US also
`is_advertising`.

**Q39.108 The share.** `shareOf` is the table of design 4.2 with `ShareRule` as data (defaults: 4,000 and 2,000 basis points, 1,000 while only the AI says whom the tenant sells to, 200 places, 40 approaches). The
percentage is of `monthBudgetMinor` (budget in force × paid days ÷ days of the month). There is no rule that gives the whole budget; only staff can set that. Not running, or no ready channel: 0, before everything else, also before a share set by staff. `measuredBp`, when there is one, stands in place of the 4,000 and
2,000. Rounded down. Capacity and `too_small` are applied last.

**Q39.109 The money model** (design 4.3). `shareStep(state, event)` with events `paid`, `plan`, `want`, `grant`, `hold`, `charge`, `release`, `lose`, `book`, `close`, `stop`, `funds_fell`,
`budget_fell`, `ceiling_fell`, `month_turned`. `grant` sets the largest amount that keeps the two bounds of design 4.3 (whole amounts, not additions): granting twice in a row changes nothing. Invariants after each event: `0 ≤ booked ≤ charged`; `charged + reserved ≤ granted`; a refused event changes nothing; a paid month never has less kept
open than its share. `guardView(states, months, paidDays, isOn)` = `claimed` (the highest over all given months; a month without a row counts with the newest `wanted`, a closed one with 0) and `open` (a month whose money is not there: only what is held or charged and not booked; when lead finding is off: only what is held
or charged and not booked). This model is what TLFM's database code is compared with.

**Q39.110 Score and order.** `scoreOf` as design 9.3; `orderOf(planId, key)` is a stable hash for equal scores (FNV-1a over UTF-8, 53 bits).

**Q39.111 Days and mailbox.** `mailboxAllowance(sendingDays)`: days on which letters really left; 5 for 0 to 4, plus 5 for each five more, at most 30. `brakeOf({ letters, returned, stopped })`: from 100
letters, 8 of the last 100 returned or 10 of the last 200 stopped; before that, 3 of the first 40 returned. `answerMeans(text, language)`: `stop`, `refusal` or `other`, by lists in five languages over the new text of an answer, without the quoted lines wherever they stand (`newTextOf(message)`: quoted lines, the line that introduces them, forwarded blocks); longest
match, whole words, 100 examples each. `sendAt(country, longitude, after, seed)`:
Monday to Friday, 08:00 to 17:00 there, 3 to 12 minutes after the one before; zones per country, for US and CA by longitude; a short list
of public holidays per country and year, for three years.

**Q39.112 Letters.** `checkLetter` and `finishLetter` (design 9.5). At most 120 words; subject 3 to 60 characters, no `Re:` or `Fwd:`, not all
capitals; every number, price or claim word (first, best, guaranteed and the like, per language) needs a fact id that holds it; at most
one link, on the tenant's domain; no greeting with a person's name; no urgency phrases. `finishLetter` writes the fixed part from
catalog texts in sv, fi, nb, fr, en. A duty without its text throws: a letter without it cannot be made.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KLF1, model half | 0 of 100,000 histories break an invariant | `node tools/kpi/finder-money.mjs --only model` |
| KLF2, pure half | 0 of 100,000 generated cases allowed against a second, independently written table in the test | `pnpm test packages/finder` |
| Same input, same output, in node and happy-dom | 100 % | `pnpm test packages/finder` |

Seeds are fixed and printed; a failing case is kept by name; readings go to `docs/KPI_LOG.md`.

## What changes for people using the app

Nothing. Nobody imports the package yet.

## Frozen clauses changed

None.

## Out of scope

Any database, job, AI call, procedure. The list of categories itself (TLFC gives it). Opening further countries.

## Decisions taken by default

1. No fuzzy names: a doubtful match would need a person. Two entries of one business with nothing in common can both be approached;
   the 14 days and one stop per key limit the harm.
2. Named work addresses are closed everywhere, also where the law would allow them (Ireland, United Kingdom, France, United States).
3. The languages are those of the open countries. French for Canada's Quebec comes with `fr`.

## Screens for later

None.

## Step outline

"Sonnet medium" for a step that follows this spec inside one package with its tests named; "Opus high" across packages, on the
database, on concurrency, or after one failure. Reviews: Opus high. Fable: S09 once, because it limits money (COORDINATION section 13, point 2).

| Step | Title | Kind | Produces, and what proves it | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFKS01 | Package, types, the lists of shared files | build | package with surface and import tests | Sonnet medium | Opus high | Q39.101 |
| TLFKS02 | Expected cases of the guard and the money, by hand, before the code | test | `test/law.cases.ts` (at least 120), `test/money.cases.ts` (at least 60; among them received 1,000, advertising needs 500, wanted 400, granted 300: 400 on the first day and on every day after) | Opus high | Opus high | Q39.106, Q39.107, Q39.109 |
| TLFKS03 | Plan and its check | build | `src/plan.ts`; a case per problem code | Sonnet medium | Opus high | Q39.102 |
| TLFKS04 | Same business | build | `src/same.ts`; 200 pairs | Opus high | Opus high | Q39.103 |
| TLFKS05 | Legal form and address kind | build | `src/form.ts`, `src/address.ts`; lists per country and language | Opus high | Opus high | Q39.104, Q39.105 |
| TLFKS06 | The sources of the law read again; the table | design | `src/law.ts`; a page and a day for each row; report of what differs from the design | Opus high | Opus high | Q39.106 |
| TLFKS07 | The approach guard | build | `src/guard.ts` against S02, which it may not edit | Opus high | Opus high | Q39.107 |
| TLFKS08 | The share | build | `src/share.ts`; every line of the table, both edges | Sonnet medium | Opus high | Q39.108 |
| TLFKS09 | The money model | build | `src/money.ts` against S02; property tests | Opus high | **Fable high** | Q39.109 |
| TLFKS10 | Score and order | build | `src/score.ts` | Sonnet medium | Opus high | Q39.110 |
| TLFKS11 | Days, hours, mailbox | build | `src/days.ts`; daylight saving, holidays, longitudes | Sonnet medium | Opus high | Q39.111 |
| TLFKS12 | Letter checker | build | `src/letter.ts`; 150 good and bad letters in five languages | Opus high | Opus high | Q39.112 |
| TLFKS13 | Fixed part of the letter, stop page, caller's text; the hash | build | `src/fixed.ts`, catalog texts; each duty in each language; one changed letter changes the hash, and the pinned file fails | Sonnet medium | Opus high | Q39.106, Q39.112, Q39.113 |
| TLFKS14 | Measures and acceptance | accept | KLF1 and KLF2 halves; `docs/ARCHITECTURE.md`; full verify | Opus high | Opus high | all |
