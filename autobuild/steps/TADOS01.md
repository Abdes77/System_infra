Mark: **after TADM (with it TADS and TADH)**.

# TADOS01 · Check what was merged


## Outcome

Every name of another track that TADO uses is known as it stands in `main`, so that the later briefs can be corrected before anybody
builds against a guess.

## Read

- `autobuild/SPEC.md` lines 48 to 150 ("Where the track starts") and its last part from "Asked of other tracks" on; Q41.1905 to
  Q41.1907, Q41.1910, Q41.1913, Q41.1920 to Q41.1924, Q41.1930, Q41.1945 with `req`
- all briefs `autobuild/steps/TADOS*.md` that are marked "after", and `TADO-contract.md`
- merged code: `packages/db/migrations/{platform,tenant}/41*.sql`, `packages/server/src/advertising/**` (the names in question, not
  all of it), `packages/server-admin/src/{advertising,procedures/advertising}/**`,
  `packages/api-contract-admin/src/{roles,contract}.ts`, `tools/ads/platform-switch.mjs`, `package.json`

## Owns

- `docs/DECISIONS.md`: new lines at its end
- your report

## Do not change

- Any code. The briefs: you may not edit them; you list the corrections and the session makes them.

## Interfaces and what is settled

- A throwaway script in `.tmp/` looks for each name of the table "What must be in main" in the migrated database's catalog and in
  the code, and prints what is missing or differs. Delete it afterwards.
- **Checked one by one, each with file and line:** columns of the tables of TADH, TADS and TADM named in the spec; the list of alarm
  codes and whether `scope_lost` and the platform `all` are in it; `adsReport`, `fundsPort`, `startFundsPort`, `look?` in
  `BudgetSharePort`, `startBudgetShare`; `platformSwitch` with its arguments, answer and refusal codes, and its test's path;
  `stopIn` and its condition for "may be active"; `moveChange` and `TRANSITIONS`; `dueLimit` 1,000 of the watch schedule; the order
  in which `ads_due_tenants` hands out; `updated_at` on every write to `ads_platforms`, in `ads_breaker_open` too; no reads before
  the pauses are out; a repeated stop that wakes again; one reading of structure when the pauses are out and every 60 minutes; that
  a claim's `platform_api` calls commit on their own.
- Whether TADY, TADP, TADA, TADI, TADV, TADC, TADX, TLFM, TSI1, TSI3 and the wires of TADG and TADB are in `main`, and since when.
- `git log --oneline --all --since='14 days ago' -- <file>` for each file of the spec's table "Existing files it edits": who else
  works there now.

## Done when

- `docs/DECISIONS.md` ends with the lines "TADO: names that differ from the spec" (or that none does)
- the report has `Missing:` (for the chain session), `Optional tracks:` (track, in `main` or not), `Shared files:`, and the section
  `Plan changes needed:` with, per brief, the exact text to replace and its replacement, or "none"
- `node autobuild/steps/tado-checks.mjs needs tadh tads tadm` and `node tools/verify.mjs --only check` exit 0. No full `pnpm verify`
  in this step: no code changes

## Out of scope

- Writing a replacement for something that is missing.
