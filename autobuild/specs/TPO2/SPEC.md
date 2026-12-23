# Spec of track TPO2: the post

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 2, 4 to 6, 7.1, 7.2, 7.5, 8, 9 of it.** The heart of the part: the record, its unchangeable versions, one target per channel, and the job that publishes each exactly once.

Step ids are `TPO2S01` and so on; requirement ids `Q58.201` to `Q58.213`. Migrations: 5810 to 5819. Feature keys: `posts.core`. Branch `claude/final-build-tpo2`.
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
- No screen is built (`docs/REQUIREMENTS.md` section 23): lines for `autobuild/UI_DEFERRED.md` from design section 14.
- Nothing is sent to a real network. Every proof runs on the pretended networks of `@erp/posts`; the live tool is written, not run (`docs/HUMAN_TODO.md` 12.TPO-8).
- Before writing a piece that is not of this product, look for a maintained package under an allowed licence. Fix the code, never weaken a test.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track; `pg_ctlcluster 16 main start` before a database command.

## Requirements

- **Q58.201 Type and binding.** `posts/binding.ts` with the fields of design 4; `posts.settings.get`, `.bind`, `.set`; warnings, among them `no_role_may_publish`. The type and the four named actions go into `templates/crm` (administrator role: all four; others none).
- **Q58.202 Tables.** 5810 to 5816 as design 4. Triggers refuse a change of a version and a delete of an attempt under 13 months.
- **Q58.203 Saving.** `posts.save`: the version first, then the record with a fixed command id; a repeated call with the same key gives the first answer; a killed save is finished by the sweep. A version keeps the hash of its whole document.
- **Q58.204 The module's tables are the truth.** `status` and `channels` of the record are written by the system store only. A change by hand, import, workflow or API is written back and publishes nothing.
- **Q58.205 Release.** `posts.publish({ postId, sha256, channelIds })`: `allows(post, 'publish', id)`, signed-in member or an API key whose role holds it, no support sign-in or preview; `checkPost`; targets made in one change. `needs_yes` targets wait for `posts.publish` by a person.
- **Q58.206 Exactly once.** Job `posts.send` and `posts.look`: the five steps, the three ways, the looks at 1, 5, 15 and 60 minutes, the retry rules, as design section 6. `posts.answerUnsure` with the three answers.
- **Q58.207 Checked again before sending.** Hash, right of the releaser, switch, feature, channel, check with today's unit and offer; otherwise `held` with the code and a notice.
- **Q58.208 Pictures.** `posts/media/`: from files, records the caller may read, knowledge pictures; `safePicture` gets the output `jpeg`; shapes of `shapesFor`; videos judged with `mp4box`; signed addresses for one hour, made at sending and in no log.
- **Q58.209 Fitted to the channel.** The document has one text per channel, made from the base by `fitText`; a person may write one apart. `posts.check` answers the issues per channel; `posts.kinds.list` and `posts.rules` give a screen what it needs.
- **Q58.210 Links.** `links.ts`: the company's address with the three `utm_` values and the code of the post; other hosts only when a person wrote them.
- **Q58.211 Changing and removing.** `posts.edit` where the network has one: a new version, sent, hash kept. `posts.remove({ postIds })`: first the list, then one job per target; repeatable; `by_hand` with the address.
- **Q58.212 Reading.** `posts.get`: rights by the record store, hidden fields taken out of version and drafts.
- **Q58.213 Sweep.** Every 15 minutes: lost jobs, stale claims, unfinished saves, late targets. A tenant without a channel costs one read.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| KPO1 | 10,000 histories per way with kills at every point and two workers: posts doubled | 0 | `node tools/kpi/posts.mjs --only KPO1 --gate` |
| KPO2 | targets with a false state after the looks; released posts forgotten | 0; 0 | `… --only KPO2 --gate` |
| KPO12 | from pressing publish to `published` on 4 channels, 2 s an answer | p95 at most 60 s | `… --only KPO12 --gate` |
| K1, K2 | cases 1, 5 to 10, 14, 14a | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing at release: the feature keys are off.

## Independent review

**Fable, high** (`autobuild/COORDINATION.md` section 13; `docs/REQUIREMENTS.md` section 12), before the merge: Find a history that puts a post on a channel twice, or that says "published" when it is not. Is there a way to publish without the action `publish`: record API, import, workflow, script, assistant, preview, support sign-in, job payload? Can a hidden field or a picture of an unreadable record leave through a version?

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/server/src/posts/{binding,store,versions,targets,release,send/**,media/**,links,remove,sweep}.ts`, 5810 to 5816, `posts.{settings,kinds,rules,save,get,check,publish,edit,remove,answerUnsure}`, the type in `templates/crm`, the output `jpeg` in `images/safe.ts`. In lists several tracks share it adds one line, in order of the key.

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
| TPO2S01 | Stories first | test | 40 histories with kills, protected | Opus, high | Opus, high | Q58.203 to Q58.207 |
| TPO2S02 | Type and binding | build | binding, template, named actions | Opus, high | Opus, high | Q58.201 |
| TPO2S03 | Tables | build | 5810 to 5816, manifests | Opus, high | Opus, high | Q58.202 |
| TPO2S04 | Saving and versions | build | `posts.save`, hash, killed save | Opus, high | Opus, high | Q58.203 |
| TPO2S05 | The truth | build | written back; case 7 | Opus, high | Opus, high | Q58.204 |
| TPO2S06 | Release and targets | build | `posts.publish`, states | Opus, high | Opus, high | Q58.205 |
| TPO2S07 | Sending | build | `posts.send`, claims, five steps | Opus, high | Opus, high | Q58.206 |
| TPO2S08 | Finding out | build | `posts.look`, three ways, `answerUnsure` | Opus, high | Opus, high | Q58.206 |
| TPO2S09 | Checked again | build | step 1 of section 6, notices | Opus, high | Opus, high | Q58.207 |
| TPO2S10 | Pictures | build | sources, JPEG, shapes, addresses | Opus, high | Opus, high | Q58.208 |
| TPO2S11 | Videos | build | `mp4box`, refusals | Sonnet, medium | Opus, high | Q58.208 |
| TPO2S12 | Channel texts, links, reading | build | `check`, `rules`, `links.ts`, hidden fields | Sonnet, medium | Opus, high | Q58.209, Q58.210, Q58.212 |
| TPO2S13 | Changing and removing | build | `edit`, `remove` | Opus, high | Opus, high | Q58.211 |
| TPO2S14 | Sweep | build | the 15 minutes | Sonnet, medium | Opus, high | Q58.213 |
| TPO2S15 | Measuring | test | KPO1, KPO2, KPO12, two planted faults | Opus, high | Opus, high | Q58.206 |
| TPO2S16 | Attack cases and independent review | review | the questions above | Opus, high | Fable, high | all |
| TPO2S17 | Acceptance | accept | suites, K1, K2, documents, UI lines | Sonnet, medium | Opus, high | all |
