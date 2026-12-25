# Spec of track TPO1: connecting channels

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 2 (D3, D4, D22, D24, D26), 3, 4, 7.2, 7.3, 7.8 (life spans), 8, 9, 14 of it.** A company signs in once per network and ticks the pages, accounts and places it posts on. This track also holds the only way a request with a token leaves.

Step ids are `TPO1S01` and so on; requirement ids `Q58.101` to `Q58.114`. Migrations: 5800 to 5809. Feature keys: `posts.core` and one key per network, all off. Branch `claude/final-build-tpo1`.
Needs: TPO9, TADH.

## Where the track starts

- `main`: `connectors/oauth/*`, `connectors/store.ts`, `connectors/secret-box.ts`, `connectors/registry.ts` (`defineConnector`, fixed hosts, `OAUTH_…` environment names), kind of notice `connections.oauth.failed`. The finish of a sign-in needs the grant `config.edit.workflows`, which `customize` implies.
- With TADH: `connectors/oauth/dialects.ts` (a closed table), `connectors/types/{meta,linkedin,google,tiktok}-ads.ts`, `advertising/transport/*`. In it `closedFor` asks advertising's features; `exchange`, `cleaned`, `sendThrough`, `connectionSource` (`connected.ts`), `sendAsPage` (`page.ts`) and `pacing.ts` know nothing of advertising but the type of the platform.
- `platform.ads_pace`, `ads_pace_tenants`, `ads_holds`, `ads_alarms` (4100) each have a check with the closed list of platforms; `ads_alarms` also one of codes.
- `runSchedules` sends a tenant job only to active tenants that have the job's feature (`wouldRun`, `tenantsOf` in `packages/jobs/src/schedules.ts`; `run.ts` checks again). Work for all tenants is a part of the fleet tick (`packages/server-admin/src/fleet/tick.ts`, `FleetPartName`).
- The inbox's connection `meta_messaging` holds a Page token somebody pasted. It is no sign-in and is not offered for posting.
- If other tracks of part 41 are open on the transport, the move is this track's first step and is merged alone.

## Rules that hold for every step

- The tenant comes from the handle, the job or the host, never from an input. Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange`; records only through the record store; ids from `newId()`; times in UTC; money in minor units with a currency; conditions are JSON.
- A new tenant table: key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in `TENANT_TABLES` with the kind of design section 4, a Drizzle definition, a row factory, its line in `client-role.extras.json`. A platform table that names a tenant goes into `RESTORE_OUTSIDE` and the deletion of a tenant. The deletion locks the tenant's row first (`lockTenant`, `packages/server-admin/src/tenant-lock.ts`) and removes the rows of this track after that row. A staff transaction that writes a row naming a tenant calls `lockTenant` first; a single statement in a transaction of its own that waits for nothing else needs none. Migrations are additive and use this track's numbers only.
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

- **Q58.101 One sender.** The neutral half moves to `packages/server/src/connectors/send/`: `Call.platform` becomes a vendor key, the caller passes the features it needs. Advertising imports it from there; its tests are not changed. The move changes no behaviour. TPO1S01b then repairs what its second reading found: the seal is asked right before the token request of a send leaves, so also after a 401 (the job that renews every 30 minutes, the managers' job, `callConnector` and the intake do not ask it and go on renewing: TPO1-F8 in `FINDINGS.md`); no caller can widen the gate's policy or pass a text as a key that stops a whole vendor; posting may take only the door and the pure parts of the sender.
- **Q58.102 Pacing.** 5801 replaces the closed lists by the pattern `^[a-z][a-z0-9_]{0,39}$`, unless TADH did it first. A vendor key names an app: `meta`, `linkedin` are shared with advertising; `tiktok_social`, `google_business`, `youtube`, `x` are their own; `safety` calls of advertising keep going first.
- **Q58.103 Connectors.** `meta_social` (Login for Business, `config_id` from `POSTS_META_CONFIG_ID`), `linkedin_social`, `google_business`, each with its dialect, hosts, permissions of design 3.1 (Meta's configuration also `business_management`) and environment names. The vendors' facts: `docs/research/posts-sign-in.md`. Without the variables a network says `not_configured`; no app stops. A Google sign-in can be given for a time; Google then names its end at the code exchange, and we keep it (`refreshEnd`). Of the scopes an answer names, the three connectors keep only those they asked for.
- **Q58.104 Channels.** 5802 and `posts/channels/store.ts`. `connect({ network } or { channelId })`, `found({ connectionId })`, `set`, `add`, `pause`, `remove`, `removePreview`, `test`, `list` as design 8. `list` without `customize` answers only id, network, name, usable or not and the reason, another branch without its name unless the caller may see that unit; with it also `unfinished`, the sign-ins without a channel yet. `found` asks the network and stores nothing; `add` asks again and takes only an account in that answer. `set({ orgUnitIds, automatic, commentsWanted, rev })` is an admin's (D26). `yoursOf(caller, channel)` is the one function for `channel_not_yours`, here for all later tracks. An answer of a network is written only for the sign-in it was asked with, by one function, and never makes a channel active whose renewal was refused. Pausing and removing need `posts.core` only, not the network's own feature (against design section 8). A removed channel that is added again starts without automatic posting and without the old consent. A connection of a posting connector, or one a channel uses, is made, changed, signed in, disabled or removed through `connections.*` only with `customize`.
- **Q58.105 Reuse.** `usableConnections(tenant, network)` offers an advertising connection whose `granted` permissions cover those needed; only Meta is asked for them. Removing such a connection sets the channel to `sign_in_again` in the same change.
- **Q58.106 Sending for a channel.** `posts/transport.ts`: `sendForChannel(db, { actor, channelId, ask, features })`. The door reads the channel first and takes network, feature, switch, hosts and price from its row; it builds the request itself from the network's wire and a closed list of operations, so nobody hands one in. Then features, `post_switches`, channel active, the vendor's seal, the account (the wire's `accountOf` **and** a reader of our own must both say the channel's), hosts; then the sender. Status, switch and seal are asked again before every attempt and, right before the request to the token endpoint leaves, before every renewal that the send itself starts. The features are read by the door: `'removal'` (design section 6, `featuresForRemoval`, registered by TPO2) only for `remove` and for the `look` that goes with it, and they reach the renewal of the token too. A request with `uploadOf` is taken only for the very address this channel and target were given, on one of `uploadHosts`; the door opens the sealed addresses for `prepare` and `publish`, reads their answers and seals anew, so no caller sees an address; the box also knows the `done` it belongs to, and the hosts for uploads are a closed table of ours. When the read of a Page's token is refused, `not_sent` says why in `error`. At most 6,291,456 bytes a request; at most 5 seconds for a read and 15 for everything else. Answers `answered`, `not_sent` with a reason, or `lost`. A foreign account raises the alarm `wrong_account`.
- **Q58.107 Health.** Job `posts.channels.check` every 10 hours (written as daily at first; a lost claim would miss the 24 hours of KPO11), one chain of runs a company; each network of a shared sign-in is asked for itself, a dead sign-in turns the channels of all of them; 5803 keeps the end of a refresh token; warnings 30 and 7 days before (the 30 only for a sign-in that was longer than 30 days from the start, the 7 for each that has an end); `sign_in_again` with the notices of design 7.3, to the holders of `customize` first, at most 200 people. The check is the last of three signals: a call answered `sign_in` and a refused renewal of the token set it at once. A lost page (Meta's 190 with 492 too) turns only its channel; a page that is merely not listed counts as lost only when the account itself, asked by its id, is not found or its role is gone; a missing right is no lost page. Missing rights and throttling turn nothing. Turning a channel to `sign_in_again`, `paused` or `removed` calls the list `onChannelDown` in the same change; TPO6 puts the route of the comments there. A channel with `comments_wanted` asks for its route again each day.
- **Q58.108 Taking away.** Secrets deleted when no channel uses the connection, a signed-in one that no channel names, 7 days after its sign-in, by a job of its own; revoked at the vendor only when this tenant has no other connection there; else the answer names the place to do it by hand; for Meta and LinkedIn always, since they offer no revoke we can use.
- **Q58.109 Switches.** 5800, `platform_api.post_switch`, staff procedure `posts.switch`, permissions `posts.read`, `posts.manage`; read at most 10 seconds old, counted from the start of the read to the moment a request leaves; not readable means nothing is sent.
- **Q58.110 Ceiling of costs.** 5804, `post_cost_begin` (null: over the ceiling or none set), `post_cost_end`; staff procedure `posts.costs.set`, which names its month and is refused when that is over. Two at once never pass it together, also at the change of a month: one lock for each purpose. A lost answer keeps its booking: the figure can stand above what was spent, never below. Reads that cost are reserved too: the check, `found`, looks (X). X bills a read for each row it returns, so a read reserves its price times the most rows the request can bring (a closed table in `costs.ts`). `begin` and `end` are waited for at most 2 s each; an `end` given up leaves the reservation booked in full.
- **Q58.111 What must be gone.** 5805 `platform.post_expiries`, key `(tenant_id, what)`, with `post_expiry_put`: the put comes **before** the tenant's row is written, and a put without a row is harmless; a failed put means no row; a put keeps the earlier time, and its `rev` never repeats, also after a deletion; the sweep sets it to the earliest row left or deletes it; the part `posts` of the fleet tick, `packages/server-admin/src/posts/expire.ts`: every 10 minutes the due rows, each kind by a function registered under its name in `registerExpiryKinds()` (`comments`: TPO6, `figures`: TPO7, `renditions`: TPO2), which the staff side calls itself, one slice of at most 500 rows a call, **for every tenant that still exists, closed ones and those without the feature included**. The same functions run when a feature is taken from a tenant: the staff side calls `onFeatureOff`. The tables of a kind are `keep` or `transient` for the restore of one company; after a restore of whole databases `pnpm posts:look-everywhere` makes an entry for every company. An entry overdue for 6 hours alerts staff.
- **Q58.112 Where a sign-in comes back to.** `startOAuthFlow` gets a **key** from the server's own caller: `connections` (default) or `post_channels`; it is sealed with the state, and the finish maps it to a constant. No procedure takes it as input. Every `FinishOutcome` that is sent back and whose box was opened carries it, failures before the take included; an unknown key, a state without a key, a box that does not open and a thrown error go to `/settings/connections`; `400` and `403` stay. The address carries `oauth` and `code` only.
- **Q58.113 Screens.** Design 14.1 and 14.3: screen 1 (`/settings/post-channels` in `apps/client`: connect, what was found, a channel with its states, sign in again, remove) and the staff page `/posts` (switches, ceiling, what is configured). `posts.channels.list` answers why a channel cannot be used by the caller. Browser files `e2e/posts-channels.spec.ts`, `e2e/admin/posts.spec.ts`; scans in `e2e/a11y/posts.spec.ts` and `admin.spec.ts`. The channels page calls `posts.channels.*` only: no `posts.settings.get` and no number of held posts, which TPO2 adds. It says `?oauth=failed&code=` in words from the catalog. A save that writes into a query cache does so through `ownCache` (the app) or `sameSession` (the staff console), so that a late answer never lands with somebody else who signed in meanwhile.
- **Q58.114 Pretended networks in the app.** With `POSTS_FAKE=1`, refused in production, sign-in and sending run on TPO9's networks.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| KPO15 | money spent over the ceiling: 1,000 histories with kills, two at once, reads counted | 0 | `node tools/kpi/posts.mjs --only KPO15 --gate` |
| KPO11 | A dead sign-in: everybody named is told; planned targets sent meanwhile | within 24 h; 0 | `node tools/kpi/posts.mjs --only KPO11 --gate` |
| K1, K2 | cases 1 to 4 and the platform's half of 16a, 18 and 18b | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing at release: the feature keys are off. With the keys on: the screens named above.

## Independent review

**Fable, high** (`autobuild/COORDINATION.md` section 13; `docs/REQUIREMENTS.md` section 12), before the merge: Can a token, an address with a token, or a network's text appear in an answer, log, error or row? Can one tenant send as another through any id, wire or callback? Is the moved sender byte for byte the same for advertising? Can two calls pass the ceiling together? Does the sweep reach every tenant, and nothing but what is due?

## Frozen clauses changed

`docs/contracts/tenancy.md` and `packages/db/test/contract/platform-api.test.ts` get the new functions of `platform_api` in their lists; clause and reason go to `docs/DECISIONS.md`.

## Owns

`packages/server/src/connectors/send/**`, `packages/server/src/posts/{channels/**,transport,requests,accounts,answers,seams,upload-box,uploads,register,expiry,switches,costs,wires,jobs,limits}.ts`, `packages/server/src/posts/fake/**`, `connectors/types/{meta-social,linkedin-social,google-business}.ts`, 5800 to 5808, `posts.channels.*`; on the staff side `packages/server-admin/src/posts/**` and `packages/server-admin/src/procedures/posts.ts`, `apps/admin/src/routes/posts/**`, `apps/client/src/views/settings/post-channels.tsx`, `packages/api-contract-admin/src/posts.ts` (`posts.switch`, `posts.costs.set`), `tools/kpi/posts/{kpo11,kpo15}.mjs`. In files of others: the key of the way back in `packages/server/src/connectors/oauth/{start,callback}.ts` and `packages/server/src/routes/oauth-callback.ts`; one route in `apps/client/src/router.tsx`; one route and one menu line in `apps/admin/src/router.tsx` and `apps/admin/src/views/shell.tsx`. In lists several tracks share it adds one line, in order of the key. Read against `main` and in TPO1S01b too: `packages/server/src/connectors/oauth/refresh.ts` and `packages/server/src/advertising/transport/{connected,managed,managers}.ts` (TPO1S01b: one optional member each, for the seal), `packages/jobs/src/{registry,run}.ts` (TPO1S09d: `endsAt`), `packages/i18n/src/init.ts` (TPO1S13: `posts` in `NAMESPACES`), and as tests of others that get an entry or a case: `packages/server/test/isolation/platform-api.test.ts`, `packages/server-admin/test/trials/lock-order.test.ts`, `packages/db/test/platform/staff-roles.test.ts`, `tools/seed/platform.test.ts`, `apps/client/test/page-data-chunks.test.tsx`; the row of `gallery` in `e2e/README.md`.

## Out of scope

Posts themselves (TPO2), the consent to the automatic mode (TPO5), webhooks (TPO6), connectors of TikTok, X and YouTube (their tracks).

## Decisions taken by default

- One page may be connected in two workspaces.
- A channel without branches is open to the whole workspace; with branches only to their people (D26). Who may post follows from the record type.
- A sign-in is not proof of ownership beyond what the network says of the person.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work. The table is in the order of the run and follows `autobuild/plan.json`, after the first review of the plan.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO1S01 | The one sender: move the neutral half | build | `connectors/send/`, `moved-golden.json`, advertising's suites unchanged | Opus, high | Fable, high | Q58.101 |
| TPO1S02 | Pacing for more vendors (5801) | build | 5801, the changed clause of `ads-pace.test.ts` | Opus, high | Opus, high | Q58.102 |
| TPO1S03 | Tables of the channels and the feature keys (5802, 5803) | build | 5802, 5803, 5808, manifests, feature keys | Opus, high | Opus, high | Q58.104, Q58.107 |
| TPO1S04 | Switches, life spans and networks in the database (5800, 5805, 5806) | build | 5800, 5805, 5806 and their functions | Opus, high | Opus, high | Q58.109, Q58.111 |
| TPO1S04b | The ceiling of costs in the database (5804) | build | 5804 and its functions | Opus, high | Opus, high | Q58.110 |
| TPO1S05 | Three connectors and their dialects | build | three connectors, their golden file | Opus, high | Opus, high | Q58.103, Q58.107 |
| TPO1S14 | Where a sign-in comes back to | build | the sealed key, every outcome, old states | Opus, high | Opus, high | Q58.112 |
| TPO1S10 | Switches and the ceiling: staff procedures, and the reader | build | `posts.switch`, `posts.costs.set`, `posts.status`, 5807, the cached reader | Opus, high | Opus, high | Q58.109, Q58.110 |
| TPO1S01b | Repairs in the one sender, before posting uses it | build | the seal before a renewal, a closed policy, who may take which part, `purpose` of the hooks, five rows of `moved-golden.json` | Opus, high | Opus, high | Q58.101, Q58.106 |
| TPO1S07d | What a request is, and whose account it names | build | `networks.ts`, `requests.ts`, `accounts.ts`, `answers.ts`, seams for tests | Opus, high | Opus, high | Q58.106 |
| TPO1S07 | Sending for a channel: the door | build | `transport.ts` | Opus, high | Opus, high | Q58.106 |
| TPO1S07e | The sealed box of upload addresses | build | `upload-box.ts` | Opus, high | Opus, high | Q58.106 |
| TPO1S07b | Uploads through the door | build | `uploads.ts` | Opus, high | Opus, high | Q58.106 |
| TPO1S07c | Pretended networks in the app | integrate | `posts/fake/`, `e2e/posts-networks.ts` | Opus, high | Opus, high | Q58.114 |
| TPO1S06 | Channel store: what the network answers: found, add, test, limits | build | `channels/answer.ts`, `found`, `add`, `test`, limits | Opus, high | Opus, high | Q58.104 |
| TPO1S06c | Connecting: the sign-in of a channel, and the unfinished ones | build | `connect`, `unfinished` | Opus, high | Opus, high | Q58.104 |
| TPO1S06b | Who sees and uses a channel: list, branches, set, pause | build | `list` for two kinds of readers, `set`, `pause` | Opus, high | Opus, high | Q58.104 |
| TPO1S08 | A sign-in or a channel goes down | build | `connectors/down.ts`, `channels/down.ts`, `registerPosts` | Opus, high | Opus, high | Q58.105, Q58.107 |
| TPO1S08c | Who is told of a dead sign-in | build | two notices, and when the old one is left out | Opus, high | Opus, high | Q58.107 |
| TPO1S08b | Reuse of an advertising sign-in, removing and revoking | build | `usableConnections`, `remove`, revoking after the commit | Opus, high | Opus, high | Q58.105, Q58.108 |
| TPO1S09 | What an answer turns | build | dead token, lost page, the signal of a call | Opus, high | Opus, high | Q58.107 |
| TPO1S09d | The check every ten hours | build | the job, what is due, one chain a company, `endsAt` | Opus, high | Opus, high | Q58.107 |
| TPO1S09e | Unused sign-ins go by themselves | build | the daily job `posts.sign_ins.unused` | Opus, high | Opus, high | Q58.108 |
| TPO1S12 | What must be gone: the entry before the row | build | `withExpiry`, `EXPIRY_TABLES` and its scan, `registerExpiry`, `registerExpiryKinds` | Opus, high | Opus, high | Q58.111 |
| TPO1S12b | What must be gone: the sweep | build | the fleet part, `onFeatureOff`, closed and deleted companies, `posts:look-everywhere` | Opus, high | Opus, high | Q58.111 |
| TPO1S11 | Ceiling of costs: the reservation in the door | build | reserve and settle per attempt, two alerts | Opus, high | Opus, high | Q58.110 |
| TPO1S09b | The measure of the ceiling: KPO15, and the runner | test | the runner with a database, KPO15 | Opus, high | Opus, high | Q58.110 |
| TPO1S09c | The measure of a dead sign-in: KPO11 | test | KPO11 | Opus, high | Opus, high | Q58.107 |
| TPO1S13 | Procedures posts.channels.* | integrate | `posts.channels.*`, texts, matrix, the walk through the API | Opus, high | Opus, high | Q58.104, Q58.113 |
| TPO1S15 | Screen: channels, connect, what was found | build | screen 1, first half; browser test | Sonnet, medium | Opus, high | Q58.113 |
| TPO1S16 | Screen: a channel, its states, sign in again, remove | build | screen 1, second half; browser test, scan | Sonnet, medium | Opus, high | Q58.113 |
| TPO1S17 | Staff page: switches and ceiling | build | `/posts`; browser test, scan | Sonnet, medium | Opus, high | Q58.113 |
| TPO1S18b | Leak test of posting | test | needles, sinks, failures over every door | Opus, high | Opus, high | Q58.101, Q58.103, Q58.104, Q58.106, Q58.108, Q58.112 |
| TPO1S18 | Attack cases, repairs, and the independent review of the whole track | harden | cases 1 to 4, 16a, 18, 18b, repairs; the review of the whole branch | Opus, high | Fable, high | all |
| TPO1S19b | Second look at the last reviewer's changes | test | a verdict on the last reviewer's changes | Opus, high | none | - |
| TPO1S20 | Acceptance: the suites, once | test | full verify, K1, K2, K4, K6, KPO11, KPO15, the browser suite | Sonnet, medium | none | all |
| TPO1S21 | The documents | accept | architecture, how-to, runbook, KPI log, build report | Sonnet, medium | Opus, high | - |
