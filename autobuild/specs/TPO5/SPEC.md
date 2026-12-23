# Spec of track TPO5: the automatic mode

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 2 (D12 to D14), 3.2, 7.7, 8, 9; `docs/design/part-44.md` 5.1, 5.2, 7.1, 7.2; `docs/design/part-43.md` 5.5 of it.** Nothing waits for a person, except where a network demands one. So the limits and the stop are the only brakes and are proven alone.

Step ids are `TPO5S01` and so on; requirement ids `Q58.501` to `Q58.511`. Migrations: 5835 to 5844. Feature keys: `posts.automatic`. Branch `claude/final-build-tpo5`.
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
- No screen is built (`docs/REQUIREMENTS.md` section 23): lines for `autobuild/UI_DEFERRED.md` from design section 14.
- Nothing is sent to a real network. Every proof runs on the pretended networks of `@erp/posts`; the live tool is written, not run (`docs/HUMAN_TODO.md` 12.TPO-8).
- Before writing a piece that is not of this product, look for a maintained package under an allowed licence. Fix the code, never weaken a test.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track; `pg_ctlcluster 16 main start` before a database command.

## Requirements

- **Q58.501 Plans.** 5835, `posts.auto.plans.list|save|remove`, `.preview` (the next slots and, on wish, one example), `.start`, `.slots`. Doc checked: 1 to 14 a week, 1 to 10 kinds with `automatic: true`, channels with consent.
- **Q58.502 Consent.** Per channel, sentence and revision stored with person and time; by a signed-in member with `automate`; support sign-in, API key, assistant without a pressed button: refused. A changed sentence asks again.
- **Q58.503 Slots.** 5836, made 72 hours ahead; the key makes it once; spread over 15 minutes by the tenant's id.
- **Q58.504 Choosing.** Kind and subject by code (design 7.7, 2). Nothing to say: `skipped` with the code, no post.
- **Q58.505 Writing and waiting.** `posts.write` with its version, `checkPost`, then `planned`, visible `look_hours` before its time (24). A person can change it (then it is his), take it out or stop.
- **Q58.506 Limits.** The two automations registered with the limits of design 7.7. `mayAct` is asked in the job just before the claim. Facts of `never` limits come from the plan, slot and stop read at the start. A refusal leaves nothing sent.
- **Q58.507 Networks that want a person.** LinkedIn, TikTok: `needs_yes`, a notice to who holds `publish`, 72 hours, then `lapsed`.
- **Q58.508 The stop.** `posts.auto.stop`: one transaction, all automatic targets not yet `sending` become `held`; works with the feature off and for a tenant in a restricted stage. Starting again does not send what was held.
- **Q58.509 Taking back.** `posts.remove({ automaticSince })`: number and list first, then one job per target.
- **Q58.510 Record.** Per automatic post: plan, slot, kind, version label, facts, limits' revision, targets, who took it back. `posts.auto.slots` shows it.
- **Q58.511 Told.** A message a week with what is coming; at once when three slots in a row were skipped or a channel is lost.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| KPO6 | automatic posts sent after the stop beside those under way (1,000 histories); time to the last; over a limit | 0; at most 20 s; 0 | `node tools/kpi/posts.mjs --only KPO6 --gate` |
| K1, K2 | cases 1, 14, 14a, 15, 20 | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing at release: the feature keys are off.

## Independent review

**Fable, high** (`autobuild/COORDINATION.md` section 13; `docs/REQUIREMENTS.md` section 12), before the merge: Can anything automatic leave after the stop, over a limit, on a channel without consent, on LinkedIn or TikTok without a person? Can a version, plan, pack or planted text change that? Does a failing read open or close?

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/server/src/posts/auto/**`, 5835, 5836, `posts.auto.*`, `tools/kpi/posts/kpo6.mjs`. In lists several tracks share it adds one line, in order of the key.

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
| TPO5S01 | Stories first | test | 30 histories: stop, revoke, change, kill; protected | Opus, high | Opus, high | Q58.503 to Q58.508 |
| TPO5S02 | Tables and plans | build | 5835, 5836, doc check | Opus, high | Opus, high | Q58.501 |
| TPO5S03 | Consent | build | sentence, who may | Opus, high | Opus, high | Q58.502 |
| TPO5S04 | Slots and choosing | build | the hourly job | Opus, high | Opus, high | Q58.503, Q58.504 |
| TPO5S05 | Writing and waiting | build | from slot to `planned` | Opus, high | Opus, high | Q58.505 |
| TPO5S06 | Registration and limits | build | two automations, `mayAct` | Opus, high | Opus, high | Q58.506 |
| TPO5S07 | Networks that want a person | build | `needs_yes`, `lapsed` | Sonnet, medium | Opus, high | Q58.507 |
| TPO5S08 | Stop, taking back, record | build | one transaction, races | Opus, high | Opus, high | Q58.508 to Q58.511 |
| TPO5S09 | Measuring | test | KPO6, two planted faults | Opus, high | Opus, high | Q58.508 |
| TPO5S10 | Independent review | review | the questions above | Opus, high | Fable, high | all |
| TPO5S11 | Acceptance | accept | attack cases, documents | Sonnet, medium | Opus, high | all |
