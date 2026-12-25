# TS7ES08c · Working while the platform is away: refused or silent

## Outcome
An ordinary request in the region reads nothing from the platform (KRG6). When the platform refuses connections, or does not answer at all, ordinary work goes on, and screens that manage platform data say soon and plainly that they are not available (Q31.66; design 2.27).

## Read
- autobuild/SPEC.md "Corrections" C16, C17, C29; docs/design/part-31.md 2.27
- packages/db/src/platform-api.ts (`poolOf`: no time limit today), the pool of the sign-in library (`authDb`), `isDbUnavailable`; packages/server/src/auth/unavailable.ts
- packages/db/test/regions/recording.ts; tools/rehearse/proxy.mjs and tools/dev/forward.mjs (HTTP only, so they cannot stand before PostgreSQL)

## Owns
- packages/server/src/limits/quota.ts (the kind of that one error)
- tools/regions/tcp-gate.mjs (new), tools/regions/test/tcp-gate.test.ts; packages/db/src/platform-api.ts (time limits), the place that makes the pool of `authDb`
- packages/server/test/regions/{no-platform-reads,platform-away}.test.ts; the places a leftover platform read is found; .env.example

## Do not change
- packages/server/test/regions/eu-statements.test.ts; packages/*/test/contract/**; packages/server/test/auth/**; packages/db/migrations/**

## Interfaces
- `tcp-gate.mjs`: `startGate({ target }) → { port, cut(), stall(), open(), close() }`, a plain TCP relay. `cut` ends open connections and refuses new ones. `stall` keeps open ones, accepts new ones and passes nothing on, as when packets vanish on the way.
- In copies mode the platform pools of a regional client process give a connection 3 s and a statement 5 s, counted in the client, since a server that is silent cannot end it; what runs out is `isDbUnavailable`, its connection is closed and not used again. The EU and a region on `platform` keep today's settings. The reading of a quota has a limit of its own since main 8a8fd3a7b (limits/quota.ts, `QUOTA_READ_LIMIT_MS`, 5 s), and its error is a plain one: for a tenant switched back to the platform it can come before the pool's, so there it must also end as `SERVICE_UNAVAILABLE`, not as `500`.
- Procedures and routes that need the platform (members and invitations, billing, domains, sign-in itself, hand-off) answer `SERVICE_UNAVAILABLE` through the existing mapping.

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES08c: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- A missing, empty or unfit variable never stops a hosted app from starting. Each new variable goes into .env.example with one sentence. No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch, each once, nothing heavy beside it, output in `.tmp/`: `pnpm test:contract packages/server/test/auth packages/server/test/regions packages/server/test/limits packages/server/test/request-path packages/db/test tools/regions/test packages/server/test/contract packages/records/test/contract packages/permissions/test/contract packages/config/test/contract packages/server-admin/test/contract packages/blocks/test/contract`, `pnpm test packages/server/test/isolation`, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0. A folder of these that is named again below needs no second run. The full `pnpm verify` is owed by batch E and proven by TS7ESVE: do not run it (this stands in place of builder rule 7). The report has the line `Full verify: owed by batch E` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then run the red command once more; when it is red again, stop and report BLOCKED
- no-platform-reads.test.ts (KRG6): from an empty process after the first request, a signed-in member's records list, get, create, update, `me.get` (also the first one ever), `config.get`, `branding.get`: 0 statements on the platform pool, 0 connections; it prints one line `KRG6 {"requests":…,"statements":0}`. Before it, one case proves that the counter counts
- platform-away.test.ts, each case with `cut` and with `stall`, the stall also on connections that were in use: those requests work at their usual speed; a table of the managing procedures gives `503`, within 5 s refused and 10 s silent (`signin.policySet`, once it has stored the policy, answers `applied: false`); a tenant at its quota gets its refusal of `records.create`, and one switched back to the platform gets `503` there; sign-out works; after `open` the managing procedures work again without a restart
- tcp-gate.test.ts: the four calls, with a PostgreSQL client and a large answer
- eu-statements.test.ts and `pnpm test packages/server/test/auth packages/server/test/regions packages/db/test/regions` exit 0; `pnpm test:contract packages/server/test/contract` exits 0

## Out of scope
The regional cron (TS7ES09); measuring over minutes (TS7ES10a).

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not the folders of the first "Done when" line, a `kpi:` command or the full `pnpm verify` (the gate runs the first two again after you, the batch's last step the third); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- Is a write to the platform that ran out of time told to the person as done, as failed, or as unknown? Can the limit end a long statement that is healthy today (an export, a sign-in with a slow mail server)?
