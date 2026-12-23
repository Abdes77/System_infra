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
could be made active again; settled, docs/DECISIONS.md). `release` is checked against `^20[0-9]{2}-[0-9]{2}-[0-9]{2}[.][0-9]{1,3}$`, `source` is `overture`, `countries` and `measured` are
objects, default `{}`. A partial unique index allows one `active`.

Functions in `platform_api`, `security definer`, `set search_path = pg_catalog, platform, pg_temp`, types qualified, arguments `p_<name>`; each writer first takes
`lock table platform.finder_catalogues in share row exclusive mode`:

| Function | Answer | May run it |
| --- | --- | --- |
| `finder_catalogue_active()` | the active release or null | `erp_client`, `erp_admin` |
| `finder_catalogue_put(p_release, p_source, p_state, p_places, p_countries, p_measured)` | the stored state | the owner only |
| `finder_catalogue_activate(p_release, p_expected)` | the release that was active, or null | `erp_admin` |
| `finder_catalogue_clean(p_release)` | boolean | the owner only |

- `put`: `p_state` is `importing` or `ready`. New release: only `importing`. `importing` and `ready` may go to `importing` (a new run) and from `importing` to `ready` (`imported_at` set);
  `ready` again with the same values changes nothing. `active`, and `old` whose files are still there: `CATALOGUE_LOCKED`. Any row with `cleaned_at`: may go to `importing` anew (`cleaned_at` null) and to nothing else. `importing` with new `countries` stores them (the import notes each finished country). Anything malformed: `INVALID_CATALOGUE`.
- `activate`: `p_expected` is the release the caller believes active (null: none); if another one is, `CATALOGUE_CHANGED`. `p_release` must be `ready` or `old`, and without `cleaned_at`, else `CATALOGUE_NOT_READY`; unknown:
  `CATALOGUE_NOT_FOUND`. The active one becomes `old`, then `p_release` `active` with `activated_at` now. `p_release` null switches to none (the undo of a first activation). Already active and expected: nothing changes.
- `clean`: marks `cleaned_at` and answers true for an `old` release that is not the `old` one with the newest `activated_at` (that is the way back); for a `ready` or `importing` release older than the active one (by day, then by the number after
  the dot; skipped and abandoned releases would keep their files for ever); and for one marked before. Never for the active one; otherwise false.
- "The owner only": `put` and `clean` are called by the import alone, which connects as migrator, like tools/fx/load.ts. `docs/contracts/tenancy.md` 1.7 (frozen) gives `erp_admin` `EXECUTE` on every `platform_api` function, so the right stays and the two functions
  refuse inside: `if not pg_catalog.pg_has_role(session_user, current_user, 'member') then raise exception 'NOT_ALLOWED'` (in a definer function `current_user` is the owner). The table: nothing for `public` and `erp_client`; `erp_admin` only `select`. **The client role gets `active` alone**: SQL run by the client app must not be able to swap
  every tenant's catalogue.

Then: Drizzle description in `schema/platform.ts`; **only `finder_catalogue_active`** as member in `contract.ts` and wrapper in `platform-api.ts` (the writers have their own connections and need none); `"EXECUTE on platform_api.finder_catalogue_active"` in `client-role.extras.json`; `finder_catalogue_active: { args: [] }` in the
isolation inputs; `at('CF-8')` with its comment and a line in the CF-8 case of `client-functions.test.ts`; a row `CF-8 (TLFCS05)` in docs/THREAT_MODEL.md. No `RESTORE_OUTSIDE` entry: the table names no tenant. No job, so no job isolation case.

## Owns

- packages/db/migrations/platform/3900_finder_catalogues.sql, packages/db/test/platform/finder-catalogues.test.ts
- packages/db/test/finder-catalogue.ts: `holdFinderCatalogue()` for tests of any package: takes an advisory lock on a connection of its own, saves the rows of `finder_catalogues`, gives `release()`, which puts them back as the migrator. Held for one case, at most 1 second (said in its comment).
  TLFCS06 adds the second table
- Added lines only: packages/db/src/{contract,platform-api}.ts, packages/db/src/schema/platform.ts, packages/db/test/client-role.extras.json, packages/server/test/isolation-inputs/platform-api.ts, packages/server/test/isolation/client-functions.test.ts, docs/THREAT_MODEL.md

## Rules of this track

- What wins: design section 9 (quoted here), then `autobuild/SPEC.md`, then this brief. If the code differs from what this
  brief says about it, do the closest correct thing and write it under `Deviations:`.
- Tests use stand-ins only. Never run: the import against a real bucket or a hosted database, a hosted migration, a call to
  Norway's register. Such a command goes to docs/HUMAN_TODO.md. No key is printed or committed.
- `pnpm check` refuses the words company, companies, contact and deal in code and strings of `packages/*/src` (JSON files
  are not read): write `business`, `legal_person`, `approach`.
- The database `erp_test` is shared by every test file. A test that commits a row in `platform.finder_catalogues` or
  `platform.finder_changes` there holds the lock of `packages/db/test/finder-catalogue.ts` (made in TLFCS05) for that one case,
  at most 1 second; better is a transaction that is rolled back. Tests of the import use a database of their own.
- Test limits are vitest's own: 5 s a case, 10 s a hook. Everything runs two to three times slower in a full verify, so plan for
  at most 2 s; only the creation of a database may set its hook's timeout (180 s, as `tools/perf/test/resplit.test.ts` does).
- Decisions: lines `- <step id>: ...` at the end of the section `## Final build, track TLFC` of docs/DECISIONS.md. The section is
  there and holds what was settled while planning: read it, do not repeat it. No other line of that file changes.
- No screen, no browser test, no new package beyond what this brief names, no limit raised, no test loosened. Use code of
  the repository before writing your own (builder rules 14 and 15); the report says what was reused.

## Interfaces

- TLFCS06 uses `activate`; TLFCS08 `platformApi().finder_catalogue_active()`; TLFCS12 `put`; TLFCS13 `clean`; `holdFinderCatalogue` TLFCS06, TLFCS08, TLFCS15.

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
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- every allowed and refused change of state above has a case, with its code
- 20 activations of two releases at once, each expecting the same one, leave exactly one `active`; one wins, the others answer `CATALOGUE_CHANGED`
- as `erp_client`: `active` answers, the other three and the table are refused (42501); as `erp_admin`: `put` and `clean` answer `NOT_ALLOWED`, and insert, update, delete on the table are refused
- `clean` has a case for each kind of release: active, the newest `old`, an older `old`, `ready` and `importing` on both sides of the active one, `.9` against `.10`, no active one at all; a cleaned one cannot be activated
- owner, `search_path`, executors and shadowing by a temporary table are tested as for `fx_rates`; `pnpm test packages/db/test/security` passes
- the isolation inputs and the surface list name the function, and the three isolation files pass
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. Look for an order of calls that ends with two active releases, with none that nobody asked for, or with an active one whose files are gone; for a right the client role should not have; for a statement that is not additive.
If you changed a file, run the step's tests, the three `--only` phases, `pnpm test packages/server/test/isolation packages/db/test/security` and
`pnpm kpi:k2 --gate` again; the full verify is run again by TLFCS17 (this replaces "keep pnpm verify passing" of your prompt). This step is also part of the
combined review on Fable that the track session starts before TLFCS17 (`autobuild/steps/TLFC-fable-review.md`); it does not replace yours.

## Out of scope

- Who may switch, reasons and undo (TLFCS06), procedures (TLFCS15), files.
