# TS6AS13a · Documents of track TS6A (added lines only)

## Outcome

The shared documents describe what track TS6A built, so a later track (TS6B to TS6E) and the
operator can rely on them. Every change is an added line or an added section; nothing other tracks
wrote is rewritten (autobuild/CHAIN.md, rule 4).

- `docs/ARCHITECTURE.md`: section 3: the registry (the new columns of `platform.databases`, kinds,
  hosts, states), `platform.database_credentials` and who reads what (`databases_list`,
  `database_endpoint` by `session_user`), schema `hosting` (`settings`, `tenants`, `enter`,
  `set_state`), the placement trigger `platform.tenants_place` and the guard
  `platform.databases_state_guard`, the own id written by `pnpm db:migrate` and
  `DatabaseIdentityError`, target `multi`; one line that the names of docs/plan/DATA_MODEL.md
  differ (`tenant_database` and `tenant_placement` there are `platform.databases`, extended, and
  `platform.tenants.database_id`; design part 30, section 11). Section 4: the hosting call in the
  tenant transaction (which statement for a read and for a write, KDB1), the retry once on
  `TenantMovedError`/`TenantNotHostedError`, the four errors, `registry.ts` (`listDatabases`,
  `tenantDatabaseIds`, `databaseUrl`, `openTenantPool`, synchronous `tenantPool`), pools and
  eviction, and the API's `TENANT_MOVING` (503, `Retry-After: 30`) and `db.mismatch`. Section 18:
  `DATABASE_SECRET_KEYS` and `TENANT_POOL_MAX`.
- `docs/HOWTO.md`: a new section "## Register a database and its credentials": `pnpm db:databases
  add`, `set-credential` from standard input for each role (pooled URL for the app roles, direct
  for the migrator), `list`, `set --accepts-new false` to stop placing tenants there; a new
  database is added with `accepts_new` false and becomes `--accepts-new true` only once it has its
  own id and every tenant migration: migrate it first with its environment URL (`--all` comes with
  TS6B); the environment still wins; how a test reaches a second database (target `multi`,
  `multiEnv()`).
- `docs/RUNBOOK.md`: "Rotate `DATABASE_SECRET_KEYS`" (add the new key first in every project and
  in GitHub, keep the old one second, deploy, `pnpm db:databases reseal`, then remove the old key;
  without a key the stored credentials cannot be opened) and "What `TENANT_MOVING` and
  `db.mismatch` mean" (before TS6D no move exists, so `TENANT_MOVING` means a hosting row was set
  by hand or a restore; `db.mismatch` means a registry or environment URL points at the wrong
  database: check the two ids it logs, fix the URL, never the `hosting.settings` row).
- `docs/THREAT_MODEL.md`: if TS6AS11's section already covers sealed credentials and the hosting
  check, nothing; otherwise the missing rows.
- `docs/HUMAN_TODO.md`, exactly these two lines of design section 8 (as list items in its usual
  format): "Before the first database with stored credentials: generate 32 random bytes (`openssl
  rand -base64 32`), set `DATABASE_SECRET_KEYS=k1:<value>` in both Vercel projects and as a GitHub
  Actions secret. Keep a copy in the password manager: without it the stored credentials cannot be
  opened." and "Run `pnpm db:databases set --id main --host neon --provider-ref
  '{\"projectId\":\"<id>\"}'` once (branches for exports and restores)."
- `.env.example`: the comments of `DATABASE_SECRET_KEYS` and `TENANT_POOL_MAX` say which project
  needs each (both: the client API and the staff API projects, and the operator's machine for
  `pnpm db:databases`; never a value).
- `docs/BUILD_REPORT.md`: a section "## Final build, track TS6A" like TS7D's: one sentence on
  what the track adds and that nothing changes for people using the app; a table of Q30.1 to
  Q30.13 (requirement, result, files, proof, step); the KPI readings of TS6AS12 copied from
  autobuild/kpi.json and docs/KPI_LOG.md (K3 against main: all three comparison runs and the
  64-round result of autobuild/reports/TS6Ak3.md, never the last run alone); and a row for each new suite (`hosting`, `registry`)
  with its result from docs/acceptance/suites.json, as tools/checks/report.mjs requires. Rows other
  tracks wrote are not rewritten; the one exception is the verdict cell of a generated row that
  tools/checks/report.mjs checks against autobuild/kpi.json or docs/acceptance/suites.json (a K row
  or a suite row) when TS6AS12's reading changed that verdict: change that cell only, and add one
  line to docs/DECISIONS.md naming the row (docs/DECISIONS.md, TS6A plan, review round 1).

## Notes after the merge of main and its review

- The review (autobuild/reports/TS6AmergeMain.review.md, finding 7): `docs/contracts/tenancy.md` §3
  points at the columns of `platform.databases` in docs/ARCHITECTURE.md section 3. List them there,
  with their meaning.
- `purgeTenantData` and the statements of the change feed and the dated parts go through
  `openTenantPool` and `tenantStatement`; they set no tenant and make no `hosting.enter` call. Say so.
- The portal API answers `TENANT_MOVING` too (packages/server/src/portal). `records.exportCsv` is a
  read that writes one audit row, so it answers `TENANT_MOVING` in a read-only window.
- `docs/RUNBOOK.md`, the release order: platform 3000 and 3002 and tenant 3001 are applied before the
  new code serves (`pnpm db:migrate` first), because every tenant transaction calls `hosting.enter`.
- `docs/THREAT_MODEL.md` already has this track's rows (HS-1 to HS-6, CF-TS6A-1).
- New ids in docs/HUMAN_TODO.md carry the track id (`TS6A`).

## Notes from the TS6AS09 integration

- Section 4 text: the credential cache key includes a digest of `DATABASE_SECRET_KEYS` (never the
  text), and `purgeTenantData(tenantId, env?)` takes an optional environment.

## Start from the work already done

TS6AS13 wrote all the documents and stopped on one point: `nosecret` flags an invented password in
`packages/server/test/feed/expire-job.test.ts` (line 257, repeated in the assertion of line 268), and
its brief allowed no change to a test. That was a fault of the brief.

1. Run `git apply --exclude='autobuild/*' autobuild/failed/TS6AS13.patch` and read its result against
   this brief (autobuild/reports/TS6AS13.md says what it holds). Correct what is wrong; do not write
   the documents again. A line naming the step says `TS6AS13a`.
2. In that test file replace the word `made-up-word` with `marker-word` in both places, nothing else.
   The probe already allows `marker...` for such fixtures; the test proves the same thing.

## Read

- autobuild/SPEC.md Q30.13; docs/design/part-30.md sections 2.1 to 2.8, 2.11, 8, 11
- autobuild/reports/TS6AS01.md to TS6AS12.md (what was built, the deviations)
- docs/ARCHITECTURE.md sections 3, 4, 18 (where to add), docs/BUILD_REPORT.md "## Final build, track TS7D" (the shape), docs/HUMAN_TODO.md (its format), docs/RUNBOOK.md (a recent section's shape)

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/RUNBOOK.md, docs/THREAT_MODEL.md, docs/HUMAN_TODO.md, docs/BUILD_REPORT.md, .env.example (comments), docs/DECISIONS.md (added lines)
- packages/server/test/feed/expire-job.test.ts: the one word in its two places

## Do not change

- docs/plan/**, docs/design/**, docs/contracts/**, docs/REQUIREMENTS.md, docs/OPEN_QUESTIONS.md, docs/acceptance/**
- any code, test or tool, except the one word named above

## Done when

- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (documents only: the full `pnpm verify` ran in TS6AS12 and runs again on GitHub)
- `node autobuild/steps/ts6a-checks.mjs docs` exits 0 (the words above are there; the shared documents lost no line)
- `node tools/checks/report.mjs` exits 0
- `node autobuild/steps/ts6a-checks.mjs nosecret` exits 0 (no URL with a password, no key value)
- `pnpm test packages/server/test/feed/expire-job.test.ts` exits 0
- every HOWTO and RUNBOOK command in the new sections names a script that exists in package.json

## Out of scope

Anything TS6B to TS6E will document; the trunk's `autobuild/UI_DEFERRED.md` and
`autobuild/FABLE_OWED.md` (the closing session writes them).

## Review (Opus at medium)

Check every added statement against the code (names, statements, defaults, commands); no line of
another track was changed; no credential or key value; the HUMAN_TODO lines are exactly the two
of design section 8.
