# Spec of track TAB6: tests of the texts the platform sends

Part 43, tests of everything (`docs/REQUIREMENTS.md` section 17: what can be tested includes "the texts the platform sends"; the owner: "copywriting, everything should be able to A/B test"). Design: `docs/design/part-43.md`; **read sections 3 to 5, 6, 7.2 to 7.5 of it, nothing
else.** Branch `claude/final-build-tab6`. Needs TAB2 and TAB3 in `main`. Migrations 4350 to 4359. Steps `TAB6S01` to `TAB6S08`.

After this track a mail of the platform can be sent in two wordings, and the better one becomes the wording in use without a deployment. Texts of websites are TWS6, of advertisements TADX, of the inbox part 44.

## Where the track starts

- Built-in mail texts: `packages/server/src/emails/locales/en.json`, read by `emailText(key, lang, values)` (`emails/text.ts`), which is a plain function without any waiting. `{{name}}` marks a value. `tools/checks/literal-text.mjs` reads the keys.
- The billing mails: `emails/billing-notice.tsx` (`BillingNoticeEmail`, `billingNoticeSubject`), sent by the job `billing.notice` (`packages/server/src/jobs/billing-notice.ts`), one key `billing-notice:<tenant>:<notice>:<user>` per mail; the job may run twice and must not mail twice.
- From TAB3: `armFor`, `registerPlatformApply`. From TAB2: `platform.revenue_entries`, `measureRevenue`.

## Rules every step of this track follows

Quoted from `CLAUDE.md`, `autobuild/COORDINATION.md` and `docs/HOWTO.md`, so that you need not search:

- Tenant data only through `getTenantDb(tenantId)`; writes only through `commitChange` (audit row and outbox entry in one
  transaction); ids from `newId()`; times in UTC; money in minor units with a currency code; conditions are JSON, never code; no
  `eval`. No SQL names a platform table and a tenant table together: they may be in different databases.
- A migration is additive, named `NNNN_words.sql`, in the numbers of this track, never edited after it was applied. A tenant table
  starts its key with `tenant_id`, calls `tenant_fn.protect`, gets a line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), a row
  factory in `packages/db/test/tenant-rows.ts` and its rights in `packages/db/test/client-role.extras.json`. A platform table that names a tenant goes
  into `RESTORE_OUTSIDE` (`packages/server-admin/src/restore/outside.ts`) and into the deletion of a tenant (`procedures/delete.ts`).
- A definer function in `platform_api`: `security definer set search_path = pg_catalog, platform, pg_temp`, every type and table with its
  schema, arguments `p_…`, rights by name; the interface and wrapper in `packages/db/src/{contract,platform-api}.ts`; an entry in
  `packages/server/test/isolation-inputs/platform-api.ts`; the list of `packages/db/test/contract/platform-api.test.ts` (frozen: clause and reason
  to `docs/DECISIONS.md`, `pnpm contract:record`).
- Staff-only code only in `blocks-staff`, `api-contract-admin`, `server-admin`, `apps/admin`. New feature keys start off. Built-in text comes from a
  catalog. The track builds its own screen (docs/REQUIREMENTS.md section 23, builder rule 16; corrected on 24 December 2026, before: "No screen is built"). A job ends within 20 seconds; longer work is done in slices. Every job has its isolation case.
- Nothing this track adds may stop a hosted app from starting, and no page of the app asks the test engine (signup and the billing page excepted, TAB5).
- Before writing a piece that is not specific to this product, look for an installed or maintained package (MIT, Apache-2.0, BSD, ISC, Unlicense,
  PostgreSQL). Copy nothing from the projects `CLAUDE.md` lists. Fix the code, never weaken a test.
- **Models** (`autobuild/COORDINATION.md` section 13): reading and searching: Sonnet. A step that follows this spec in one package with tests
  named: Sonnet, medium. A step on the database, on concurrency or across packages, or one that failed once: Opus, high. A review: an agent that did not
  see the work, Opus, high. **Review F**: Fable, high, before the merge, only while the account's Fable usage of the week is under 70 %; above that it
  runs on Opus and a line goes to `autobuild/FABLE_OWED.md`.
- Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track.
  Start the database with `pg_ctlcluster 16 main start`. The clock is an argument in every function that decides by time.
## Requirements

**Q43.601 Groups.** A **group** is the texts of one mail that are tested together: `mail.trial_ending` (keys `billingMail.trial_ending.*`) and `mail.payment_failed` (`billingMail.payment_failed.*`), in a list in `packages/server/src/experiments/kinds/text.ts`. A key outside a group can never be tested. **Never in a group:** codes to
sign in, security notices, notices of staff access, closing notices, terms, and the sentence that says why somebody gets the mail. `texts.groups` answers groups, keys and the words in use.

**Q43.602 The kind.** `text`: family `text`, scope `platform`, delivery `drawn`, `watchedBy: 'engine'`, `confirmsMissing: false`, `minDays` 14, `maxDays` 90; unit: the company (tenant id), which keeps its wording for every mail of the group. Winner goal `revenue_30d` (what the company paid in the 30 days after the mail, `measureRevenue` for a company), shown `paid`. Act `send`.

**Q43.603 Versions.** `4350_text_versions.sql`: `text_versions` (never edited) and `texts_in_use`, function `texts_in_use()`. A version holds, for each key it changes, a language map that has English. A key it does not name stays as built in. A company whose mail language is missing in **any** version of the test does not take part: this is decided before the draw (`unit: null`), so that no side loses companies the other keeps.

**Q43.604 What a text may be.** Limits of the code, checked at the start and before each mail: exactly the same `{{…}}` marks as the built-in text of that key; a subject of 5 to 120 characters, other parts 10 to 600; no link, e-mail address, telephone number, amount of money or percent sign, unless the built-in text has the same one; no
`<`, `>`, invisible characters or direction marks. Staff code: `text_words_never` (whole words, any case).

**Q43.605 Laying words over.** `emailText` gets an optional fourth argument, a map key → language → text, used first; without it nothing changes, byte for byte. The mail components pass it on. Values are filled in after that, in the same way.

**Q43.606 Sending.** The job asks `armFor({ kind: 'text', subject: <group>, unit: <tenant id>, act: 'send', tenantId })` once per run, before the first mail; the unit's row makes a second run use the same words. `fresh` is not used. A failure of the engine (database, an error) sends the built-in words: **a mail is never late or lost because of a test.** `none`
sends the built-in words too, since they are not a version. A company without the feature `experiments.core` gets the words in use.

**Q43.607 Applying.** `apply` moves the pointer in `texts_in_use`; `undo` moves it back. The words in use are read with `openTests` (10 seconds). The built-in text is the first version of every group.

**Q43.608 Proposals.** `propose` for `text`: the model gets the built-in words of the group, the marks, the limits and earlier results, never a mail that was sent. `prepare` stores the version.

## KPIs

| KPI | Target | How |
| --- | --- | --- |
| KTB 13 generated versions and mails: a mark lost or added, a changed link, another key changed, a mail doubled or lost with a killed job | 0 of 1,000 | `node tools/kpi/experiments.mjs --only KTB13 --gate` |
| Mails without a test before and after this track | byte for byte the same | the track's tests |
| KB3 billing notices, K1 | as before | `pnpm kpi:billing --gate`, `pnpm kpi:k1 --gate` |

## What changes for people using the app

Nothing until a test starts; then some companies get other words in two kinds of mail.

## Frozen clauses changed

`packages/db/test/contract/platform-api.test.ts`: `texts_in_use` is added. Reason: mails are made in the client process.

## Out of scope

Texts of the app's own screens (they wait for the mock-ups; the kind is ready for a group `page.signup`), translations (part 34), how often a mail is sent, mails a tenant sends to its customers.

## Decisions taken by default

Two groups first: they are the mails of the platform that lead to revenue. The unit is the company and not the reader, because revenue belongs to the company.

## Screen

*Tests of texts*, in the staff app: writing another wording, trying it, making, starting and stopping the test (`experiments.texts.groups`, `experiments.texts.check`, `experiments.create`). Built in this track (TAB6S09a, S09b); no line for `UI_DEFERRED`.

## Step outline

| Step | Title | Kind | Produces and proof | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAB6S01 | Cases first | test | 60 texts with the answer of the check, 10 stories of sending; protected | Opus high | Opus high | Q43.603 to Q43.606 |
| TAB6S02 | Tables | build | 4350, function, lists, isolation input | Opus high | **Review F** (the function, short) | Q43.603 |
| TAB6S03 | The kind, groups, checks | build | `kinds/text.ts` | Sonnet medium | Opus high | Q43.601, Q43.602, Q43.604 |
| TAB6S04 | Laying words over, sending | build | `emails/text.ts`, `emails/billing-notice.tsx`, `jobs/billing-notice.ts` | Opus high | Opus high | Q43.605, Q43.606 |
| TAB6S05 | Applying, `texts.groups` | build | registration, procedure, matrix row | Sonnet medium | none | Q43.601, Q43.607 |
| TAB6S06 | Proposals | build | `propose`, `prepare` | Sonnet medium | none | Q43.608 |
| TAB6S07 | KTB 13 | test | generator, killed job | Opus high | Opus high | KPIs |
| TAB6S08 | Acceptance and documents | accept | full `pnpm verify`; `ARCHITECTURE`, `HOWTO` "Make a mail testable", `DECISIONS` | Sonnet medium | none | all |

## Note from the design of part 52 (25 December 2026, A44-52-1)

The letters of TSAL2, TSAL11, TSAL12 and TSAL17 are to be tested texts, judged by offers that are answered (TSAL12: by viewings that take place); this track judges by what a company pays the platform, which does not fit letters to its customers. The later of TSAL17 and this track connects it.
