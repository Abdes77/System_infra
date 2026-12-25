STATUS: DONE

# TIMPKS10 Harden: inputs that make it slow, wrong or throw; the public surface

Verify: exit 0
Verify time: 972 s

Figures before: READINGS {"KIMP2a":100,"KIMP2aHeldOut":100,"KIMP2b":{"right":78,"wrong":0,"type":83.6},"KIMP2bHeldOut":{"right":75.1,"wrong":0,"type":80.9},"KIMP2bFresh":{"right":49.2,"wrong":1.6,"type":66.6},"KIMP9":0}
Figures after: READINGS {"KIMP2a":100,"KIMP2aHeldOut":100,"KIMP2b":{"right":78,"wrong":0,"type":83.6},"KIMP2bHeldOut":{"right":75.1,"wrong":0,"type":80.9},"KIMP2bFresh":{"right":49.2,"wrong":1.6,"type":66.6},"KIMP9":0}

The fresh tables' right fields (limit 60 %) and types (limit 80 %) are under their limits since TIMPKS09E and stay reported as missed.

## Done when

- **`pnpm verify` exits 0**: run once in the background after the last change of code, tests and `docs/DECISIONS.md`; last line `exit 0`, 972 s. Only this report was written after it.
- **`edge.test.ts` at least 40, `edge.node.test.ts` the date and money ones**: the step's check commands for both exit 0. 93 tests in `edge.test.ts`, 17 in `edge.node.test.ts`. No test reads a clock.
- **`surface.test.ts` at least 2**: 3 tests pass.
- **`TZ=America/Sao_Paulo` and `TZ=Asia/Kathmandu`**: the check command (date-format, transforms, edge) exits 0 for both.
- **`pnpm exec tsx tools/kpi/intake.ts --print --gate`**: exits 0; the comparison with TIMPKS09E exits 0, the figures are the same.
- **The sections**: below.
- Also run: `node tools/verify.mjs --only typecheck`, `lint`, `check`: 0; `pnpm test packages/intake/`: 1,993 passed; the esbuild bundle for a browser: 0; the check of the fresh tables and the two limits: 0. The checks that read this report could not be run before it existed.
- That the new tests catch what was repaired: with the old `src`, a chosen group of them was run and 11 failed (100 tables, 5,000 options, the 10,001-character header, the five pairs of joined words, odd rows, shared entries, `types: null`). The memory and fingerprint cases were not rerun on the old code; the probe that found them had ended the process.

## Repaired:

1. **The process ran out of memory (high).** 500 headers of 100,000 signs `U+FDFA` (18 letters each when written out) ended node in `matchHeaders`. A header of over 10,000 characters, written out, now equals no name. Not reachable in full through a 25 MB file, but a part of it is.
2. **`tableSignature`** of the same headers would be longer than a JavaScript text can be. Names over 10,000 characters stand in it as their hash. No other signature changes.
3. **Many tables were slow (high).** The names of all types were read again for every table: 200 tables of 20 columns against 50 types of 200 fields with 5 labels took 24 s, now 2.5 s.
4. **Likeness was slow.** 500 columns against those types: `rankTypes` 2.5 s, now 0.6 s, by a cheaper first look at the letters. The answers are the same by construction (it only rules out what the old test ruled out too).
5. **Options with one label (medium).** 5,000 options of one label took 30 s in `proposePlan` (cubic), now at once.
6. **`Kontaktnummer` filled a field labelled `Kontraktsnummer`** (0.69). A word made of two dictionary words is a known word and no misspelling. The same for `Contractnumber`/`Contactnumber`, `Employernumber`/`Employeenumber`.
7. **`proposePlan` threw** for a missing row or a cell that is no text in a table `detectColumns` accepts, and for `types: null`.
8. **Two entries of a proposed choice map were one object** (`Won!` and `Won?` for one option): a caller that changed one changed both.
9. **`applyPlan` now says that a plan is read as fixed** after the first call, and what to do instead. It was said only at the private cache.

## Probed:

Times are of this machine, from scratch scripts; tests show slowness only by the default time limit.

1. **Patterns.** Every regular expression of `src` read, 19 hostile cells of 100,000 characters through `detectColumns` and every transform, and through the readers without a length check of their own. All linear: 1,000 such cells in a column at most 0.12 s, one transform at most 0.17 s. Tests `edge: a cell of …`. Named only: R4 in `detect-run.ts`, the hostile texts of `transforms-run.ts`.
2. **Size.** 500 columns of 1,000 rows: `detectColumns` 0.2 to 2.0 s (telephone numbers slowest), `matchHeaders` under 0.1 s, `rankTypes` 0.6 s, `proposePlan` 0.6 s. Headers of 100,000 characters: `rankTypes` 0.2 s, `proposePlan` with a given type and new fields 1.4 to 5 s. A plan at its limits: `planSchema` 14 ms, `planIssues` 8 ms; a plan of 100 MB is refused in 3.5 s. **Not repaired:** 200 tables of 500 unknown headers each against 50 types of 200 fields took 62 s (0.3 s a table). It grows with the number of tables only; a caller in a worker should know it.
3. **Names of the prototype.** All five as table, column, type, field, label, option value, concept and map key: right answers, `Object.prototype` unchanged (checked after all tests of the file). One oddity left: an option labelled `__proto__` gets a new option of that name, because `planSchema` drops that map key.
4. **Collisions.** `C`/`C#` as headers: neither gets the field. Signs only: nothing matches, options by the exact text. Full-width digits equal ASCII ones, Arabic ones do not; `İ` is `i`, `ß` is not `ss`. Rows short, long, missing: repair 7. `sampleRows` 0, -1, NaN, Infinity, 1.5: as 1,000. Equal table names: one object, one question. `Kontaktnummer`: repair 6. `C#` as an option: finding 3.
5. **Money.** All cases of the brief right, tests `edge: money, …`. Named only: marks against the plan, brackets, halves in `transforms-run.ts`.
6. **Dates.** All right, tests `edge: dates, …`: Sydney, Santiago, São Paulo, Lord Howe (half an hour), Kathmandu, Adelaide, St John's. Named only: Stockholm, New York, Apia, Monrovia in `transforms-run.ts`.
7. **Plans that contradict themselves.** A ring of 49 objects with one hanging on it: 49 `reference_cycle`, every source loaded once, `applyPlan` returns; a full ring of 50 in the test of the limits. Named only: `A7: a plan with …` for every code.
8. **Changed inputs.** All functions on frozen inputs, every answer spoilt and asked again: repair 8, nothing else. The caches can answer for the old plan when a plan is changed in place; a pinned test asks for that, so it is documented (repair 9), and a copy is read anew.
9. **Privacy.** `assertTable`, row issues and `open` carry no cell beyond `RowIssue.value`. The path of an option's issue does: finding 4.
10. **Wrong without a word.** Findings 1, 2, 3, 5, 6, 7, 8.
11. **Foreign tables.** Below.
12. **`types`.** Hostile names and values, a type that fits no column, two tables of one name, one type for 12 tables: right. `types: null` threw: repair 7. Named only: the `types:` tests of `propose.test.ts`.

## Foreign tables:

Open (`type_unknown`), 16, each with a test `edge: foreign table, …`: invoices (2 English, 2 Swedish), invoice lines (2, 2), stock lists (2, 2), time sheets (2, 2).

These four small ones got the type `sale`:

| table | headers | score | margin | fields given | open |
|---|---|---|---|---|---|
| payments, English | Customer, Date, Amount, Status | 0.475 | 0.225 | Amount: amount, Status: stage | Customer, Date |
| payments, Swedish | Kund, Datum, Belopp, Status | 0.475 | 0.225 | Belopp: amount, Status: stage | Kund, Datum |
| short invoices, English | Name, Customer, Date, Amount, Status | 0.58 | 0.38 | Name: name, Amount: amount, Status: stage | Customer, Date |
| short stock list, English | Name, Status, Amount | 0.967 | 0.633 | all three | **nothing** |

The last one is wrong without a word: a stock list with those three headers becomes a list of sales. No rule can tell it from one by its headers. The person sees the type before the import.

## Test findings:

The code is as the rules say in all of these. The figures of a trial change were read with the KPI command and the change was taken back. The fresh figures were seen in those trials; the proposals rest on my own tables, not on them.

1. **H7 on a named header the dictionary does not know.** Table `Organisation, Organisationsnummer, Ort` and one more column. Addresses under `Revisorns mejl`, `Auditor email`, `Accountant mail`, `Spouse email`, `Reklamation e-post` all fill the organisation's e-mail; numbers under `Emergency contact number`, `Alarmcentral`, `Hyresvärd telefon` its telephone; links under `Contract PDF`, `Photo`, `Logo`, `Invoice link`, `Ritning` its website. Nothing is in `open`. Right in the same way: `Reach`, `Dial`, `Mejladress`, `Homepage`, `Växel`. The wrong ones are the usual headers, the right ones the rare.
   **Proposal:** H7 only for a column without a header (`column_<n>`); a named one stays open. In `resolve` of `headers.ts`: `choice.ended || !isPlaceholder(column.profile.name) ? null : byKind(column)`. Trial: all tables right 76.4, type 81.9, wrong 0; held-out unchanged; fresh right 45.2, type 61.9, wrong 0. Met limits stay met, but figures fall, so `Figures lowered:` is needed. Four H7 tests change (`addresses, telephone numbers …`, `exactly one free field`, `a taken or contested field`, `nearly all values differ`).
   The milder form, only headers of one word, lowers no figure, but `Photo`, `Logo` and `Alarmcentral` stay wrong. I do not propose it.
2. **A type decided by the wording of one label.** Two types with the same two fields, one labelled `Company`, the other `Business name`, both with the concept `organisation.name`. A table `customers` with `Company, Email` scores 1 and 0.95 and becomes the first type, nothing open.
   **Proposal:** measure the margin (not the score) with key, label and concept counted alike at 0.9. The limits 0.45 and 0.05 stay. Trial: no figure changes; one test changes (`O1: a margin of exactly 0.05 is enough …`).
3. **T12, an option by its normalized form.** With the options `C` and `Java`, the values `C#` and `C++` become `C`; with `A, B, C`, the grade `A+` becomes `A`; `>10` becomes `10` and `-5` becomes `5`. Nothing is open and no row has an issue.
   **Proposal:** two forms are equal only when the signs `+ # % * < > =` in them are equal too, and a minus before a digit or at the end. `Won!` and `new_LEAD` still match. Trial: no figure changes; one case under three settings changes (`a form several options share`: `c` then finds `C`, which is right). Design 14.3 says the keys are "compared after `normalizeHeader`" and needs the added words.
4. **Privacy: the path of an option's issue holds a cell.** `planIssues` gives `objects.0.fields.5.transform.map.<value>.optionId`, and the errors of `planSchema` have the same key in `path`. The map's keys are cell values, so a log of issues holds them.
   **Proposal:** in `planIssues` the number of the entry in place of its key (`map.3.optionId`), with the three expectations in `plan.test.ts`. For `planSchema` the caller must not log `path`: another path needs a zod transform, which would keep the schema from being given to a model as JSON schema.
5. **R1 with O2: the signs of numbers come from the sample.** 5,000 whole numbers of which row 8, outside the sample, is `1.234`: the plan says `decimal: '.'` and that row becomes 1.234 instead of possibly 1234, with no issue. In the sample the same cell would leave the column open (R10).
   **Proposal:** when a number or money column has more cells than the sample, `transformFor` reads all of them under every format and leaves the column open when two formats that read the most disagree, as R10 does. Not tried.
6. **R7 and T8: two-digit years of a birthday.** `15/06/31` under `Birthday` becomes 2031-06-15; nothing is open. Years 00 to 49 are always this century.
   **Proposal:** a date pattern with `yy` stays open for a field with the concept `person.birthday`. Not tried.
7. **T4: what stands beside a telephone number is lost.** `+46 70 123 45 67 ext. 5` gives `+46701234567`; so do `070-1234567 (Anna)` and `0701234567 hem`.
   **Proposal:** `invalid_phone` when the library finds an extension. For words beside a number I propose no change: the number is right and the inbox reads it the same way.
8. **H6 the other way round.** `Kontraktsnummer` against a label `Kontaktnummer`, `Inbetalningsdatum` against `Utbetalningsdatum`, `Payer reference` against `Payee reference`, `Minimumquantity` against `Maximumquantity` still count as misspellings: `kontrakt`, `inbetalning`, `payer`, `minimum` are in no dictionary.
   **Proposal:** add headers with these words to the dictionaries, under a concept that fits (D5). No change of code.

## Deviations:

- `packages/intake/test/edge-run.ts` is a file more than "Owns" names: the date and money cases that both edge files run, as `transforms-run.ts` does it.
- `tableSignature` differs from design 14.3 for names over 10,000 characters (repair 2).
- `surface.test.ts` leaves out zod's own two globals (`__zod_globalConfig`, `__zod_globalRegistry`), which importing zod makes.
- `autobuild/state.json` was changed before this step began; I did not touch it.
- Choices no brief settles are the `TIMPKS10` lines at the end of `docs/DECISIONS.md`.

Existing code (rule 14): not searched; nothing generic was added.
UI deferred (rule 16): none.
Skipped: none
