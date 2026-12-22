# TADFS16 · Documents

## Outcome

The shared documents describe the package as built, so that TADF2, TADH and TADS can use it without reading its code, and the owner knows the two later tasks.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show 728 decisions "Open points"`
- autobuild/reports/TADFS15.md; the lines `Findings:` of TADFS13.md
- packages/ads-wire-meta/src/{index,constants,notes}.ts
- for the shape: `sed -n 8,60p docs/ARCHITECTURE.md`; `sed -n 3936,3985p docs/BUILD_REPORT.md`; `sed -n "/^## Advertising (part 41)/,\$p" docs/HUMAN_TODO.md`; `tail -n 45 docs/HOWTO.md`; `tail -n 5 docs/KPI_LOG.md`

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/KPI_LOG.md, docs/HUMAN_TODO.md, docs/DECISIONS.md: **added** sections and lines only

## Do not change

- any line another track wrote; code; `docs/README.md`, `docs/design/**`, `docs/plan/**`, `docs/REQUIREMENTS.md`

## Rules

- ARCHITECTURE: a row that starts `` | `packages/ads-wire-meta` | `` in section 1; `ads-wire-meta -> (none)` in
  section 2's list; at the end `## Wire: Meta (track TADF)`: files, units of money, errors and their order, what proves a
  success, 100/33, `accountOf`, `PAGE_TOKEN_OPERATIONS`, `maxResults`, one ad set per `setEndDay`, tests, and what the binding must do: hand over bytes,
  loop, read the cap back after every change and wait 15 minutes for it, repeat nothing for currencies without decimals,
  set both European defaults, give each object its own `requestId`, look for the marker after an unknown create;
  hand `parse` of `sendResults` the same input and `ctx.now` as `build`; hand over click ids ready as `fb.1.<milliseconds>.<fbclid>`;
  with more than 100 client Pages look in `listIdentities`; remember each `requestIdentity` and never repeat it on `none` alone;
  after `createAccount`, and once `identityState` says `granted`, settle by hand or with the admin system user whether the user of
  our token still needs a task at the account or Page (`POST /act_<id>/assigned_users`, `POST /<page>/assigned_users`: no wire
  operation does it).
- HOWTO: `## Move the Meta wire to a new API version`: changelog, constant, tables, fixtures with new page and day,
  conformance run, notes, live check.
- BUILD_REPORT: `## Final build, track TADF` in the shape of T16V's: steps, commands, measures; not verified: each
  operation with `confirmed: false` (read them from `WIRE_NOTES`; 26 of 31 after TADFS12), and that Meta itself was never called; gaps in the contract: no text for the open
  question of a lead form (constant `Message`), no instant for when an `fbclid` was first seen.
- KPI_LOG: one row `| <date> | TADFS15 | KAD14 | 31 of 31 operations (100 %) | target met; ... |`.
- HUMAN_TODO, at the end of "Advertising (part 41)", in the shape of its lines: `- **TADF-1** ...`: after TADF2 is merged
  and Meta has approved the app, run `node tools/ads/live-meta.mjs` (TADF2 builds it); it must answer every operation with
  `confirmed: false` and the points below; it spends nothing. Points, money first: the first cap (does `amount_spent` start
  again), the smallest cap, a cap as text; units of `amount_spent` and budgets when read; the 19 names of group 2;
  `destination_spec` in `POST /ads`; music added without being asked for; one space as description; a city without radius;
  whether ads of leads and calls need the Page's token; filter names at campaign and ad set level; `value` with named
  windows; `stop_time`; both lists of identityState in one request and the fields of a pending one; a test lead; `status` of
  forms; `tasks` of a newer Page; a dataset for results of leads; whether the answer of `identityState` holds the `id` of the
  business and whether a waiting request names its `page` without being asked; which user of our business needs a task at a new
  account or Page; whether 3944 is what `requestIdentity` answers for a Page we have. Whether `bid_amount` counts one click or 1,000
  impressions shows only in a running ad, which costs money: the line says that this check is a separate one. `- **TADF-2** ...`: read the changelog when Meta names an end day for v27.0.

## Done when

- `node autobuild/steps/tadf-checks.mjs docs` passes: every part is there and no line of these files was removed
- `node tools/verify.mjs --only check` and `node tools/checks/kpi-log.mjs KAD14` exit 0
- each number in the documents stands in the report of TADFS15 or in the code
- the report has the lines `Shared documents:` naming the added parts and `For the chain session:` with the gaps in the contract, the label `Message` first

## Out of scope

- Code. No full `pnpm verify` (it runs at closing).

## For the reviewer

- Check each statement about the package against its code; TADF2 will build on it without reading the code.
- Are the two owner lines clear to somebody who is not a developer?
