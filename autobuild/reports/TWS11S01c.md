STATUS: BLOCKED

The plan's check for this step contradicts its brief. The check (`! grep -rnE "stdnum" packages/*/src packages/*/test …`, as the coordinator quoted it) allows the word `stdnum` nowhere in the test folders, while Outcome 1 of the brief asks that "`stdnum` becomes a case that the import rule refuses". That case is the test "refuses stdnum" in `packages/knowledge/test/imports.test.ts` (lines 147 to 149) and has to name the package, so the check fails on work that follows the brief. The word was not renamed, split or hidden to pass it, and no code was changed in attempt 2. The check has to be corrected in the plan; every "Done when" item of the brief itself held in attempt 1. The rest of this report is that of attempt 1; its commands were not run again.

# TWS11S01c: `jsvat` in place of `stdnum`, and the check of personal numbers

## Built
- The swap in the files of the brief: catalog `jsvat: 2.5.4`, `allowedMajor` `jsvat: '2'`, `catalog:`, `ALLOWED_PACKAGES`, no subpath. `imports.test.ts` now refuses `stdnum`, `stdnum/se`, `stdnum/gb`, `jsvat/` and `jsvat/lib/es6`.
- `packages/knowledge/src/profile/personal-number.ts`: `personalNumber` and `personalVatNumber`.
- `docs/DECISIONS.md`: one line after the one of TWS11S01a, which stays.

## Done when
- `pnpm test packages/knowledge`: `Test Files 9 passed (9)`, `Tests 206 passed (206)`. `pnpm test packages/knowledge/test/profile`: `Tests 115 passed (115)`, all for the two functions. They cover right and wrong check digits, impossible dates, coordination and D numbers, legal entities of the four countries, each country of `personalVatNumber`, and 200,000 digits. The numbers come from generators in the test. The VAT numbers are also proven right with `jsvat`, which shows that its import works.
- `node tools/verify.mjs --only typecheck`: `verify: ok in 168.3 s`; `--only lint`: `verify: ok in 16.1 s`; `--only check`: `verify: ok in 212.1 s`. After the full typecheck only a comment and a default serial in the new test file changed; `pnpm typecheck` of `packages/knowledge` was run again after that (exit 0), as were lint, check and the tests.
- `pnpm install --frozen-lockfile --offline`: exit 0. `git diff pnpm-lock.yaml` (12 added, 11 removed) holds only the entries of `stdnum` and `jsvat`; no other version changes.

## For the orchestrator and the reviewer
- **`jsvat` 2.5.4 is deprecated on npm**: "Package is unmaintained. It may still work, but no updates or security fixes are planned." The lock file carries that line. Rule 14 asks for a maintained package; the brief names this one and version, so it was used, and the DECISIONS line says so. It has no dependencies and makes no network calls. npm also has `jsvat-next` 3.0.4 (MIT, not marked deprecated, registry entry last changed November 2024); I did not examine it. Nothing under `src` imports `jsvat` yet, so changing is cheapest before TWS11S01.
- **Portugal and Ireland**: the brief says that the other countries cannot be told apart by form. From my own knowledge, not checked at a source: a Portuguese number that starts with 1, 2 or 3 is a natural person's, and since 2013 a second letter `A` marks an Irish individual. Both answer `false` as the brief asks, and the header names them. Adding them would be one more alternative in the pattern each.
- Norway gives numbers with another check digit rule from 2032 (Skatteetaten); the header says that they are not known here yet.

## Reused
- `jsvat` in the test. Nothing was copied, so there is no `THIRD_PARTY.md` row. No package search for the personal numbers: the brief asks for own code from the authorities' rules.
- The sources of `stdnum` and python-stdnum were not opened. One web search listed links to python-stdnum files; none was followed.
- Sources: cpr.dk (numbers without check digit since 2007) was read. For Sweden (day + 60) and Norway (D number, the weights, 2032) only search summaries of Skatteverket, Skatteetaten and a University of Oslo note were seen. dvv.fi answered 403: the century signs come from an OECD sheet in a search summary, the Finnish check character from my own knowledge. The rules for Spain, Czechia, Bulgaria and Latvia are the brief's and agree with the forms in `jsvat`. The header names where the authorities publish each rule; those publications were not all read here.

## Deviations
- Sweden: the day is checked by the brief's ranges only, so 31 February passes. Twelve digits must start with 18, 19 or 20.
- Denmark and Norway: 29 February passes for a two-digit year 00, also where the serial means 1900. Finland uses the full year.

## Skipped
- None. The full `pnpm verify` is not run here (TWS11-common: TWS11S04z runs it).
