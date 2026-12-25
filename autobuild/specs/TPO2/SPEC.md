# Spec of track TPO2: the post

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 2, 4 to 6, 7.1, 7.2, 7.5, 7.7 (the stop), 8, 9, 14 of it.** The heart of the part: the record, its unchangeable versions, one target per channel, and the job that publishes each exactly once.

Step ids are `TPO2S01` and so on; requirement ids `Q58.201` to `Q58.224`. Migrations: 5810 to 5819. Feature keys: `posts.core`. Branch `claude/final-build-tpo2`.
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
- **Q58.202 Tables.** 5810 to 5816 as design 4, `asked_by` and `asked_at` in 5811 included. Triggers refuse a change of a version and a delete of an attempt under 13 months.
- **Q58.203 Saving.** `posts.save`: the version first, then the record with a fixed command id; a repeated call with the same key gives the first answer; a killed save is finished by the sweep. A version keeps the hash of its whole document.
- **Q58.204 The module's tables are the truth.** `status` and `channels` of the record are written by the system store only. A change by hand, import, workflow or API is written back and publishes nothing.
- **Q58.205 Release.** `posts.publish({ postId, sha256, channelIds })`: `allows(post, 'publish', id)`, no support sign-in or preview; every channel open to the releaser's org units, else `channel_not_yours`; `checkPost`; targets made in one change. A channel whose rules say `needs_yes` takes the release only from a signed-in member in person, never from an API key, a workflow or a script.
- **Q58.206 Limits.** `posts/limits.ts`: the numbers of design section 8 as defaults in code, a plan's or staff's value in their place; they hold in the mode `observe` too; counted from the module's rows in the transaction of the act under a lock of the tenant. Posts released by an API key count with the automatic ones: 3 a day and channel.
- **Q58.207 Exactly once.** Job `posts.send` and `posts.look`: the steps, the three ways, the looks at 1, 5, 15 and 60 minutes, the rule for retries (only `not_sent`, 429 and documented "not processed"; every other 5xx is looked for), as design section 6. `posts.answerUnsure` with the three answers, only for a target on a channel of the caller's units (`channel_not_yours`).
- **Q58.208 The gate.** `mayPublish(target)`: hash, the releaser's right and org units, `by_person_only`, switch, feature, billing stage (nothing goes out in `restricted` or `shut`; what is not late goes on after payment), channel, the company's stop, limits, check with today's unit and offer; otherwise `held` with the code and a notice. **It is the only way to a call that can publish**: first sending, second step, repeat with a key, retry, *send it again*; a test finds a call without it.
- **Q58.209 Pictures.** `posts/media/`: from files, records the caller may read, knowledge pictures; `safePicture` gets the output `jpeg`; shapes of `shapesFor`, each at most 5,000,000 bytes; videos judged with `mp4box` and sent in parts, one request and one stored step each (design 7.2); signed addresses for one hour, made at sending and in no log; upload addresses sealed. Shapes are deleted 7 days after all targets are final (`renditions` of TPO1's sweep).
- **Q58.210 Fitted to the channel.** The document has one text per channel, made from the base by `fitText`; a person may write one apart. `posts.check` answers the issues per channel; `posts.kinds.list` and `posts.rules` give a screen what it needs.
- **Q58.211 Links.** `links.ts`: the company's address with the three `utm_` values and the code of the post; other hosts only when a person wrote them.
- **Q58.212 Changing and removing.** `posts.edit` where the network has one: a new version, sent, hash kept. `posts.remove({ postIds })`: first the list, then one job per target, for every target that is or may be public: `waiting`, `needs_yes`, `held` given up; `sending`, `unsure` looked for first; repeatable; `by_hand` with the address. It works without the record.
- **Q58.213 Deleting the record.** `posts.delete` refuses while a target is live (`still_published`) and names the way. A deletion by another path publishes nothing more, and the sweep lists the post as still on a channel.
- **Q58.214 Reading.** `posts.get`: rights by the record store, hidden fields taken out of version and drafts.
- **Q58.215 Sweep.** Every 15 minutes: lost jobs, stale claims, unfinished saves, late targets, `needs_yes` after 24 and 72 hours. A tenant without a channel costs one read.
- **Q58.216 Blocks and pages.** `posts` in `BlockRuntime`, `usePosts()`, the runtime's side; block types `postList`, `postEditor` with a feature key, settings, print none; pages Posts and Post with the menu item in the template; `posts.list` (50 a page, filters of screen 2; `not_bound` with `can.bind` and at most three admins before the type exists). `posts.remove` is `lockExempt`. The pages stand in `templates/crm/objects/pages.json` with the tab *Posts* only; TPO4, TPO5, TPO6 and TPO7 add their one tab each. `pnpm ai:catalogue`.
- **Q58.217 Screens.** Design 14.1 to 14.4: screen 2 (list, waiting, take back, set up), screen 3 without the AI (text, per channel, limits, pictures, publish, states, unsure, change), the staff tab *Posting*. A button nobody may use is not there; a blocked one says why. Browser files `e2e/posts-list.spec.ts`, `e2e/posts-write.spec.ts`; scans in every state. *Ask for the release* for who may not publish; the number of held posts on the page of the channels.
- **Q58.218 Overview for staff.** `posts.overview({ tenantId })`: counts per state and code, no text, no figure of a network; leaves the record of a staff read.
- **Q58.219 Asking for the release.** `posts.save({ asksRelease })` sets `asked_by`, `asked_at`; **the state stays `draft`**. The draft shows under *Waiting for you* of who may publish. A change of the text by whomever and a release clear both. It starts nothing.
- **Q58.220 What a person may do now.** `posts/can.ts`: `can` is right, billing stage and kind of session together, with `blocked: 'stage' | 'support' | null` (design 14.1), per post, per channel and per target (`remove`, `move`, `answerUnsure`: units of the channel). In `restricted` only `stop` and `remove` stay. `posts.get` and `posts.list` answer `publishers`, at most three names, to who cannot publish. **A test runs every procedure of the part over role, stage and kind of session and compares the answer with `can`**; later tracks add their procedures to its list.
- **Q58.221 Taking back when unpaid.** `featuresForRemoval(tenantId)`: the tenant's features before the read-only policy (`applyReadOnly`), used by `posts.remove`, and by `posts.look` only when it looks for a removal, for the sender and the renewal of the token; nowhere else (a test finds other callers). Tested with `readonly_features: []` and an expired token.
- **Q58.222 After payment.** `posts.sweep` puts `held` targets with the code `stage` back to `waiting` when the stage allows changes again; they pass the gate, late ones become `too_late`. Not after a stop: automatic ones made before it or while it holds, and those with `by_person_only`, stay `held`.
- **Q58.223 Tabs without a use.** The `tabs` block hides a tab when it holds blocks and the features of all of them are off; the first tab left is open, also when the address names a hidden one; with none left the block draws nothing. A tab without blocks and the builder stay as they are.
- **Q58.224 What will happen first.** `posts.removePreview` (`read`): per target `delete`, `give_up`, `look_first`, `by_hand` with the address, or `not_yours`. `posts.remove` takes the targets of the caller's units and is refused with `channel_not_yours` when none is left. `posts.channels.removePreview` and the card of a channel get the number of planned posts that are held.

- **Q58.208a After a person's *send it again* (found by TPO12, 25 December 2026; it narrows design part 58 section 6).** The first sending may still appear late, so the sender looks before EVERY try, not only the first, and stops when the look cannot be read or shows a post of ours. A refusal, a 429 or a 401 of the second sending, and the end of its tries, leave the target `unsure`, never `refused` or `waiting`. Histories to take over: `packages/posts-wire-google/test/caller.test.ts`, `[send again]`.

> Read first: the six rules for the caller in `docs/DECISIONS.md`, lines "TPO10S08c: for TPO2" (branch `claude/final-build-tpo10-f` until TPO10 is in `main`). They replace parts of TPO9S04's lines.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| KPO1 | 10,000 histories per way with kills at every point, 5xx after the act and two workers: posts doubled | 0 | `node tools/kpi/posts.mjs --only KPO1 --gate` |
| KPO2 | targets with a false state after the looks; released posts forgotten | 0; 0 | `… --only KPO2 --gate` |
| KPO12 | from pressing publish to `published` on 4 channels, 2 s an answer | p95 at most 60 s | `… --only KPO12 --gate` |
| KPO17, K6 | scans of every state, both directions, 390 px; first load | 0 findings; at most 1.0 kB more | `pnpm test:a11y e2e/a11y/posts.spec.ts`, `pnpm kpi:k6` |
| K1, K2 | cases 1, 5 to 10, 14 to 14f, 18a, 20; `can` and `blocked` against every procedure, over role, stage and kind of session | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing at release: the feature keys are off. With the keys on: the screens named above.

## Independent review

**Fable, high** (`autobuild/COORDINATION.md` section 13; `docs/REQUIREMENTS.md` section 12), before the merge: Find a history that puts a post on a channel twice, or that says "published" when it is not, or a call that can publish and does not pass the gate. Is there a way to publish without the action `publish`: record API, import, workflow, script, assistant, preview, support sign-in, job payload? Can a hidden field or a picture of an unreadable record leave through a version? Can anything but a removal get the features from before the read-only policy? Can somebody take back, answer or move on another branch's channel?

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/server/src/posts/{binding,store,versions,targets,release,send/**,media/**,gate,links,remove,sweep}.ts`, 5810 to 5816, `posts/can.ts`, `posts.{settings,kinds,rules,list,save,get,check,publish,edit,remove,removePreview,delete,answerUnsure}`, `posts.overview` in `packages/server-admin/src/posts/overview.ts` and `packages/api-contract-admin/src/posts.ts`, `packages/blocks/src/blocks/{postList,postEditor}/**`, the member `posts` of `packages/blocks/src/hooks.ts` and of `packages/runtime`, `apps/admin/src/views/tenants/posting.tsx`, the type in `templates/crm`, the two pages in its `objects/pages.json`, `packages/blocks/src/blocks/tabs/Component.tsx` (hidden tabs), the output `jpeg` in `images/safe.ts`. In lists several tracks share it adds one line, in order of the key.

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
| TPO2S05 | Saving and versions | build | `posts.save`, hash, killed save | Opus, high | Opus, high | Q58.203, Q58.219 |
| TPO2S06 | The truth | build | written back; deleting; case 7 | Opus, high | Opus, high | Q58.204, Q58.214 |
| TPO2S07 | Release, targets, limits | build | `posts.publish`, org units, counting | Opus, high | Opus, high | Q58.205, Q58.206 |
| TPO2S08 | The gate and sending | build | `mayPublish`, `posts.send`, claims | Opus, high | Opus, high | Q58.207, Q58.208 |
| TPO2S09 | Finding out | build | `posts.look`, three ways, `answerUnsure` | Opus, high | Opus, high | Q58.207 |
| TPO2S10 | Pictures: sources and JPEG | build | files, records, knowledge pictures | Opus, high | Opus, high | Q58.209 |
| TPO2S11 | Pictures: shapes and addresses | build | sizes, signed addresses, deleting shapes | Opus, high | Opus, high | Q58.209 |
| TPO2S12 | Videos | build | `mp4box`, parts, sealed upload addresses | Opus, high | Opus, high | Q58.209 |
| TPO2S13 | Channel texts, links, reading | build | `check`, `rules`, `links.ts`, hidden fields | Opus, high | Opus, high | Q58.210, Q58.211, Q58.213 |
| TPO2S14 | Changing | build | `posts.edit` | Sonnet, medium | Opus, high | Q58.212 |
| TPO2S15 | Removing | build | `posts.remove`, preview, all states, units, unpaid | Opus, high | Opus, high | Q58.212, Q58.214, Q58.221, Q58.224 |
| TPO2S16 | Sweep and overview | build | 15 minutes, 24 and 72 hours, after payment, staff | Opus, high | Opus, high | Q58.215, Q58.218, Q58.222 |
| TPO2S17 | The list and what a person may do | build | `posts.list`, `not_bound`, `can`, `blocked`, `publishers`, the test against the procedures | Opus, high | Opus, high | Q58.216, Q58.220 |
| TPO2S18 | Blocks, hook, pages | build | `usePosts`, block types, template pages, hidden tabs | Opus, high | Opus, high | Q58.216, Q58.223 |
| TPO2S19 | Screen: posts, waiting, set up | build | `postList`, empty states, first day | Sonnet, medium | Opus, high | Q58.216, Q58.217, Q58.219 |
| TPO2S20 | Screen: writing by hand | build | `postEditor`: text, per channel, limits, problems | Opus, high | Opus, high | Q58.217 |
| TPO2S21 | Screen: pictures and preview | build | choosing, cutting, alternative text | Sonnet, medium | Opus, high | Q58.217 |
| TPO2S22 | Screen: publish, states, unsure, take back | build | one line per channel, questions | Opus, high | Opus, high | Q58.217 |
| TPO2S23 | Staff tab and held posts at the channels | build | *Posting* in `apps/admin`; the number on screen 1 | Sonnet, medium | Opus, high | Q58.217, Q58.218, Q58.224 |
| TPO2S24 | Scans, phone, first load | test | every state, both directions, 390 px; KPO17, K6 | Sonnet, medium | Opus, high | Q58.217 |
| TPO2S25 | Measuring | test | KPO1, KPO2, KPO12, two planted faults | Opus, high | Opus, high | Q58.207, Q58.208 |
| TPO2S26 | Attack cases | test | those of the table | Opus, high | Opus, high | all |
| TPO2S27 | Independent review | review | the questions above | Opus, high | Fable, high | all |
| TPO2S28 | Acceptance | accept | suites, K1, K2, documents, UI lines | Sonnet, medium | Opus, high | all |
