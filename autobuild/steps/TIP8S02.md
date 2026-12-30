# TIP8S02: Migration 4800 and its functions

## Outcome

The platform database knows three kinds of layer: `platform.templates` has `kind`, `archived_at` and `offered_to`, `platform.template_versions` has `manifest` and `pack`, a trigger keeps them apart, and two functions read layers for the app. Every existing row is a `base`; nothing else changes.

Needs of a later part of TIP1: none; what is held in this branch (TIP1S01 to S07, S15, S16) is enough.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.801
- `docs/design/part-48.md` lines 182 to 190 (3.1)
- `packages/db/migrations/platform/0090*.sql` and `0121*.sql` (the last definitions of `template_version` and `latest_template`: `security definer`, search path, grants), `0002_platform_tables.sql` (the guard trigger of `template_versions`), `0003_platform_api.sql`
- `packages/db/src/platform-api.ts` around line 645 (`template_version`, `latest_template`), `packages/db/src/contract.ts` around 242 (`TemplateVersion`) and 448, `packages/db/src/schema/platform.ts` around 323
- `packages/db/test/contract/{platform-api.test.ts,client-role.allow.json}`; `docs/contracts/tenancy.md` section 3 (the row of `template_version`); `packages/server/test/isolation-inputs/platform-api.ts` around 73; `packages/server/test/isolation/client-functions.test.ts` around 198 (`SURFACE`); `docs/THREAT_MODEL.md` (the rows of client functions)
- `docs/HOWTO.md`, "Add a migration", "How to add a definer function" and "How to change a frozen contract"

## Owns

New `packages/db/migrations/platform/4800_template_layers.sql`; the wrapper, type and drizzle lines in `packages/db/src/{platform-api,contract}.ts` and `src/schema/platform.ts`; `packages/db/test/contract/{platform-api.test.ts,client-role.allow.json}`, `docs/contracts/tenancy.md` section 3; new `packages/db/test/layers.test.ts`; the lines in the two isolation files above; one row in `docs/THREAT_MODEL.md`; `tools/contract-frozen.json`.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- Columns: `kind text not null default 'base'` with a check, `archived_at timestamptz`, `offered_to text not null default 'staff'` (`staff`, `all`), `manifest jsonb`, `pack jsonb`. Constant defaults, so no table is rewritten; `lock_timeout` as the neighbours have it. `kind` never changes after the first published version, and `key` stays unique over all kinds.
- Trigger on `template_versions`: `pack` only and always (when published) on kind `pack`; `manifest` always (when published) on kind `module`, allowed on `base` (for its `when`, A48-52-6; the design's "only on a module" is narrower), never on `pack`. A draft may lack them. The guard that refuses a change of a published row must also cover the new columns: prove it by a test, do not assume it. A second trigger refuses a change of `kind` once a version is published.
- `platform_api.layer_versions(p_pins jsonb)` returns `template_id, version, kind, key, doc, manifest, pack, published_at`, published versions only, one row per different pin that exists, at most 40 entries (more: an error of its own, not a cut answer), one statement. Anything that is no list of `{ templateId, version }` with a uuid and a whole number is an error with a fixed text that repeats nothing of the input.
- `platform_api.latest_layer(p_key text)`: the newest published version with kind, manifest and pack; no row for an unknown key or drafts only. `template_version` and `latest_template` stay as they are. Nothing about `offered_to`, `archived_at` or drafts leaves the functions.
- Both `security definer`, `stable`, search path `pg_catalog, platform, pg_temp`, `revoke all … from public`, granted to exactly the roles that hold `template_version`. They are callable by the client's role, so they are platform data only: no tenant id goes in or comes out.
- Wrappers `layer_versions(pins: Pin[]): Promise<LayerVersion[]>` in the order asked for (a missing one absent) and `latest_layer(key)`, with the admin role as `template_version` has it.
- Order of the frozen changes: write the clause of section 3 first, then the test rows, then the code; `pnpm contract:record`, one record line per file.
- The lists a new client function has to be on are named in "How to add a definer function" (`packages/db/test/client-role.extras.json`, `packages/db/test/security/definer-rules.ts` and others); extend each, loosen none. The two new files of the platform's migrations 4800 to 4809 are free in `main` today.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `layer_versions:` 9 (three kinds at once; a draft; an unknown one; the same pin twice; 40; 41; no list; a text that is no uuid; order of the answer)
- `latest_layer:` 4 (newest; drafts only; unknown; kind and manifest)
- `kept apart:` 7 (pack on a module; manifest on a pack; published module without manifest; published pack without pack; a base with a manifest passes; kind changed after publishing; a published manifest changed)
- `existing rows:` 2 (`crm` is a base; `template_version` answers the same row as before)
- in `platform-api.test.ts` a case per new function; in `client-functions.test.ts` one row each

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S02').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s02-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S02 verify exit $?"' > .tmp/tip8s02-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s02-verify.log | grep -q "^TIP8S02 verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s02-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S02.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F02-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S02:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- `packages/db/test/layers.test.ts` and `packages/db/test/contract/platform-api.test.ts` pass with the counts above
- `pnpm db:migrate` runs on all three targets, twice, the second time with nothing to do; `node tools/checks/migrations.mjs` passes
- the isolation tests of the platform functions pass (`packages/server/test/isolation/{platform-api,client-functions}.test.ts`)
- `node tools/checks/frozen.mjs` passes, one record line per changed frozen file
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Who calls the functions (TIP8S05); writing kinds through the template store (TIP8S14); the table of a company (TIP8S09).
