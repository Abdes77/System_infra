# TS7C: what every step shares

Track TS7C gives every database of the registry (TS6A, TS6B) a standby run by the engine of TS7A, and lets the job worker and the
files join a switch-over. Nothing changes for people using the app while no standby is configured.

**Which text wins:** the code on this branch; then this file and your brief; then `autobuild/SPEC.md`; then
`docs/design/part-31.md`. The briefs were written on 22 December 2026 against `claude/final-build-ts6a`, `claude/final-build-ts7a`
and TS6B's briefs. The early ones (TS7CS03, 04, 08, 09a, 09b) were compared on 23 December with the finished code of TS6A (1d8fa6c3a) and TS7A (3e2d258fb); TS7CS09c and TS7CS05c came on 23 December with main b97228fce (TS9A's reporting copy, TS10A's generated tables); the later ones TS7CS02b compares with TS6B's; what still differs goes under `Deviations:`.

## 1. Working rules

- **Reading.** Read what your brief names, no more unless a real gap stays. Never open `docs/DECISIONS.md` (over 2 MB) or `docs/ARCHITECTURE.md` whole.
  `docs/DECISIONS.md` only gets lines at its very end, `- TS7CS<nn>: ...`, under the heading `## Final build, track TS7C` (add it when it is not there).
- **Database.** `pg_ctlcluster 16 main start` before any database command; `pnpm db:setup` is safe to repeat.
- **While working:** `pnpm test <file>`; `ERP_SLOW_TESTS=1 pnpm test <file>` for a `*.slow.test.ts`; `pnpm exec biome check --write <files>`.
- **A test that starts a private cluster, or creates or migrates a database, is a `*.slow.test.ts` file**: `pnpm verify` is at its time limit and leaves
  those out; the gate and the acceptance suite run them. One pair of clusters per file, stopped in `afterAll`. A single test file ends within about a minute.
- **Independent things run at the same time** (starting two clusters, checks on several databases, tests of several files); what depends on another waits.
- **Reuse before writing** (builder rule 14 and 15 of `autobuild/RULES.md`): the engine, the registry and the hosts exist. A second parser, cleaner, sealing,
  pool of four or wait loop is a MUST finding of the review. The report line `Reused:` names what you used. For a generic piece look first for an installed
  package, then npm, then GitHub (MIT, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL only; a copied file gets its row in `THIRD_PARTY.md`; nothing from n8n or the
  projects of `docs/SPEC.md` section 4). No step of this track is known to need one, so no search is asked for.
- **"The gate also runs ..."** in a brief means: you need not run it; run it only when your change can have broken it.
- No screen, no browser test, no feature key, no API procedure. **No variable a process needs to start**, no start-up check: a hosted app without any of this starts as today.
- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` and `VERCEL_TOKEN` in every command. Neon only through `tools/neon-mock`.
- **No message, log line, error, stack, state file or report carries a URL, a password, a key or a sealed value.** `loadStandbyConfig` builds its cleaner from the
  environment; URLs opened from the registry are not in it, so every command that reads the registry uses the cleaner of its loaded configuration.
- The shared test platform database holds rows of other tests in `platform.databases` (`dbflt…`, `rgflt…`, active, without a credential: finding TS6A-F6). Never assert a whole list or a count there, and never run a command over every registry database there: use a private cluster, a scratch platform database (`createScratch('erp_ts6a_<letters>_')` of packages/db/test/registry/scratch.ts) or injected rows.
- **Never create, alter or drop an `erp_*` role on the shared local cluster**, and never create `erp_replicator` there: a test of TS6A then fails for everyone. Roles are made on
  private clusters (`tools/standby/pg-local.mjs`), or with scratch names. The shared cluster has `wal_level = replica`; nothing here changes that.
- A frozen file (`packages/*/test/contract/**`, `docs/contracts/**`) changes only where your brief names it. A test of TS6A, TS6B or TS7A may gain cases; an assertion is never loosened.

### The full verify (the line `Verify: exit 0`)

The gate does not run `pnpm verify`: it takes 700 to 1,900 s here, over its 1,000 s limit on a slow container with every test passing. The builder runs it once to its end when the
work is complete. It contains typecheck, lint and check. Run nothing else beside it.

```
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup sh -c 'pnpm verify > .tmp/ts7c-verify.log 2>&1; echo "TS7C-EXIT $?" >> .tmp/ts7c-verify.log' >/dev/null 2>&1 &
```

Then, with a tool timeout of 600,000 ms, until it prints `TS7C-EXIT`:

```
timeout 580 sh -c 'until grep -q "^TS7C-EXIT" .tmp/ts7c-verify.log; do sleep 5; done'; tail -n 5 .tmp/ts7c-verify.log
```

- Exit 0: the line `Verify: exit 0 in <n> s`, alone on its line. Only after a full run that ended with 0.
- A failure your change causes: repair it and run again. Never loosen, skip or delete a test, never raise a limit.
- Only tests your change cannot touch fail: run each alone afterwards. Passing alone, it was load: name it, add a line at the end of `autobuild/FINDINGS.md`
  (`- <date> (track TS7C, finding TS7C-<nn>-<n>): <file>, "<test>", red in <n> of <m> full runs, passes alone.`) and run the full verify again with the machine to itself.
- No green run after three, or an outside test that fails alone too: `STATUS: BLOCKED`, with the tests and the runs.

### Reviewers

The gate passed the step's checks on this tree just before you started and runs them again after you. Rule 4 for reviewers means these commands:
- **You changed no file** (your report aside): begin the report with `No changes needed.`; run single tests to try a doubt, no suite.
- **You changed code or a test:** run the test files your change touches and `node autobuild/steps/ts7c-checks.mjs static`, then the full verify once; write its line into your report.
- **You changed only comments or documents:** `static` is enough; write `Verify: only texts changed`. The gate reads your diff and refuses either short line when code changed.
Name every changed frozen file by its full path.

## 2. Settled by the plan (these correct the spec and the design)

1. **Where a pair comes from.** The environment's pairs are TS7A's (`loadStandbyConfig`). A registry row the environment names (`TENANT_DATABASE_URL`, `TENANT_DATABASE_URL_<ID>`, so `main` today) belongs to the environment,
   as in `databaseUrl` of TS6A: its URL wins there, so swapping its registry credentials would change nothing. Such a database gets its standby through `STANDBY_*`, never a sealed standby credential.
2. **Pair names.** Registry ids are `^[a-z][a-z0-9_]{0,30}$`, TS7A's pair names have no `_`: the pair name is the id with `_` written `-`, as `loadStandbyConfig` does; the pair also carries `databaseId`.
3. **Serving region:** `ca` is served by `na`, every other region by itself; the control plane is in `eu` (`servingRegion`, `CONTROL_PLANE_REGION` of `tools/standby/registry.mjs`; TS7B replaces both by its table). The environment's pairs belong to `eu`.
4. **The registry is read from the side of the platform's pair that is the primary now**; in a disaster, and as long as the old region is gone, that is the standby: see TS7CS03.
5. **A registry credential is remembered for 5 minutes** in a running process (`CREDENTIAL_TTL_MS` of `registry.ts`), not 60 seconds as design 2.14 says. TS7CS09a reads it again as soon as the old side refuses or does not answer.
6. **`erp_replicator` is only made with a standby**, because it reads every tenant's rows. Both sides of a pair then get the rights of both sides, because they change places at a switch (TS7CS06). Roles belong to the **server**: its password is never reset while another pair uses the same server (TS7CS07).
7. **A standby is migrated like TS7A does it**: the rows migrations insert there are deleted again (`seeds.mjs`), then the primary is migrated. Tables that migrations make from rows (TS10A) follow the same order, item by item (TS7CS05c). `migrate()` of `@erp/db` may not import `tools/`, so the command passes the standby steps in.
8. **A `switched` side is no standby** until it is rebuilt: it protects nothing, holds back no migration, gate or disaster switch, and is loaded only for cleanup, rebuild and `--resume`. This holds for environment pairs too.
9. **Exact states.** `platform.database_standbys.state` has six values; TS7A's status has `broken` and `unreachable` too. TS7CS04 holds the mapping.

## 3. The report

First line `STATUS: DONE` or `STATUS: BLOCKED`, then the "Done when" items with proof, then the lines `Verify: exit 0 in <n> s`, `Reused:`, `Deviations:` and those your brief adds, each at the
start of its own line, `none` when nothing.
