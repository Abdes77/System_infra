# Spec of track TPO2: the post

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 2, 4 to 6, 7.1, 7.2, 7.5, 7.7 (the stop), 8, 9 of it.** The heart of the part: the record, its unchangeable versions, one target per channel, and the job that publishes each exactly once.

Step ids are `TPO2S01` and so on; requirement ids `Q58.201` to `Q58.218`. Migrations: 5810 to 5819. Feature keys: `posts.core`. Branch `claude/final-build-tpo2`.
Needs: TPO1, TWS18.

## Where the track starts

- Binding by keys: `packages/server/src/binding/by-keys.ts`, used by `inbox/binding.ts` and the schedule. System store: `inbox/records.ts`. Record ids first with a `commandId`: `inbox/ingest.ts`.
- Claim, send, write: `inbox/send/job.ts` (claim 120 s, stale claims, `again`). It sends a stale claim again with the same key, which chat providers drop; **the networks of this part do not**, so that rule is not taken over (design section 6).
- Named actions: `docs/contracts/permissions.md` 1.3, 2.2, 3.11; `namedRule`; `allows(typeId, key, recordId)`.
- Files: `files/system-file.ts`, `objectStore().signDownload`; `safePicture` of TWS18 makes WebP.
- Jobs: `enqueueJob(tx, job, payload, { runAt })`, queues `interactive`, `automation`.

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

- **Q58.201 Type and binding.** `posts/binding.ts` with the fields of design 4; `posts.settings.get`, `.bind`, `.set`. `bind` also names the record type of the units, its public fields and its field "for sale". When no role holds `publish`, `bind` gives the four actions to the roles that hold `customize`, once, through the published configuration, as the server's act with the audit row `posts.roles.given` (the delegation rule `covers` would refuse it to a person). `post_settings.roles_given_at` is set in the same change as the roles and the audit row; once set, `bind` never gives again, whatever the roles hold. The giving is also written into an open draft of the configuration, else publishing that draft removes the right and nobody can give it back. The type goes into `templates/crm` with all four for the administrator role. `channels` has the seven networks as options.
- **Q58.202 Tables.** 5810 to 5816 as design 4. Triggers refuse a change of a version and a delete of an attempt under 13 months.
- **Q58.203 Saving.** `posts.save`: the version first, then the record with a fixed command id; a repeated call with the same key gives the first answer; a killed save is finished by the sweep. A version keeps the hash of its whole document.
- **Q58.204 The module's tables are the truth.** `status` and `channels` of the record are written by the system store only. A change by hand, import, workflow or API is written back and publishes nothing.
- **Q58.205 Release.** `posts.publish({ postId, sha256, channelIds })`: `allows(post, 'publish', id)`, no support sign-in or preview; every channel open to the releaser's org units, else `channel_not_yours`; `checkPost`; targets made in one change. A channel whose rules say `needs_yes` takes the release only from a signed-in member in person, never from an API key, a workflow or a script.
- **Q58.206 Limits.** `posts/limits.ts`: the numbers of design section 8 as defaults in code, a plan's or staff's value in their place; they hold in the mode `observe` too; counted from the module's rows in the transaction of the act under a lock of the tenant. Posts released by an API key count with the automatic ones: 3 a day and channel.
- **Q58.207 Exactly once.** Job `posts.send` and `posts.look`: the steps, the three ways, the looks at 1, 5, 15 and 60 minutes, the rule for retries (only `not_sent`, 429 and documented "not processed"; every other 5xx is looked for), as design section 6. `posts.answerUnsure` with the three answers.
- **Q58.208 The gate.** `mayPublish(target)`: hash, the releaser's right and org units, `by_person_only`, switch, feature, billing stage (nothing goes out in `restricted` or `shut`; what is not late goes on after payment), channel, the company's stop, limits, check with today's unit and offer; otherwise `held` with the code and a notice. **It is the only way to a call that can publish**: first sending, second step, repeat with a key, retry, *send it again*; a test finds a call without it.
- **Q58.209 Pictures.** `posts/media/`: from files, records the caller may read, knowledge pictures; `safePicture` gets the output `jpeg`; shapes of `shapesFor`, each at most 5,000,000 bytes; videos judged with `mp4box` and sent in parts, one request and one stored step each (design 7.2); signed addresses for one hour, made at sending and in no log; upload addresses sealed. Shapes are deleted 7 days after all targets are final (`renditions` of TPO1's sweep).
- **Q58.210 Fitted to the channel.** The document has one text per channel, made from the base by `fitText`; a person may write one apart. `posts.check` answers the issues per channel; `posts.kinds.list` and `posts.rules` give a screen what it needs.
- **Q58.211 Links.** `links.ts`: the company's address with the three `utm_` values and the code of the post; other hosts only when a person wrote them.
- **Q58.212 Changing and removing.** `posts.edit` where the network has one: a new version, sent, hash kept. `posts.remove({ postIds })`: first the list, then one job per target, for every target that is or may be public: `waiting`, `needs_yes`, `held` given up; `sending`, `unsure` looked for first; repeatable; `by_hand` with the address. It works without the record.
- **Q58.213 Deleting the record.** `posts.delete` refuses while a target is live (`still_published`) and names the way. A deletion by another path publishes nothing more, and the sweep lists the post as still on a channel.
- **Q58.214 Reading.** `posts.get`: rights by the record store, hidden fields taken out of version and drafts.
- **Q58.215 Sweep.** Every 15 minutes: lost jobs, stale claims, unfinished saves, late targets, `needs_yes` after 24 and 72 hours. A tenant without a channel costs one read.
- **Q58.216 Blocks and pages.** `posts` in `BlockRuntime`, `usePosts()`, the runtime's side; block types `postList`, `postEditor` with a feature key, settings, print none; pages Posts and Post with the menu item in the template; `posts.list` (50 a page, filters of screen 2) and `can` per post and channel, computed on the server. `posts.remove` is `lockExempt`. `posts.save` takes `ready`: the draft shows under *Waiting for you* of who may publish. `pnpm ai:catalogue`.
- **Q58.217 Screens.** Design 14.1 to 14.4: screen 2 (list, waiting, take back, set up), screen 3 without the AI (text, per channel, limits, pictures, publish, states, unsure, change), the staff tab *Posting*. A button nobody may use is not there; a blocked one says why. Browser files `e2e/posts-list.spec.ts`, `e2e/posts-write.spec.ts`; scans in every state.
- **Q58.218 Overview for staff.** `posts.overview({ tenantId })`: counts per state and code, no text, no figure of a network; leaves the record of a staff read.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| KPO1 | 10,000 histories per way with kills at every point, 5xx after the act and two workers: posts doubled | 0 | `node tools/kpi/posts.mjs --only KPO1 --gate` |
| KPO2 | targets with a false state after the looks; released posts forgotten | 0; 0 | `… --only KPO2 --gate` |
| KPO12 | from pressing publish to `published` on 4 channels, 2 s an answer | p95 at most 60 s | `… --only KPO12 --gate` |
| KPO17, K6 | scans of every state, both directions, 390 px; first load | 0 findings; at most 1.0 kB more | `pnpm test:a11y e2e/a11y/posts.spec.ts`, `pnpm kpi:k6` |
| K1, K2 | cases 1, 5 to 10, 14 to 14d, 18a, 20; `can` against the procedure for four roles | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing at release: the feature keys are off. With the keys on: the screens named above.

## Independent review

**Fable, high** (`autobuild/COORDINATION.md` section 13; `docs/REQUIREMENTS.md` section 12), before the merge: Find a history that puts a post on a channel twice, or that says "published" when it is not, or a call that can publish and does not pass the gate. Is there a way to publish without the action `publish`: record API, import, workflow, script, assistant, preview, support sign-in, job payload? Can a hidden field or a picture of an unreadable record leave through a version?

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/server/src/posts/{binding,store,versions,targets,release,send/**,media/**,gate,links,remove,sweep}.ts`, 5810 to 5816, `posts.{settings,kinds,rules,save,get,check,publish,edit,remove,delete,answerUnsure}`, `posts.overview` in `packages/server-admin/src/posts/overview.ts` and `packages/api-contract-admin/src/posts.ts`, `packages/blocks/src/blocks/{postList,postEditor}/**`, the member `posts` of `packages/blocks/src/hooks.ts` and of `packages/runtime`, `apps/admin/src/views/tenants/posting.tsx`, the type in `templates/crm`, the output `jpeg` in `images/safe.ts`. In lists several tracks share it adds one line, in order of the key.

## Out of scope

The AI (TPO3), planning screens and moves (TPO4), the automatic mode (TPO5), comments, figures, real networks.

## Decisions taken by default

- The same text on the same channel is refused for 24 hours.
- A post is not repeated by itself.
- At most 10 pictures or 1 video in a post, 10 channels.
- A text changed after the release takes the release back.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO2S01 | Stories first | test | 40 histories with kills, stops and 5xx, protected | Opus, high | Opus, high | Q58.203 to Q58.208 |
| TPO2S02 | Type and binding | build | binding, units, template | Opus, high | Opus, high | Q58.201 |
| TPO2S03 | The first right to publish | build | `roles_given_at`, the open draft; case 18a | Opus, high | Opus, high | Q58.201 |
| TPO2S04 | Tables | build | 5810 to 5816, manifests | Opus, high | Opus, high | Q58.202 |
| TPO2S05 | Saving and versions | build | `posts.save`, hash, killed save | Opus, high | Opus, high | Q58.203 |
| TPO2S06 | The truth | build | written back; deleting; case 7 | Opus, high | Opus, high | Q58.204, Q58.214 |
| TPO2S07 | Release, targets, limits | build | `posts.publish`, org units, counting | Opus, high | Opus, high | Q58.205, Q58.206 |
| TPO2S08 | The gate and sending | build | `mayPublish`, `posts.send`, claims | Opus, high | Opus, high | Q58.207, Q58.208 |
| TPO2S09 | Finding out | build | `posts.look`, three ways, `answerUnsure` | Opus, high | Opus, high | Q58.207 |
| TPO2S10 | Pictures: sources and JPEG | build | files, records, knowledge pictures | Opus, high | Opus, high | Q58.209 |
| TPO2S11 | Pictures: shapes and addresses | build | sizes, signed addresses, deleting shapes | Opus, high | Opus, high | Q58.209 |
| TPO2S12 | Videos | build | `mp4box`, parts, sealed upload addresses | Opus, high | Opus, high | Q58.209 |
| TPO2S13 | Channel texts, links, reading | build | `check`, `rules`, `links.ts`, hidden fields | Opus, high | Opus, high | Q58.210, Q58.211, Q58.213 |
| TPO2S14 | Changing | build | `posts.edit` | Sonnet, medium | Opus, high | Q58.212 |
| TPO2S15 | Removing | build | `posts.remove`, all states | Opus, high | Opus, high | Q58.212, Q58.214 |
| TPO2S16 | Sweep and overview | build | 15 minutes, 24 and 72 hours, staff | Sonnet, medium | Opus, high | Q58.215, Q58.218 |
| TPO2S17 | Blocks, hook, pages | build | `usePosts`, `posts.list`, `can`, template pages | Opus, high | Opus, high | Q58.216 |
| TPO2S18 | Screen: posts, waiting, set up | build | `postList`, empty states, first day | Sonnet, medium | Opus, high | Q58.216, Q58.217 |
| TPO2S19 | Screen: writing by hand | build | `postEditor`: text, per channel, limits, problems | Opus, high | Opus, high | Q58.217 |
| TPO2S20 | Screen: pictures and preview | build | choosing, cutting, alternative text | Sonnet, medium | Opus, high | Q58.217 |
| TPO2S21 | Screen: publish, states, unsure, take back | build | one line per channel, questions | Opus, high | Opus, high | Q58.217 |
| TPO2S22 | Staff tab, scans, phone | build | *Posting*, KPO17, K6 | Sonnet, medium | Opus, high | Q58.217 |
| TPO2S23 | Measuring | test | KPO1, KPO2, KPO12, two planted faults | Opus, high | Opus, high | Q58.207, Q58.208 |
| TPO2S24 | Attack cases | test | those of the table | Opus, high | Opus, high | all |
| TPO2S25 | Independent review | review | the questions above | Opus, high | Fable, high | all |
| TPO2S26 | Acceptance | accept | suites, K1, K2, documents, UI lines | Sonnet, medium | Opus, high | all |
