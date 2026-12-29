# Spec of track TPO4: planning ahead

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 5, 6, 7.6, 10, 14 of it.** A released post can wait for its time.

Step ids are `TPO4S01` and so on; requirement ids `Q58.401` to `Q58.407`. Migrations: 5830 to 5834 (none expected). Feature keys: `posts.planning`. Branch `claude/final-build-tpo4`.
Needs: TPO2.

## Where the track starts

- `post_items.publish_at`, the state `planned`, the sweep and `runAt` exist from TPO2. The calendar block draws any record type with a date field.
- `rules.planAhead` says where it is allowed (not on LinkedIn, design 3.2).

## Rules that hold for every step

- The tenant comes from the handle, the job or the host, never from an input. Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange`; records only through the record store; ids from `newId()`; times in UTC; money in minor units with a currency; conditions are JSON.
- A new tenant table: key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in `TENANT_TABLES` with the kind of design section 4, a Drizzle definition, a row factory, its line in `client-role.extras.json`. A platform table that names a tenant goes into `RESTORE_OUTSIDE` and the deletion of a tenant. Migrations are additive and use this track's numbers only.
- A job may be killed at any point and may run twice; it ends within 20 seconds and goes on in slices; it has its isolation case. No transaction is open while a network is called.
- What strangers and networks send never appears in an event, audit row, notice, error or log: only our own ids and codes.
- No industry word and no CRM word in code or keys (`no-crm-code`); built-in text from the catalog; new feature keys start off; every procedure names its key and gets its row in the permission matrix (K2) and in the assistant's list when part 46 is merged.
- **Screens** (`docs/REQUIREMENTS.md` section 23, order 79; rule 16 of `autobuild/RULES.md` no longer applies): a track builds the screens its requirements name, from design section 14 and the parts of `autobuild/designs/vanyre/`, with loading, empty, error, locked and not-connected states, at 360 px, by keyboard, with `start`/`end`, texts from the catalog, a browser test and a scan in both directions. Rights come from the server's `can`. The shell, the navigation and the tokens are never changed here: design 14.5. A track that names none has none.
- Data with a legal life span: the hour is in every query, not only in the clean-up (design D24). Limits are those of `posts/limits.ts` and hold without a value (design section 8), never `checkQuota`.
- Staff-only code only in `server-admin` and `api-contract-admin`.
- Nothing is sent to a real network. Every proof runs on the pretended networks of `@erp/posts`; the live tool is written, not run (`docs/HUMAN_TODO.md` 12.TPO-8).
- Before writing a piece that is not of this product, look for a maintained package under an allowed licence. Fix the code, never weaken a test.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track; `pg_ctlcluster 16 main start` before a database command.

## Requirements

- **Q58.401 Planning.** `posts.plan({ postId, at, sha256 })`, `unplan`, `move({ postId, at, rev })`; between 5 minutes and 90 days ahead; action `publish`. `unplan` and `move` are refused with `channel_not_yours` when a waiting target stands on a channel outside the caller's units.
- **Q58.402 Zones.** The company's zone; a time that does not exist or exists twice is asked back with the two meanings; stored in UTC.
- **Q58.403 Starting on time.** `posts.send` with `runAt`; a moved or taken-back plan makes the old job do nothing (compared by `rev`); at its time the target passes the gate of TPO2 like any other. The sweep finds a lost job.
- **Q58.404 Channels that cannot wait.** LinkedIn until 12.TPO-3: the target becomes `needs_yes` at the time, with a notice 30 minutes before; never published by itself.
- **Q58.405 Calendar.** `posts.calendar({ from, to })`: what the caller may read, with state per channel, at most 500 posts; warnings for two posts on a channel within 30 minutes.
- **Q58.406 Late.** What goes out by itself: 6 hours after its time `held`, `too_late`. What waits for a press: after 24 hours the press must confirm that it is late, after 72 hours `lapsed`.
- **Q58.407 Screens.** Screen 4, block `postCalendar`: month, week, agenda, drag and move dialog of the calendar block, fed by `posts.calendar` and `posts.move`; a press on a day starts a post; the zone; what waits for a press. The panel *Later* of `postEditor`. Browser file `e2e/posts-calendar.spec.ts`, scans, keyboard. The tab *Calendar* in `templates/crm/objects/pages.json`.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| KPO9 | 5,000 tenants, 20,000 targets due in one hour: start after the time; `records.list` beside it; bytes at first load | p95 at most 5 min; at most 1.05 times; 0 | `node tools/kpi/posts.mjs --only KPO9 --gate` |
| K1, K2 | cases 1, 9, 14d | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing at release: the feature keys are off. With the keys on: the screens named above.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/blocks/src/blocks/postCalendar/**`, `packages/blocks/src/blocks/postEditor/panels/later/**`, `packages/server/src/posts/plan/**`, `posts.{plan,unplan,move,calendar}`, `tools/kpi/posts/kpo9.mjs`. In lists several tracks share it adds one line, in order of the key.

## Out of scope

A suggested best time, the plans of the automatic mode.

## Decisions taken by default

- Weekends are allowed.
- A plan is not shifted by itself when a channel is paused: it is held.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO4S01 | Planning and moving | build | procedures, races of move and start | Opus, high | Opus, high | Q58.401, Q58.403 |
| TPO4S02 | Zones | build | clock changes in 12 zones | Sonnet, medium | Opus, high | Q58.402 |
| TPO4S03 | Channels that cannot wait | build | `needs_yes` at the time | Opus, high | Opus, high | Q58.404 |
| TPO4S04 | Calendar | build | rights, warnings | Sonnet, medium | Opus, high | Q58.405 |
| TPO4S05 | Late and lost | build | sweep, `too_late` | Sonnet, medium | Opus, high | Q58.403, Q58.406 |
| TPO4S06 | Screen: later | build | the panel, two meanings of a time | Sonnet, medium | Opus, high | Q58.407 |
| TPO4S07 | Screen: calendar | build | `postCalendar`, moving by keyboard, phone | Opus, high | Opus, high | Q58.407 |
| TPO4S08 | Measuring | test | KPO9 | Opus, high | Opus, high | the KPIs |
| TPO4S09 | Acceptance | accept | attack cases, documents | Sonnet, medium | Opus, high | all |
