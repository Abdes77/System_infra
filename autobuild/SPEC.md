# Spec of track TWS8: forms that make leads

Part 45 (`docs/design/part-45.md`, sections 8, 13). A form on a site whose entries become leads in the CRM. What a stranger sends is stored first and worked off afterwards.

Step ids are `TWS8S01` and so on; requirement ids `Q45.<n>`. Migrations 4510 to 4514. Feature key `sites.forms`. Branch `claude/final-build-tws8-f`.
Needs: TWS1 and TWS18 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- No public form exists. The guard is `openDoor` of TWS18, quoted below.
- A record in the background: `RecordStore.create(typeId, { id, values, commandId })`; the module's own store with the system policy as in `packages/server/src/schedule/records.ts`; binding a module to a record type as `readScheduleBinding` does.
- The template's `lead` has `name` (required), `email`, `phone`; no message and no source. `normalizeEmailKey`, `normalizePhoneKey` (`packages/server/src/inbox/leads-resolve.ts`).
- Field checks: `normalizeValue` (`packages/records/src/model/values.ts`). Notices: `tenantAdmins`, `notify`.

The door of every public endpoint (`packages/server/src/sites/door/`, TWS18):

```ts
export interface DoorRule { name: string; perAddress: WindowRule; perSite: WindowRule; proofAfter: number; usedBy: 'door' | 'caller' }
export interface Ticket { id: string; command: string; door: string; digest: string; versionId: string; pageKey: string; sectionId: string }   // digest: keyed hash of the words sent with it; id: new for every ticket; command: the command id of what is sent, the ticket's own id, or that of the used ticket it replaces; door: the one DoorRule.name it opens
export function openDoor(request: Request, site: SiteRef, rule: DoorRule): Promise<
  | { ok: true; body: FormValues; ticket: Ticket; suspect: boolean }
  | { ok: false; status: 400 | 403 | 413 | 429; code: string; challenge?: ProofChallenge }
  | { ok: false; status: 200; code: 'confirm'; ticket: string; repeat: boolean; place: TicketPlace; body: FormValues }>;       // no script: show what was typed (body) with a fresh ticket
```

Pages are kept and shared, so a ticket is **never** in a page: the script fetches one from `GET /_s/ticket?for=<rule name>` (`no-store`) when a field is first touched.
Every ticket works once. `usedBy: 'door'` (the default for every endpoint): the door notes its id last of all and answers a second sending with `confirm` and a fresh ticket. `usedBy: 'caller'` only where the
caller writes a row whose command id is `ticket.command` in its own change (form, booking, order): the second sending then gets the first answer.
Counting strangers: `countDoor(key, rule)` of the same folder, never `countRequest`, whose rows lie in the table of the sign-in.

What a stranger sends is stored first (`packages/server/src/sites/entries/`, TWS8):

```ts
export function storeEntry(tx: TenantWriteTx, input: { site: SiteRef; ticket: Ticket; kind: 'form' | 'booking' | 'order'; reference: string | null; hold: boolean;
  person: { name: string; email: string | null; phone: string | null }; answers: EntryAnswer[]; suspect: boolean;
  visitorId: string | null; landingUrl: string | null; consent: 'granted' | 'denied' | 'unknown' }): Promise<{ entryId: string; repeated: boolean }>;
export function releaseEntry(tx: TenantWriteTx, entryId: string, outcomeId: string): Promise<void>;   // the job then makes or finds the lead and writes it into that outcome
export function closeEntry(tx: TenantWriteTx, entryId: string, code: string): Promise<void>;   // a held entry ends without a lead; repeated: nothing
```

Only the kind `form` records an outcome `lead`. A booking or an order records its own outcome first and hands its id to `releaseEntry`; no outcome `lead` is
recorded beside it, but the lead the entry makes or finds is written into that outcome, so that origin and customer can be followed for all three kinds.

`packages/server/src/sites/outcomes.ts` (TWS1), the one way to say what a visit led to:

```ts
export interface SiteOutcome {
  siteId: string; versionId: string; pageKey: string; sectionId: string;
  via: 'form' | 'booking' | 'shop' | 'chat'; sourceId: string;   // the id of the entry, booking, order or chat
  kind: 'lead' | 'booking' | 'sale'; at: string; typeId: string | null; recordId: string;
  visitorId: string | null; amount: { minor: number; currency: string } | null;
  landingUrl: string | null; consent: 'granted' | 'denied' | 'unknown';
}   // typeId is null for a sale: recordId is then the id of the order (tenant.site_orders)
export function recordSiteOutcome(tx: TenantWriteTx, o: SiteOutcome): Promise<{ id: string; repeated: boolean }>;
// one row per (via, sourceId), so a second form by the same lead is a second outcome with its own campaign and consent; event site.outcome.recorded { id }
// The LEAD an outcome belongs to (lead_type_id, lead_record_id): for the kind lead it is the record itself, set at once; for a booking
// or a sale the job of the entry sets it by changeSiteOutcome. Whenever it is set for the first time: event site.outcome.lead { id }.
export function changeSiteOutcome(tx: TenantWriteTx, id: string, change: { lead?: { typeId: string; recordId: string }; takenBack?: boolean; amountMinor?: number; visitorId?: null; landingUrl?: null; consent?: 'denied';
  customer?: { at: string; minor: number | null; currency: string | null } | null }): Promise<void>;  // event site.outcome.changed { id }
```

`packages/server/src/sites/visitor.ts` (TWS1; everyone is `null` until TWS3 sets a reader):

```ts
export interface SiteVisitor { id: string; marketing: boolean; landingUrl: string | null }
export function visitorOf(request: Request, site: SiteRef): Promise<SiteVisitor | null>;
export function setVisitorReader(read: typeof visitorOf): void;
// Every change that WRITES a visitor's id, landing address or consent (an entry, an outcome, a chat) passes the three through this first, inside its own
// transaction. It locks the visitor's row (for share) and gives back what still holds. No visitorId: as given (path and utm values only), never 'granted'.
// A visitorId whose row is gone: { null, null, 'denied' }. A row without advertising: the visitorId, landing cut to path and utm values, 'denied'.
export interface VisitorTrace { visitorId: string | null; landingUrl: string | null; consent: 'granted' | 'denied' | 'unknown' }
export function visitorNow(tx: TenantWriteTx, siteId: string, trace: VisitorTrace): Promise<VisitorTrace>;
export function setVisitorNow(check: typeof visitorNow): void;          // TWS3; until then nobody has a visitorId; should one come all the same, the answer is 'denied'
// A list: each track whose table keeps such a trace adds one line. Called in the change that takes consent back, after the visitor's row is locked for update.
// all: everything was taken back; false: only advertising.
export function onConsentBack(key: string, clear: (tx: TenantWriteTx, who: { siteId: string; visitorId: string; all: boolean }) => Promise<void>): void;
export function consentTakenBack(tx: TenantWriteTx, who: { siteId: string; visitorId: string; all: boolean }): Promise<void>;   // runs the whole list; TWS3 calls it
// Each line sets consent to 'denied' and cuts the landing address to path and utm values; with all it empties landing and visitorId.
// recordSiteOutcome calls visitorNow itself. For tests (TWS1): fakeVisitors() of packages/server/src/sites/testing.ts, a stand-in of the visitor's row with lock, consent and withdrawal, so that
// TWS8, TWS2, TWS10 and TWS17 can prove their consent cases before TWS3 is there.
```

A part of a site (`@erp/site`, TWS7), one folder `packages/site/src/parts/<key>/` and one line in `parts/index.ts`:

```ts
export interface PartDef<C> {
  key: string; feature: string | null; entitlement: string | null; variants: readonly string[];
  schema: z.ZodType<C>;
  data: readonly string[];            // loaders the server fills before rendering
  script: string | null;              // module of the browser script; all scripts together at most 15 kB gzip
  css?: string;                       // constant CSS of ours for this part
  texts(content: C): readonly TextSlot[];   // { path, text: Text, max } of every text; `definePart` makes it from the schema when it is left out
  render(input: PartRenderInput<C>): ReactElement;  // { content, variant, language, data, base, site, sectionId, page, heading, firstPicture }
}
```

Data that is read at every showing comes from a loader (`packages/server/src/sites/loaders.ts`, TWS1):
`registerSiteLoader(key: string, loader: { live: boolean; load(site: ShownSite, section: SiteSection, language: string): Promise<unknown> })`. A page with a `live` loader is not kept.

A part works without script, passes axe, uses logical directions and the site's colour variables only, and writes **no `style` attribute**: `style-src 'self'` drops it silently, so a look goes into a class of `siteCss`. Every variant is added to
the example sites, which KWS1 and KWS2 measure.

## Rules that hold for every step

- The tenant comes from the host, the handle or the job, never from an input. Tenant rows only through
  `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`;
  ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in
  `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), a Drizzle definition, a row factory, its line in
  `client-role.extras.json`, and the restore kind of design section 4. The app's role gets every right on a new table by default: what it
  must not do is refused by a trigger (pattern: `tenant_fn.records_legacy_guard`, `0250`), because `docs/contracts/tenancy.md` 1.5 forbids the
  app's role any call into `tenant_fn` and any grant on single columns. `apps/site` runs with the role `client`, like `apps/portal`. Migrations are additive and use this track's numbers only.
- **What a stranger causes leaves only ids and codes in the audit row and in the event**: never an answer, a name, an e-mail address, a phone number, a landing or
  referring address, a visitor's id or a token. Audit rows cannot be deleted (`docs/contracts/tenancy.md` 5.3) and are kept seven years, so what stands there cannot be erased.
- Jobs: `defineJob`, `enqueueJob(tx, job, payload)` inside the change that causes them, `ctx.idempotencyKey`. A job may be
  killed at any point and may run twice.
- Built-in text comes from the catalog; a missing environment variable switches the feature off and says so, it never stops an app.
- A list several tracks add to (parts, routes, features, jobs, tables, AI tasks) gets one line, in the order of the key.
- `packages/config/src/features.ts`: new keys start off. An API procedure names its feature key.
- The gates are those of `autobuild/COORDINATION.md` section 7; each builder report carries `Verify: exit 0`.
- Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2, on the branch with the current `main` merged in.

## Requirements

- **Q45.802 The part `form`** (feature `sites.forms`): name, e-mail or phone, message, up to 8 questions of the kinds text, long text, choice, yes or no, date. Not offered and refused by the check: passwords, card numbers, national identity numbers, files. Labels, errors beside the field, the privacy link, no tick box for consent to answer.
- **Q45.803 Entries.** 4510 `tenant.site_entries`: `id`, `site_id`, `version_id`, `page_key`, `section_id`, `answers jsonb`, `kind`, `reference`, `state` (`held`, `received`, `done`, `failed`), `suspect boolean` (apart from the state), `person_keys` (hashed), `visitor_id`, `landing`, `consent`, `type_id`, `record_id` (the lead), `outcome_id` (of a booking or a sale, from `releaseEntry`), `error_code`, `created_at`. `POST /_s/form` stores the entry in one `commitChange` (`storeEntry`) and answers 303 to a page that thanks. The ticket's
  `command` is the command id: sent twice, stored once; two visitors never share one. `landing` comes from the `Referer` of the sending, which on the same host holds the page's whole address: with consent to *advertising* as it is, otherwise only path and `utm` values. It is emptied once the outcome is recorded. `closeEntry(tx, entryId, code)` ends a held entry without a lead (an order withdrawn or cancelled, a booking that failed). `storeEntry` passes visitor, landing and consent through `visitorNow`, and so does the job when it copies them into an outcome; `onConsentBack('entries', …)` clears them when consent is taken back.
- **Q45.804 The lead.** Job `sites.entry`: a lead with the same e-mail, else the same phone → attached, **no field changed** (of several the one changed last). **The phone decides only when the entry or the lead has no e-mail, or both e-mails are the same; with two different e-mails a new lead is made** (ruling of 1 January 2027, built in S04); none → a new lead with the id fixed in the entry. In the same change as `done`: for the kind `form` `recordSiteOutcome` (`lead`); for a booking or an order `changeSiteOutcome(tx, outcomeId, { lead })`. So every outcome gets its lead once, whether the lead was made or found; a form nobody accepted has no outcome at all. `suspect` holds back **forms only**: a booking that was made or an order that was paid clears the mark when it is released, since the calendar's own limits or the money have answered the doubt. A form marked `suspect` **stays an entry until an admin accepts it** (`sites.entries.accept|discard`); it never becomes a lead by itself. The admins hear of them at most once a day, with a number. After 30 days it is deleted. If no record type is bound, the entry stays and the admins are told; its outcome gets its lead when one is bound.
- **Q45.805 Binding.** Setting `sites`/`binding`: `{ lead: { typeId, name, email, phone } }`; the CRM template brings it (`templates/crm`), nothing CRM-specific outside.
- **Q45.810 In `restricted`** (TWS1, Q45.115) forms go on and entries become leads as before; `sites.entries.accept|discard` carry `lockExempt`.
- **Q45.806 Reading.** `sites.entries.list|get` (grant `customize`) and `sites.entries.forRecord(typeId, recordId)`, which first reads the record with the caller's own store. New entries tell the person the lead is assigned to, else the admins, at most once in 5 minutes.
- **Q45.807 No mail to the sender.** A form cannot be used to write to strangers.
- **Q45.808 Too many.** Above `sites.entries_day` (1,000, counted by `countDoor`) senders with script solve a sum, those without are stored as `suspect`, and the admins are told; nothing is dropped after "sent".
- **Q45.811 The rule of the form's door**: `{ name: 'form', perAddress: { window: 3600, max: 10 }, perSite: { window: 3600, max: 2000 }, proofAfter: 30, usedBy: 'caller' }`. The address is counted first, so one address cannot use up the site's number. Above 30 an hour on a site a sender with script solves the sum; one without script is stored as `suspect`.
- **Q45.809 Erasing.** `eraseSitePerson(tx, typeId, recordId)` (a list other tracks extend with `onSitePersonErased(key, erase)`) empties answers and keys; a deleted record empties its entries; entries without a lead are deleted after 12 months.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS8 nothing lost, nothing doubled | 1,000 histories with kept pages shared by many visitors, killed processes and repeated sending: 0 entries lost after "sent", 0 leads doubled, 0 fields of an existing lead changed; consent taken back before the job, between two of its steps and after it: 0 entries or outcomes that still say `granted` or hold the visitor or landing address | `node tools/kpi/sites.mjs --only KWS8 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `sites.forms` on, enquiries from the site appear as leads with a notice.

## Independent review

**Fable, high** (a system writer reachable by strangers): other tenants and sites, what the answers and their timing tell, writing into an existing lead, the binding, what a member sees of an entry whose lead they may not read.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/server/src/sites/entries/**`, `packages/site/src/parts/form/**`, `apps/site/server/routes/form.ts`, migrations 4510 to 4514, `packages/api-contract/src/contract/site-entries.ts`, `tools/kpi/sites/kws8.mjs`.

## Out of scope

Where the lead came from (TWS3 follows the outcome), qualification and merging of leads (TINB4), attachments, conversations.

## Decisions taken by default

- An entry with a known e-mail is attached and changes nothing: the sender proved nothing.
- The thank-you page says when the company usually answers only if a fact says so.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS8S01 | Entries | build | 4510, the store, the route, the door's rule | opus, high | opus, high | Q45.803, Q45.811 |
| TWS8S02 | The part `form` | build | the part, errors, without script | sonnet, medium | opus, high | Q45.802 |
| TWS8S03 | The lead | build | job, matching, binding, outcome | opus, high | opus, high | Q45.804, Q45.805 |
| TWS8S04 | Reading and notices | build | procedures, notices | sonnet, medium | opus, high | Q45.806 to Q45.808, Q45.810 |
| TWS8S05 | Erasing | build | the list, the jobs | opus, high | opus, high | Q45.809 |
| TWS8S06 | Measuring, browser test | test | KWS8, a form from page to lead | opus, high | opus, high | KPIs |
| TWS8S07 | Independent review | review | the list above | opus, high | fable, high | all |
| TWS8S08 | Acceptance | accept | documents | sonnet, medium | opus, high | all |
