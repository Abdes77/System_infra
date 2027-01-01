# TWS1S11a · review

**Files outside `autobuild/` and `docs/` were changed**, all under `tools/kpi`: `sites/kws4-child.ts`, `sites/kws4-judge.mjs`, `sites/kws6-judge.mjs`, `sites/kws6.mjs`, `test/sites-server.test.ts`. To run again:

- `pnpm test tools` (all tests of the package `tools`; no other package or app is changed), then the new line `Package tests: exit 0` in the builder's report.
- The counted run, `KWS_STEP=TWS1S11a node tools/kpi/sites.mjs --only KWS4,KWS6 --gate`. The rows in `docs/KPI_LOG.md` and `autobuild/kpi.json` were made by the code before this review. Its KWS6 rows do not prove what they say (finding 1).

No path of "Do not change" and no frozen contract file is changed. `docs/DECISIONS.md` has three new lines at its end.

Package tests: exit 0
`pnpm test tools`, run by the orchestrator on the reviewed code: exit 0, `Test Files 270 passed`, `Tests 5951 passed`, 280 s, 23:22 to 23:27 UTC, the code unchanged while it ran.

## Findings, all repaired

1. **MUST: KWS6 could pass with pages seen for up to 100 s.** The visitors arrived in the order of the sites, and the sites stand in blocks by way. So each "off" met three moments of about 4 s in the minute, the same ones in every run, and not "many ages" as the report and `docs/DECISIONS.md` say. A page is seen longest when the app answers it after the switch, out of what it read right before; for the feature and the shut tenant that was hardly ever met.
   - Shown on a false clock, with the real `networkCache` and a model of the app: what is known of a tenant kept 40 s (true limit 100 s) gave at most 67 s for `feature` and 83 s for `shut` in five tries, so a pass. The model gives 68.4 s for `feature` at the real 20 s, as both counted runs did. The old order was not run for real with this fault.
   - Repair: `arrivals` in `kws6-judge.mjs`. One address of each site is asked of the app 0.5 to 2.5 s before the switch, the two others up to 45 s after it, spread over the sites of each way, the kinds taking turns. Trials keep their old arrival: they have no minute, and still say little about how tight the 90 s are.
   - Three cases on a false clock; the first two are red with the old order: 20 s gives 74 to 80.5 s in every way, 40 s is later than 90 s in every way.
2. **SHOULD: a page the network never keeps passed unseen.** Only the sum of `HIT` was asked for, so pages that became `no-store` were hidden by the pictures beside them, the case the brief warns of. The comment of `styleOf` said this was checked; it was not. An address without a 200 out of the stand-in now gives no reading, with a case.
3. **SHOULD: KWS4 counted steps that changed nothing as done.** In 1,500 histories 218 of 229 single "resume" and 340 of 380 single "withdraw" changed nothing, and no resume met a flagged version. Every second yes on a paused site is now a resume (single real ones: 11 before, 44 now), and the reading says how many of the steps done changed nothing.

## The main question: can the judges be wrong towards "passed"?

**KWS4: no way found.** The judge takes the mark from the page, the rows by its own statement as the migrator, and hashes the stored document itself. It shares only `canonicalSite` with the server, as the brief asks.

- The 404s are right: of 4,610 in 1,500 histories 4,038 were sites nobody had agreed to yet, 311 paused, 261 stopped; none was on a live site.
- What is reached, single steps in 1,500 histories: 164 real pauses, 44 resumes, 64 backs, 41 withdrawals, 38 flags cleared, 53 pages of a version withdrawn earlier and agreed to again, 311 pages of a version once flagged.
- Two at once: a yes with a yes, a save, a withdrawal, a pause, a flag and a stop all occur, from 3 times (the stop) to 60 (the save). **Thin:** a "back" refused because of a flag (1), a "resume" refused because of one (1); a "back" beside a withdrawal did not occur. The trigger of `tenant.sites` guards these as well.
- By the KPI's own words an older version with a yes that stands is no miss: KWS4 does not say that the newest agreed version is the one shown.

**KWS6 after the repair:** silence of 10 s gives no reading; an old page in the place of an error counts as seen; a page counts when its answer was there, from the moment before the change is written, on one clock of one machine.

**The orchestrator's line (`history<n>`)** is right: asked of `platform.subdomain_reserved`, none of `history0` to `history9999` and none of `k0` to `k9999` is reserved, and of `h0` to `h9999` only `h3110`.

## Faults planted, each taken out again (`git diff -- packages apps` is empty)

| Fault | Result |
| --- | --- |
| KWS4: a site's state kept 600 s (`SITE_POINTER_TTL_MS`) | missed, exit 1: 21 of 518 pages, "the site is paused" |
| KWS4: the memory of documents keyed by tenant only | missed, exit 1: 417 of 607 pages, documents of another site |
| KWS6: what is known of a tenant kept 40 s (`SITE_RUNTIME_TTL_MS`), 200 sites, first run at the counted timing | missed, exit 1: `feature` 96.1 s, `shut` 94.5 s, 49 pages later than 90 s; without the fault in their way `pause` 66.7, `stop` 64.9 |
| KWS6: an "off" answered 503 instead of 404 | missed, exit 1: 450 pages later than 90 s, STALE 1,567 |
| KWS6: pages sent `no-store` | no reading, exit 1: "never came out of the stand-in" |

## Run, on the final code unless said otherwise

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The first lint was red by the order of two names in an import of mine.
- `pnpm test tools/kpi/test/sites-server.test.ts tools/kpi/test/sites.test.ts`: 153 passed.
- `--only KWS4 --histories 200 --seed 7`: passed, 0 of 607. With 1,500 histories, before the last edits of the tests: 0 of 4,827.
- `--only KWS6 --off all --sites 200` at the counted timing (two temporary edits, taken out): passed, last seen after 65.2 s, STALE 9,244.
- Not run: the counted run, `pnpm test tools`, a full verify, and the first run of KWS6 at the counted timing without a fault. Expect about 80 s for `feature` and `shut` there: 20 s in the app and 60 s in the network.

Only read: `store.ts`, `serve.ts`, `host.ts`, `pages.ts`, `headers.ts`, `shown-pictures.ts`, the triggers of 4502, 4504 and 4508, `cache.mjs`, `kws6-relay.mjs`, `kws6-sites.ts`, `server-base.mjs`. The stand-in was compared with what the brief and Q45.107 say of the network, not with the network's own pages: they cannot be reached from here. It does not read `s-maxage` or `CDN-Cache-Control`; no answer of the sites sends either today.

Nothing is copied from elsewhere, so `THIRD_PARTY.md` needs no row. No process, database or folder of KWS4 or KWS6 is left; those of KWS5 belong to the neighbour.
