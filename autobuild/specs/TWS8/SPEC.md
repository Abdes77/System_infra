# Spec of track TWS8: the public door, and forms that make leads

Part 45 (`docs/design/part-45.md`, sections 8, 13). The first endpoints of the platform that strangers may write to: a guard every one of them uses, and the form whose entries become leads in the CRM.

Step ids are `TWS8S01` and so on; requirement ids `Q45.<n>`. Migrations 4510 to 4514. Feature key `sites.forms`. Branch `claude/final-build-tws8`.
Needs: TWS1 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- No public form and no protection against robots exist. `countRequest` (`packages/server/src/auth/rate-limit.ts`) counts in the database, `routeLimiter` in one process.
- A record in the background: `RecordStore.create(typeId, { id, values, commandId })`; the module's own store with the system policy as in `packages/server/src/schedule/records.ts`; binding a module to a record type as `readScheduleBinding` does.
- The template's `lead` has `name` (required), `email`, `phone`; no message and no source. `normalizeEmailKey`, `normalizePhoneKey` (`packages/server/src/inbox/leads-resolve.ts`).
- Field checks: `normalizeValue` (`packages/records/src/model/values.ts`). Notices: `tenantAdmins`, `notify`.
- `altcha-lib` 2.10 (MIT, no dependency): a small sum the browser solves; `isbot` 5.2 (Unlicense).

The door of every public endpoint (`packages/server/src/sites/door/`, TWS8):

```ts
export interface DoorRule { name: string; perAddress: WindowRule; perSite: WindowRule; proofAfter: number }
export function openDoor(request: Request, site: SiteRef, rule: DoorRule): Promise<
  | { ok: true; body: FormValues; ticket: { versionId: string; pageKey: string; sectionId: string } }
  | { ok: false; status: 400 | 403 | 413 | 429; code: string; challenge?: ProofChallenge }>;
export function enterLead(tx: TenantWriteTx, input: { site: SiteRef; ticket; commandId: string; person: { name: string; email: string | null; phone: string | null }; answers: EntryAnswer[]; visitor: SiteVisitor | null; landingUrl: string | null }): Promise<{ entryId: string }>;
```

`packages/server/src/sites/outcomes.ts` (TWS1), the one way to say what a visit led to:

```ts
export interface SiteOutcome {
  siteId: string; versionId: string; pageKey: string; sectionId: string;
  kind: 'lead' | 'booking' | 'sale'; at: string; typeId: string; recordId: string;
  visitorId: string | null; amount: { minor: number; currency: string } | null;
  landingUrl: string | null; consent: 'granted' | 'denied' | 'unknown';
}
export function recordSiteOutcome(tx: TenantWriteTx, o: SiteOutcome): Promise<{ id: string; repeated: boolean }>;
// one row per (kind, recordId); event site.outcome.recorded { id }
```

`packages/server/src/sites/visitor.ts` (TWS1; everyone is `null` until TWS3 sets a reader):

```ts
export interface SiteVisitor { id: string; marketing: boolean; landingUrl: string | null }
export function visitorOf(request: Request, site: SiteRef): Promise<SiteVisitor | null>;
export function setVisitorReader(read: typeof visitorOf): void;
```

A part of a site (`@erp/site`, TWS7), one folder `packages/site/src/parts/<key>/` and one line in `parts/index.ts`:

```ts
export interface PartDef<C> {
  key: string; feature: string | null; variants: readonly string[];
  schema: z.ZodType<C>;
  data: readonly string[];            // loaders the server fills before rendering
  script: string | null;              // module of the browser script; all scripts together at most 15 kB gzip
  texts(content: C): readonly TextSlot[];   // { path, text: Text, max } of every text
  render(input: PartRenderInput<C>): ReactElement;  // { content, variant, language, data, base }
}
```

A part works without script, passes axe, uses logical directions and the site's colour variables only. Every variant is added to
the example sites, which KWS1 and KWS2 measure.

## Rules that hold for every step

- The tenant comes from the host, the handle or the job, never from an input. Tenant rows only through
  `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`;
  ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in
  `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), a Drizzle definition, a row factory, its line in
  `client-role.extras.json`. Migrations are additive and use this track's numbers only.
- Jobs: `defineJob`, `enqueueJob(tx, job, payload)` inside the change that causes them, `ctx.idempotencyKey`. A job may be
  killed at any point and may run twice.
- Built-in text comes from the catalog; a missing environment variable switches the feature off and says so, it never stops an app.
- A list several tracks add to (parts, routes, features, jobs, tables, AI tasks) gets one line, in the order of the key.
- `packages/config/src/features.ts`: new keys start off. An API procedure names its feature key.
- The gates are those of `autobuild/COORDINATION.md` section 7; each builder report carries `Verify: exit 0`.
- Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2, on the branch with the current `main` merged in.

## Requirements

- **Q45.801 The door** (contract below). In this order: method and content type; `Origin` or `Referer` of the same host; 64 kB; a signed ticket (site, version, page, section, time; valid 24 h, not before 2 s); the empty trap field; counters per address and site and per site (`countRequest`, the address only as a
  hash with a key that changes daily); above `proofAfter` a solved sum. Refusals say nothing about records. A visitor without script stays below lower limits and is served.
- **Q45.802 The part `form`** (feature `sites.forms`): name, e-mail or phone, message, up to 8 questions of the kinds text, long text, choice, yes or no, date. Not offered and refused by the check: passwords, card numbers, national identity numbers, files. Labels, errors beside the field, the privacy link, no tick box for consent to answer.
- **Q45.803 Entries.** 4510 `tenant.site_entries`: `id`, `site_id`, `version_id`, `page_key`, `section_id`, `answers jsonb`, `state` (`received`, `done`, `failed`), `person_keys` (hashed), `type_id`, `record_id`, `error_code`, `created_at`. `POST /_s/form` stores the entry in one `commitChange` and answers 303 to a page that thanks. The ticket's id is the
  command id: sent twice, stored once.
- **Q45.804 The lead.** Job `sites.entry`: exactly one lead with the same e-mail, else the same phone → attached, **no field changed**; otherwise a new lead with the id fixed in the entry. Then `recordSiteOutcome` in the same change as `done`. If no record type is bound, the entry stays and the admins are told.
- **Q45.805 Binding.** Setting `sites`/`binding`: `{ lead: { typeId, name, email, phone } }`; the CRM template brings it (`templates/crm`), nothing CRM-specific outside.
- **Q45.806 Reading.** `sites.entries.list|get` (grant `customize`) and `sites.entries.forRecord(typeId, recordId)`, which first reads the record with the caller's own store. New entries tell the person the lead is assigned to, else the admins, at most once in 5 minutes.
- **Q45.807 No mail to the sender.** A form cannot be used to write to strangers.
- **Q45.808 Too many.** Above `sites.entries_day` (1,000) every sender solves a sum and the admins are told; nothing is dropped after "sent".
- **Q45.809 Erasing.** `eraseSitePerson(tx, typeId, recordId)` (a list other tracks extend) empties answers and keys; a deleted record empties its entries; entries without a lead are deleted after 12 months.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS8 nothing lost, nothing doubled | 1,000 histories with killed processes and repeated sending: 0 entries lost after "sent", 0 leads doubled, 0 fields of an existing lead changed | `node tools/kpi/sites.mjs --only KWS8 --gate` |
| KWS9 robots | 20,000 automatic sendings from 1,000 addresses among 200 people, a tenth of them without script: at most 1 % of the robots let through, 0 people refused | `… --only KWS9 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `sites.forms` on, enquiries from the site appear as leads with a notice.

## Independent review

**Fable, high** (a system writer reachable by strangers): other tenants and sites, tickets, what the answers and their timing tell, writing into an existing lead, the binding, what a member sees of an entry whose lead they may not read.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/server/src/sites/door/**`, `packages/server/src/sites/entries/**`, `packages/site/src/parts/form/**`, `apps/site/server/routes/form.ts`, migrations 4510 to 4514, `packages/api-contract/src/contract/site-entries.ts`, `tools/kpi/sites/kws8.mjs`, `kws9.mjs`.

## Out of scope

Where the lead came from (TWS3 follows the outcome), qualification and merging of leads (TINB4), attachments, conversations.

## Decisions taken by default

- An entry with a known e-mail is attached and changes nothing: the sender proved nothing.
- Own sum instead of a captcha service: no data to third parties, no consent needed.
- The thank-you page says when the company usually answers only if a fact says so.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS8S01 | The door | build | tickets, counters, trap, sum | opus, high | opus, high | Q45.801 |
| TWS8S02 | Entries | build | 4510, the store, the route | opus, high | opus, high | Q45.803 |
| TWS8S03 | The part `form` | build | the part, errors, without script | sonnet, medium | opus, high | Q45.802 |
| TWS8S04 | The lead | build | job, matching, binding, outcome | opus, high | opus, high | Q45.804, Q45.805 |
| TWS8S05 | Reading and notices | build | procedures, notices | sonnet, medium | opus, high | Q45.806 to Q45.808 |
| TWS8S06 | Erasing | build | the list, the jobs | opus, high | opus, high | Q45.809 |
| TWS8S07 | Measuring, browser test | test | KWS8, KWS9, a form from page to lead | opus, high | opus, high | KPIs |
| TWS8S08 | Independent review | review | the list above | opus, high | fable, high | all |
| TWS8S09 | Acceptance | accept | `docs/HOWTO.md` "Add a public endpoint to sites", documents | sonnet, medium | opus, high | all |
