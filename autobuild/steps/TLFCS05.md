# TLFCS05 · Migration 3900: which catalogue is in use

## Outcome

One database row names the release in use; changing it swaps the catalogue in one moment, and two people or programs doing it at once
cannot leave two or none. The app can read which one, and nothing else.

## Read

- docs/HOWTO.md "Add a migration", "How to add a definer function"; packages/db/migrations/platform/0060_design_settings.sql (the pattern), 1400_money_fx_rates.sql (public data)
- packages/db/src/contract.ts around `fx_rates_on` and `design_default`; packages/db/src/platform-api.ts, the same; packages/db/src/schema/platform.ts `designSettings`
- packages/db/test/platform/fx-rates.test.ts lines 285 to 365 (how grants, owner and shadowing are tested), packages/db/test/client-role.extras.json (its last lines)
- packages/server/test/isolation-inputs/platform-api.ts, entry `design_default`; packages/server/test/isolation/client-functions.test.ts lines 128 to 170 and 1070 to 1105; docs/THREAT_MODEL.md rows `CF-8`

## Contract

`packages/db/migrations/platform/3900_finder_catalogues.sql`. Design section 8: `platform.finder_catalogues`, key `(release)`, "`source text`, `state text` (`importing`, `ready`, `active`,
`old`), `places bigint`, `countries jsonb`, `measured jsonb`, `imported_at`, `activated_at`; one `active`"; plus `created_at`, `updated_at` and one column more, `cleaned_at timestamptz` (the files are gone; without it a release without files
could be made active again; one line in docs/DECISIONS.md). `release` is checked against `^20[0-9]{2}-[0-9]{2}-[0-9]{2}[.][0-9]{1,3}$`, `source` is `overture`, `countries` and `measured` are
objects, default `{}`. A partial unique index allows one `active`.

Functions in `platform_api`, `security definer`, `set search_path = pg_catalog, platform, pg_temp`, types qualified, arguments `p_<name>`; each writer first takes
`lock table platform.finder_catalogues in share row exclusive mode`:

| Function | Answer | May run it |
| --- | --- | --- |
| `finder_catalogue_active()` | the active release or null | `erp_client`, `erp_admin` |
| `finder_catalogue_put(p_release, p_source, p_state, p_places, p_countries, p_measured)` | the stored state | `erp_admin` |
| `finder_catalogue_activate(p_release, p_expected)` | the release that was active, or null | `erp_admin` |
| `finder_catalogue_clean(p_release)` | boolean | `erp_admin` |

- `put`: `p_state` is `importing` or `ready`. New release: only `importing`. `importing` and `ready` may go to `importing` (a new run) and from `importing` to `ready` (`imported_at` set);
  `ready` again with the same values changes nothing. `active`, and `old` whose files are still there: `CATALOGUE_LOCKED`. `old` with `cleaned_at`: may be imported anew (`cleaned_at` null). Anything malformed: `INVALID_CATALOGUE`.
- `activate`: `p_expected` is the release the caller believes active (null: none); if another one is, `CATALOGUE_CHANGED`. `p_release` must be `ready`, or `old` without `cleaned_at`, else `CATALOGUE_NOT_READY`; unknown:
  `CATALOGUE_NOT_FOUND`. The active one becomes `old`, then `p_release` `active` with `activated_at` now. `p_release` null switches to none (the undo of a first activation). Already active and expected: nothing changes.
- `clean`: marks `cleaned_at` and answers true only for an `old` release that is not the `old` one with the newest `activated_at` (that is the way back), or for one marked before; otherwise false.
- The migrator owns and may run all (the import connects as migrator, like tools/fx/load.ts). The table: nothing for `public` and `erp_client`; `erp_admin` only `select`. **The client role gets `active` alone**: SQL run by the client app must not be able to swap
  every tenant's catalogue.

Then: Drizzle description in `schema/platform.ts`; members in `contract.ts` and wrappers in `platform-api.ts` with the four signatures (codes as `PlatformApiError`); `"EXECUTE on platform_api.finder_catalogue_active"` in `client-role.extras.json`; `finder_catalogue_active: { args: [] }` in the
isolation inputs; `at('CF-8')` with its comment and a line in the CF-8 case of `client-functions.test.ts`; a row `CF-8 (TLFCS05)` in docs/THREAT_MODEL.md. No `RESTORE_OUTSIDE` entry: the table names no tenant. No job, so no job isolation case.

## Owns

- packages/db/migrations/platform/3900_finder_catalogues.sql, packages/db/test/platform/finder-catalogues.test.ts
- packages/db/test/finder-catalogue.ts: `holdFinderCatalogue()` for tests of any package: takes an advisory lock on a connection of its own, saves the two tables' rows, gives `release()`, which puts them back
- Added lines only: packages/db/src/{contract,platform-api}.ts, packages/db/src/schema/platform.ts, packages/db/test/client-role.extras.json, packages/server/test/isolation-inputs/platform-api.ts, packages/server/test/isolation/client-functions.test.ts, docs/THREAT_MODEL.md

## Rules of this track

- What wins: design section 9 (quoted here), then `autobuild/SPEC.md`, then this brief. If the code differs from what this
  brief says about it, do the closest correct thing and write it under `Deviations:`.
- Tests use stand-ins only. Never run: the import against a real bucket or a hosted database, a hosted migration, a call to
  Norway's register. Such a command goes to docs/HUMAN_TODO.md. No key is printed or committed.
- `pnpm check` refuses the words company, companies, contact and deal in code and strings of `packages/*/src` (JSON files
  are not read): write `business`, `legal_person`, `approach`.
- The database `erp_test` is shared by every test file. A test that leaves a row in `platform.finder_catalogues` or
  `platform.finder_changes` holds the lock of `packages/db/test/finder-catalogue.ts` (made in TLFCS05) while it runs, or
  works in a transaction that is rolled back.
- Decisions: lines `- <step id>: ...` at the end of docs/DECISIONS.md under the heading `## Final build, track TLFC` (add the
  heading at the end of the file if it is missing). No other line of that file changes.
- No screen, no browser test, no new package beyond what this brief names, no limit raised, no test loosened. Use code of
  the repository before writing your own (builder rules 14 and 15); the report says what was reused.

## Interfaces

- TLFCS06 uses `activate`; TLFCS08 `platformApi().finder_catalogue_active()`; TLFCS11 `put` and `clean`; `holdFinderCatalogue` TLFCS06, 11, 13, 15.

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then
`pnpm db:migrate --target test && pnpm test packages/db packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-role.test.ts`, `pnpm check:migrations`,
`pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing
edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS05 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS05.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS05.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- every allowed and refused change of state above has a case, with its code
- 20 activations of two releases at once, each expecting the same one, leave exactly one `active`; one wins, the others answer `CATALOGUE_CHANGED`
- as `erp_client`: `active` answers, the other three and the table are refused (42501); as `erp_admin`: insert, update, delete on the table are refused
- owner, `search_path`, executors and shadowing by a temporary table are tested as for `fx_rates`; `pnpm test packages/db/test/security` passes
- the isolation inputs and the surface list name the function, and the three isolation files pass
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. Look for an order of calls that ends with two active releases, with none that nobody asked for, or with an active one whose files are gone; for a right the client role should not have; for a statement that is not additive.
If you changed a file, run the step's tests, the three `--only` phases and one full `pnpm verify` again.

## Out of scope

- Who may switch, reasons and undo (TLFCS06), procedures (TLFCS13), files.
