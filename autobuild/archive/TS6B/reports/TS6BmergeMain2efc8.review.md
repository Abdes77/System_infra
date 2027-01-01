No changes needed.

# Independent review of the merges of main ebb138158a (f24e2e2ea7) and 2efc83bb8f (a37aa377ce)

31 December 2026, by an agent that did not see the work, by reading only: the conflicts and the places where both sides meet. VERDICT: PASS. No critical, high or medium finding that these merges bring.

- **Archive drop:** a month with expected rows goes only after its files were found, for `main`, a named and a registry database alike; a run broken off at any point is taken up again or refused. The low points are TS6B-F52 in autobuild/FINDINGS.md; none loses a row.
- **Tests:** F13 of owner-lists.slow was changed rightly; no guard is weakened in the other changed files.
- **Files both sides changed (22 and 24):** both meanings are kept. The role check still refuses when the list or a credential never answers.
- **Main's new code:** no way to tenant data past `getTenantDb` but the reporting copy (fixed statements, region guard first), no list that skips a registry database, no new use of the queue's login.
- **Beyond the clean merge:** product files archive-drop.ts and parts.mjs only, both named in the report. docs/contracts/tenancy.md holds both sides' clauses without contradiction.
- `docs/acceptance/suites.json` shows `test:e2e` and `kpi:k1` as `fail`, the newer readings: they need a new run before a release.

## Not checked

- Nothing was run; the authors' results are theirs.
- The rest of main and of the track: the inbox's lead logic, the screens, the module catalogue and its tools, the workflows beyond a skim.
- Migrations 3812 to 3815 and 3630 to 3639 in full; 3811 in part only.
- A restore of a tenant on a database that only the registry knows; real Neon, S3, Vercel; split mode; the driver's cancel behaviour.
