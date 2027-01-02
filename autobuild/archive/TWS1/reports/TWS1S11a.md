STATUS: DONE

**The counted run.** The gate of the step makes it: `KWS_STEP=TWS1S11a node tools/kpi/sites.mjs --only KWS4,KWS6 --gate`, without `--histories`, `--off` or `--sites`. The builder's own numbers below are from trials.

The orchestrator made one counted run before it (31 December, 22:26 to 22:34 UTC, alone on the machine, 471 s): **exit 1**.

- KWS6 passed and is recorded: 0 pages later than 90 s, the last one 79.5 s after its switch (feature 68.3 s, pause 52.5, stop 56.1, shut 79.5, all 59.5 with the database gone for 30 s and STALE 11,329; 120 of 120 kept addresses stayed).
- KWS4 gave no reading and recorded nothing: a worker ended with `RESERVED_HOSTNAME`. History 3,110 named its site `h3110`, and `platform.subdomain_reserved` reads digits as letters: that is `hello`, a reserved name. The server is right, the measurement was wrong; no trial had more than 1,500 histories, so none came that far. Repaired by the orchestrator in `kws4-child.ts` (one line): the name is `history<n>`. Asked of the function itself, none of `history0` to `history99999` is refused, nor any `k<n>` of KWS6; of `h0` to `h9999` only `h3110` was.

**After the review** KWS6 meets each switch at many moments of the minute (finding 1 of the review); the readings above and the KWS6 rows of `docs/KPI_LOG.md` from before it do not prove the 90 s. The gate after the review measures both again.

## Done when

| Item | Command | Result |
| --- | --- | --- |
| The gate exits 0, under 25 minutes | see above | made by the gate; its reading stands in `docs/KPI_LOG.md` |
| The two test files | `pnpm test tools/kpi/test/sites-server.test.ts tools/kpi/test/sites.test.ts` | exit 0, `Test Files 2 passed (2)`, `Tests 149 passed (149)`, 2.94 s |
| Two rows in `docs/KPI_LOG.md` | written by the counted run | KWS6 written by the first run; KWS4 by the gate |
| Every process started is ended | SIGTERM 40 s into a KWS6 trial, then a look at processes, databases and folders | exit 143; no process, database or folder of KWS4 or KWS6 left. The `apps/site` process that still ran belongs to the neighbour's worktree |
| Typecheck, lint, check | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | each exit 0 (131.6 s, 33.0 s, 158.6 s); lint says nothing about the new files |
| `Package tests` | `pnpm test tools` | exit 0, `Test Files 270 passed`, `Tests 5951 passed`, 280 s, 23:22 to 23:27 UTC, on the code after the review; run by the orchestrator, the code unchanged while it ran |

Package tests: exit 0

## Trials on this branch (2ac7d99734), nothing recorded

`packages/server/src/sites` is the same as when the code was written ahead (1d7c6cd821); `packages/db` and some of the middleware changed. Another agent ran its own load on the machine during these trials.

| Trial | Result |
| --- | --- |
| `--only KWS4 --histories 200 --seed 7` | exit 0, passed: 0 of 601 pages, 1,298 times asked, 404 on a live site 0 times; 13 s |
| `--only KWS6 --off pause` (5 sites) | exit 0, passed: last seen after 53.4 s, HIT 3,339, MISS 30; 121 s |
| `--only KWS6 --off all` (database gone 30 s) | exit 0, passed: last seen after 34.7 s, STALE 633; 162 s |

Only on the code written ahead, not repeated: 1,500 histories (0 of 4,536 pages, 52 s) and `--sites 200` with both runs (5 min; feature 53.5 s, pause 53.6, stop 53.7, shut 53.4, all 31.2; the kept sites stayed, 120 of 120 addresses). The estimate of 13 to 15 minutes rests on these two.

A trial says little about how tight the 90 s are: its visitors arrive within seconds, so all that is kept has nearly the same age. In the counted run they arrive over 60 s; expect up to about 80 s. No kept time was shortened.

## Proof that the measures can fail

Planted again today by hand, then taken out; all files were compared with saved copies afterwards and are equal, and `git diff` shows nothing under `packages/` or `apps/`.

**The brief's own fault does not miss by itself.** A pointer that the migrator sets to a version without a yes is refused by the server: the gate asks again whether the row is a yes that holds (`YES_HOLDS`, `packages/server/src/sites/holds.ts`) and answers 404. It misses only when that question is weakened too.

| Fault | Result |
| --- | --- |
| A: the migrator points the site to a row that is no yes; server intact | **passed**, exit 0: 0 wrong of 352 pages; 572 times a live site answered 404 |
| B: A, and `YES_HOLDS` without `a.decision = 'yes' and a.sha256 = v.sha256` | missed, exit 1 |
| A page kept 120 s (`max-age=120` in `headers.ts`) | missed, exit 1 |
| C, on the code written ahead only: the migrator changes a stored document; server intact | missed, exit 1: 120 of 601 pages |

B:

```
KWS4: {"history":21,"path":"/","mark":"kws4-21-1","wrong":["nobody said yes to this version"],"steps":["save"]}
KWS4, a trial, nothing recorded: missed; 200 histories from seed 7, 1298 times asked: 200 923, 404 375; [...] missed: 582 of 923 pages without a yes
exit 1
```

120 s:

```
KWS6, a trial, nothing recorded: missed; a site paused: last seen after 105 s; run 1: 5 sites, answers 200 3369, from the stand-in HIT 3354, MISS 15; missed: 450 pages later than 90 s; 120 s
exit 1
```

105 s is when the visitors left, not when the page went. C shows that the judge sees what the server does not: nothing in the serving path hashes the stored document again. Only the migrator can change one, so this is no repair of this step.

## What was made

All new, under `tools/kpi`:

- `sites/kws4.mjs`, `kws4-plan.mjs` (histories of a seed), `kws4-child.ts` (3 workers, 6 histories side by side each), `kws4-judge.mjs` (own statement, own hash, verdict)
- `sites/kws6.mjs`, `kws6-sites.ts` (makes the sites, switches them off), `kws6-relay.mjs` (the app's way to the database, cut for 30 s), `kws6-judge.mjs`, and `cache.mjs`
- `sites/server-base.mjs` (own database, environment, children), `server-fixtures.mjs`, and `test/sites-server.test.ts` (74 cases)

**Changed today**, found when judging the prepared code: a visitor of KWS6 who got no answer at all after the switch was counted as "the page is gone". Silence for 10 s now gives no reading (`answeredAt` in `kws6-judge.mjs`), with a case.

No fault was found in `packages/server/src/sites`, so nothing is repaired there.

## An error made on the way

- **Early trials read `erp_dev`, against the order.** The first version gave the app of KWS6 only the `CLIENT_..._DATABASE_URL` names; `commandEnv` of `@erp/db` then takes the local target `dev`. Two early KWS6 runs and seven short experiments were connected to `erp_dev` as `erp_client`. By the code they sent only reads (the role check, `select 1`, one `site_host` question without a row); `erp_dev` itself was not looked at to confirm that. Repaired: the app gets the plain names as on the hosting, and `startNode` refuses an environment without an own database; the cases stand under "the database of a child".
- Two early edits of `kws4-plan.mjs` and `kws4-child.ts` were made with a script instead of the edit tool. All later source edits were made with the edit tool.

Deviations:

- KWS6 switches off 40 sites in each way of the first run instead of one, so that each "off" meets what is kept at many ages.
- KWS6 is also no pass when a site that is to stay vanishes, or when no old page was shown while the database was gone. Both are stricter than the brief.
- The database is taken away by cutting the app's way to it; PostgreSQL is used by others at the same time.
- "Clear by staff" is written as a row in the role of staff, because its procedure comes with TWS12.
- A "back" with nothing to go back to is in four of five cases played as a yes.
- The judge does not count a version that is flagged while it is online, as the store has it.

All are in `docs/DECISIONS.md`.

Skipped: no live check; nothing here needs an account or a key. No new entry in `docs/HUMAN_TODO.md`.

Used: `randomOf` of `kws9-plan.mjs`, `running` of `lib.mjs`, `canonicalSite` and `EXAMPLE_SITES` of `@erp/site`, the test support of `packages/server/test/sites`, the psql helpers of `tools/db/lib.mjs`, the installed `postgres`. The npm registry was not searched: the stand-in follows our reading of one network's rules, and the rest is specific to this platform. No new dependency, no copied file.

NOT FROM BLOCKS: none, the step has no screen.

For the chain session:

1. `packages/server/test/sites/{support,store-support,serve-support,seams-support}.ts` import the type `TestTenant` from `@erp/db/testing`, which does not export it; it stands in `packages/db/src/contract.ts`. No type check covers these files, so nobody saw it. It stops nothing at run time.
2. A process that has only `CLIENT_..._DATABASE_URL` set silently takes `localhost/erp_dev` (`commandEnv`, `packages/db/src/env.ts`; a regional deployment is excepted). `docs/HUMAN_TODO.md` 12.TWS1-2, the hosting project `site`, names no database variable. It should say `PLATFORM_DATABASE_URL` and `TENANT_DATABASE_URL`.
