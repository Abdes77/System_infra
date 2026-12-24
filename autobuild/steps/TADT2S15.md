# TADT2S15 · Pace, errors, size, kills, switching off

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1510, Q41.1514, Q41.1515, Q41.1516, Q41.1517, Q41.1585. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1510
  Q41.1514 Q41.1515 Q41.1516 Q41.1517 Q41.1585`.

## Outcome

It is measured, not hoped, that the binding keeps TikTok's pace, survives being killed, costs the app nothing and can be switched off at once.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 7` (the contract file: short names, gate, rules, what the plan settled)
- `tools/kpi/ads-bindings.mjs` and its folder; `packages/server/src/advertising/transport/pacing.ts` (`noteRate`, the numbers),
  `tools/ads/platform-switch.mjs`, `packages/server/src/advertising/core/outcome.ts` (`perObjectRate`)
- "B4. KPIs only this track has" in `autobuild/SPEC.md` (the table behind 59 and 67 requests a day);
  `packages/server/test/advertising/platforms/tiktok/errors/classes.json`

## Owns

- `packages/server/test/advertising/platforms/tiktok/{errors,pace,switch-off}.test.ts`,
  `packages/server/test/advertising/platforms/tiktok/fixtures-pace.json`
- `packages/server/src/advertising/platforms/tiktok/` (seams mended here, each named in the report)

## Do not change

- TADH's numbers of pacing; the shared tool of TADR; a KPI's target or its number of runs
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- Errors (Q41.1510), one case per class with the real wire: `rate` waits as long as the wire says; `quota` (40502) until the next hour; `transient` is
  in doubt; `auth` and `permission` need the tenant (40118 on a change: step 10); `billing` holds raises; `policy` is not sent again unchanged;
  `invalid` on a create is our mistake; `conflict` on a create is read back by the marker. `waiting` with the code `rate` or `quota` in
  `errors/classes.json` is the cases' own wording: TADS's list of wait reasons had neither. What binds is that the change waits, how long, and what is
  held; the report names the merged reason for each of the two.
- 40100 and 40016 carry 300,000 ms and reach `noteRate` as such, for **this account only**; the others go on; a pause of the held account waits up to
  5 minutes, and a case shows it. `perObjectRate('tiktok', …)`: no code. The binding calls `noteRate` nowhere.
- Pauses go first: `priority: 'safety'`, before any read of figures; a binding puts no read in front (counted).
- KAD29: `SIGKILL` at each point of TADS's KAD3 while the real wire runs, and two workers on one tenant: 0 made twice, applied twice, lost, in 200
  runs.
- KAD30: requests of one account in seven simulated days (three campaigns, nine ads, one change a day), connected and managed apart, with the number
  for lead forms apart. The estimate is 59 and 67 a day and about 3,370 tenants. **The measured number is reported as it is**: below 5,000 a line for
  `docs/HUMAN_TODO.md` (TADT2-4, written in 23); below 1,000 the KPI fails: lower the requests (more rows a page, fewer levels a read), never the
  measure.
- KAD31: start of the server at most 50 ms more, memory at most 20 MB more; large tables of TikTok are read at first use.
- KAD43: one tenant, all tenants, sealed (Q41.1517), 50 tenants: 0 raising requests after the stop's commit, every campaign of ours reads back paused,
  60 s after the key is off 0 requests, after switching on again nothing is sent twice.

## Done when

- `cases --step TADT2S15` passes: every case of `errors/classes.json`
- `C proof KAD29`, `KAD30`, `KAD31`, `KAD43` pass; the readings with seeds in the report, KAD30 split by kind of request
- the numbers of B4 that the measurement does not bear out are named one by one
- no file of this track is imported by a browser package (a test reads the imports; K6 is measured in TADT2S23)
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok/errors.test.ts packages/server/test/advertising/platforms/tiktok/pace.test.ts
  packages/server/test/advertising/platforms/tiktok/switch-off.test.ts`, `node autobuild/steps/tadt2-checks.mjs cases --step TADT2S15`, `node
  autobuild/steps/tadt2-checks.mjs proof KAD29`, `node autobuild/steps/tadt2-checks.mjs proof KAD30`, `node autobuild/steps/tadt2-checks.mjs proof
  KAD31`, `node autobuild/steps/tadt2-checks.mjs proof KAD43`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S15` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S15` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Readings:`, `Also changed:`

## Out of scope

- Our row in `capacity/defaults.ts` (TADT2S21r); the documents (23).

## Review

By an agent that did not see the work, on Opus at high effort. Count the requests of one simulated day by hand from the log and compare. Is a kill
point left out? Is anything measured with the speaker's traits off that TikTok has on? A reviewer does not run the full `pnpm verify` (contract
section 1).
