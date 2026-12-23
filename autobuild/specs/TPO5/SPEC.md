# Spec of track TPO5: the automatic mode

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 2 (D12 to D14), 3.2, 7.7, 8, 9, 14; `docs/design/part-44.md` 5.1, 5.2, 7.1, 7.2; `docs/design/part-43.md` 5.5 of it.** Nothing waits for a person, except where a network demands one. So the limits and the stop are the only brakes and are proven alone.

Step ids are `TPO5S01` and so on; requirement ids `Q58.501` to `Q58.513`. Migrations: 5835 to 5844. Feature keys: `posts.automatic`. Branch `claude/final-build-tpo5`.
Needs: TPO3, TPO4, TSI1, TAB3.

## Where the track starts

- `defineAutomation`, `mayAct` (`packages/automations`); `registerAutomation`, `withVersion`, `PickedVersion.mayAct` (TSI1); staff's limits by `policyOf` (TAB3). `noteRun` goes into the automation's own transaction.
- `slotsBetween` (TPO9), `posts.write` (TPO3), planning (TPO4), consent columns of `post_channels` (TPO1).
- While staff's list for the automation is not complete, part 44 lets only the version in use act: automatic mode works with version 1.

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

- **Q58.501 Plans.** 5835, `posts.auto.plans.list|save|remove`, `.preview` (the next slots and, on wish, one example), `.start`, `.slots`. **`plans.list` and `slots` answer who holds `automate` or `publish`; everything that writes, and `preview`, needs `automate`.** `posts.auto.leaveOut({ planId, slotAt, rev })`: the slot becomes `skipped` with `left_out`, refused once a target is `sending`. Doc checked: 1 to 14 a week and at most 14 over all plans of the company, 1 to 10 kinds with `automatic: true`, channels with consent, a language with word lists. `save` and `start` refuse a channel outside the member's units with `channel_not_yours`. `pictureWords`: words for AI pictures a person stored, with who and when.
- **Q58.502 Entries and sources.** A plan holds entries: offers and dates a person put in, each with an end and his name. A kind with a required amount, percentage or date is accepted only when each such ask has a field of a record (`from`) or an entry; read again at writing and in the gate. Figures, prices and dates need besides a fresh source: that record, that entry, a `byPerson` fact, or a fact of the company's own website with `takenAt` within 30 days. `review` only from a `byPerson` fact.
- **Q58.503 Consent.** `posts.auto.consent({ channelId, textRev, given })`; `given: false` holds that channel's automatic targets in the same change. Per channel, sentence and revision stored with person and time; by a signed-in member with `automate` whose units the channel allows, else `channel_not_yours`; support sign-in, API key, workflow, assistant without a pressed button: refused. A changed sentence asks again.
- **Q58.504 Slots.** 5836, made 72 hours ahead; the key makes it once; spread over 15 minutes by the tenant's id.
- **Q58.505 Choosing.** Kind and subject by code (design 7.7, 2). Nothing to say: `skipped` with the code, no post.
- **Q58.506 Writing and waiting.** `posts.write` with its version, `checkPost`, then `planned`, visible `look_hours` before its time (24). A person can change it (then it is his), take it out or stop. A picture made by the AI only from the plan's `pictureWords`, through the check of TPO13, never from words of the writer. The company's own picture comes from `fittingPicture` of TPO3; a channel that needs one and gets none is left out of the slot, with its code.
- **Q58.507 Limits.** The two automations registered with the limits of design 7.7. `mayAct` is asked inside TPO2's gate, so before every call that can publish. Facts of `never` limits come from the plan, slot and stop read at the start. Fixed: 3 a day and channel (with API keys' posts), 14 a week over all plans; staff's own lower values are two codes of their own, because a staff limit without a value refuses nothing (`limits.ts`, `judge`). A refusal leaves nothing sent.
- **Q58.508 Networks that want a person.** LinkedIn, TikTok: `needs_yes`, a notice to who holds `publish`, late after 24 hours, `lapsed` after 72.
- **Q58.509 The stop.** `posts.auto.stop`: one transaction, all automatic targets not yet `sending` become `held`, and those in `sending` or `unsure` get `by_person_only`: still looked for, never sent again, no second step, no retry without a person's press; works with the feature off and for a tenant in the stage `restricted` (`lockExempt`). Starting again does not send what was held.
- **Q58.510 Taking back.** `posts.remove({ automaticSince })`: number and list first, then one job per target, also for those `waiting`, `sending` and `unsure` (looked for first). `posts.removePreview` takes the same input; targets on channels outside the caller's units are listed as `not_yours` and left.
- **Q58.511 Record.** Per automatic post: plan, slot, kind, version label, facts, limits' revision, targets, who took it back. `posts.auto.slots` shows it.
- **Q58.512 Told.** A message a week with what is coming; at once when three slots in a row were skipped or a channel is lost.
- **Q58.513 Screens.** Screen 5, block `postPlans`: one card (on or off, how often, what it did, the stop as the first control without a question), what is coming, what was left out, set up with entries and an example, consent per channel with the sentence in full, take back. The stop is asked apart from the plan, so that it works when the rest does not load. Browser file `e2e/posts-automatic.spec.ts`, scans. The card has the part `postPlans/figures`, empty without `posts.results`; **whichever of TPO5 and TPO7 merges second fills it.** The tab *Automatic* in `templates/crm/objects/pages.json`. In `restricted` only the stop and taking back are live. **The stop also stands above the list of posts (`postList`, feature `posts.core`) when automatic posting is on and the tab is not there**: a read-only policy or staff may have taken `posts.automatic`; tested with `readonly_features: []`.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| KPO6 | automatic posts sent after the stop beside those under way (1,000 histories; stops during `sending`, `unsure`, between two steps, after 429); time to the last; over a limit, without plan values and with several plans | 0; at most 20 s; 0 | `node tools/kpi/posts.mjs --only KPO6 --gate` |
| K1, K2 | cases 1, 14 to 14e, 15 | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing at release: the feature keys are off. With the keys on: the screens named above.

## Independent review

**Fable, high** (`autobuild/COORDINATION.md` section 13; `docs/REQUIREMENTS.md` section 12), before the merge: Can anything automatic leave after the stop, over a limit, on a channel without consent, on LinkedIn or TikTok without a person? Can a version, plan, pack or planted text change that? Does a failing read open or close? Can a stale price or an ended offer go out?

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/blocks/src/blocks/postPlans/**`, `packages/server/src/posts/auto/**`, 5835, 5836, `posts.auto.*`, `packages/blocks/src/blocks/postList/stop.tsx`, `tools/kpi/posts/kpo6.mjs`. In lists several tracks share it adds one line, in order of the key.

## Out of scope

Trials of new versions and the figures that judge them (TPO14), AI pictures unless TPO13 is merged and the plan allows them.

## Decisions taken by default

- One plan per tenant is enough for most; five are allowed.
- Suggested start: three posts a week, weekdays, mornings.
- A plan is kept when the person who made it leaves; the admins are told.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO5S01 | Stories first | test | 40 histories: stop at every state, revoke, change, kill; protected | Opus, high | Opus, high | Q58.504 to Q58.509 |
| TPO5S02 | Tables and plans | build | 5835, 5836, doc check | Opus, high | Opus, high | Q58.501 |
| TPO5S03 | Entries and sources | build | `ask_without_source`, freshness | Opus, high | Opus, high | Q58.502 |
| TPO5S04 | Consent | build | sentence, who may | Opus, high | Opus, high | Q58.503 |
| TPO5S05 | Slots and choosing | build | the hourly job | Opus, high | Opus, high | Q58.504, Q58.505 |
| TPO5S06 | Writing and waiting | build | from slot to `planned` | Opus, high | Opus, high | Q58.506 |
| TPO5S07 | Registration and limits | build | two automations, `mayAct` in the gate | Opus, high | Opus, high | Q58.507 |
| TPO5S08 | Networks that want a person | build | `needs_yes`, `lapsed` | Sonnet, medium | Opus, high | Q58.508 |
| TPO5S09 | The stop | build | one transaction, `by_person_only`, races | Opus, high | Opus, high | Q58.509 |
| TPO5S10 | Taking back, record, telling | build | `automaticSince`, notices | Opus, high | Opus, high | Q58.510 to Q58.512 |
| TPO5S11 | Screen: the card, the stop, taking back | build | `postPlans`, first half | Opus, high | Opus, high | Q58.513 |
| TPO5S12 | Screen: set up and consent | build | kinds, entries, channels, sentence, example | Sonnet, medium | Opus, high | Q58.513 |
| TPO5S13 | Screen: what is coming and what was left out | build | change, leave out; scans, phone | Sonnet, medium | Opus, high | Q58.513 |
| TPO5S14 | Measuring | test | KPO6, two planted faults | Opus, high | Opus, high | Q58.509 |
| TPO5S15 | Independent review | review | the questions above | Opus, high | Fable, high | all |
| TPO5S16 | Acceptance | accept | attack cases, documents | Sonnet, medium | Opus, high | all |
