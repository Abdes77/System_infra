STATUS: DONE

# TADBS14b · Acceptance run: licences, whole verify, KPI readings

Verify: exit 0
Verify time: 1704 s

## Done when

- `pnpm check:licences`: exit 0 (`licences ok: 810 packages`).
- `node autobuild/checks/tadb-checks.mjs kpi`: exit 0 (`tadb kpi ok`).
- `node autobuild/checks/tadb-checks.mjs surface`, `fixtures all`, `changed`, `wire`, `scope`: each exit 0 (`tadb surface ok`, `tadb fixtures ok`, `tadb changed ok`, `tadb wire ok`, `tadb scope ok`).
- docs/KPI_LOG.md: exactly one row each for `TADBS14b | KAD14` and `TADBS14b | KAD14-plain` (added 2026-12-22, no second pair).
- Full `pnpm verify` (`.tmp/v.log`): one run, the first and only run, `verify: ok in 1704.2 s`, `exit 0`. No earlier red run.

KAD14: 31 of 31 operations with build, answer and error fixture; 9 confirmed, 22 unconfirmed
Plain contact data: 0 in 560 requests

KPI_LOG rows:
| 2026-12-22 | TADBS14b | KAD14 | 31 of 31 operations, 9 confirmed on the page | target met |
| 2026-12-22 | TADBS14b | KAD14-plain | 0 plain e-mail or phone in 560 built requests | target met |

Before (main): K6 `{"value":{"navP95Ms":86,"shellKb":319.67},"target":"navigation p95 <= 150 ms, shell <= 350 kB gzip","pass":true,"detail":"navigation p95 86 ms (visited 86 ms over 60, hovered 62.8 ms over 20, 7 pages); shell 319.67 kB gzip (production build)"}` from `git show $(git merge-base HEAD origin/main):autobuild/kpi.json`.

Deleted files: none
(`git diff --name-status --diff-filter=D $(git merge-base HEAD origin/main) -- . ':!autobuild/archive'` printed nothing.)

Deploy: nothing. No app imports the package; nothing new runs until a feature key is on and the platform's variables are set.

Rule 14: nothing copied. This step copied no file and searched nothing; `THIRD_PARTY.md` needs no row from it.

For the chain session: the only earlier note is TADBS13b's, "none". This step adds: the acceptance gate runs `pnpm verify` as its phases, with the tests in two halves of 1,000 s each, because the whole takes longer than the suite's 1,000 s limit on this machine (T18PS11a's form; no limit raised, no test left out). At closing, move `autobuild/checks/` to `autobuild/archive/TADB/checks/` with the run.

## Deviations

- None. No code, tool or shared list was changed. The two KPI rows were appended at the end of the table in docs/KPI_LOG.md.

## Skipped

- None. Not run, as the brief asks: `pnpm accept:run`, `pnpm kpi:k6`, `pnpm test:e2e`.
