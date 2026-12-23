# Spec of track TWS10: selling online

Part 45 (`docs/design/part-45.md`, sections 8, 13). A small shop as a part of a site: products, basket, order, payment, withdrawal. The tenant is the seller.

Step ids are `TWS10S01` and so on; requirement ids `Q45.<n>`. Migrations 4535 to 4539. Feature key `sites.shop`. Loader `shop.products`, not kept. Branch `claude/final-build-tws10`.
Needs: TWS8 and TWS9 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- `preparePayment`, `definePaymentPurpose`, `refundPayment` (TWS9), quoted below. The door (TWS18), `storeEntry` and `releaseEntry` (TWS8).
- Products: record type `product` (`name`, `code`, `unit_price`, `tax_code`, `kind`, `active`) is planned by T15I and not in `main`. The shop is **bound** to a record type instead, as bookings are; until T15I the tests use a type of their own.
- Law (read 22 December 2026): the button must say "order with obligation to pay" or the like (Consumer Rights Directive art. 8(2)); since 19 June 2026 a withdrawal function on the site is required for contracts made there (art. 11a; in Sweden lag (2005:59) 2 kap. 10 a §): "withdraw from contract here", then "confirm withdrawal", then a
  confirmation on a durable medium with content, date and time.

```ts
export interface PaymentPurpose { key: string; paid(tx, p: PaymentRow): Promise<void>; waiting(tx, p): Promise<void>; expired(tx, p): Promise<void>; refunded(tx, p, amountMinor: number): Promise<void>; disputed(tx, p): Promise<void>; differs(tx, p): Promise<void> }
export function preparePayment(tx, input: { purpose; referenceId; commandId; currency; lines: { name; quantity; unitMinor; kind: 'item' | 'delivery' }[]; email; automaticTax; successUrl; cancelUrl }): Promise<{ ok: true; paymentId; payUrl } | { ok: false; code: 'account_not_ready' | 'tenant_restricted' | 'pay_key_missing' }>;   // payUrl: the tenant's own workspace host, /api/pay/<token>; the client app alone holds the key
export function acceptPayment(db, actor, input: { paymentId; commandId }): Promise<PaymentRow>;   // differs → paid
export function refundPayment(db, actor, input: { paymentId; amountMinor; commandId }): Promise<PaymentRow>;
```

The door of every public endpoint (`packages/server/src/sites/door/`, TWS18):

```ts
export interface DoorRule { name: string; perAddress: WindowRule; perSite: WindowRule; proofAfter: number; usedBy: 'door' | 'caller' }
export interface Ticket { id: string; command: string; door: string; versionId: string; pageKey: string; sectionId: string }   // id: new for every ticket; command: the command id of what is sent, the ticket's own id, or that of the used ticket it replaces; door: the one DoorRule.name it opens
export function openDoor(request: Request, site: SiteRef, rule: DoorRule): Promise<
  | { ok: true; body: FormValues; ticket: Ticket; suspect: boolean }
  | { ok: false; status: 400 | 403 | 413 | 429; code: string; challenge?: ProofChallenge }
  | { ok: false; status: 200; code: 'confirm'; ticket: string }>;       // no script: show what was typed with a fresh ticket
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
// recordSiteOutcome calls visitorNow itself. For tests (TWS1): fakeVisitors(), a stand-in of the visitor's row with lock, consent and withdrawal, so that
// TWS8, TWS2, TWS10 and TWS17 can prove their consent cases before TWS3 is there.
```

A part of a site (`@erp/site`, TWS7), one folder `packages/site/src/parts/<key>/` and one line in `parts/index.ts`:

```ts
export interface PartDef<C> {
  key: string; feature: string | null; entitlement: string | null; variants: readonly string[];
  schema: z.ZodType<C>;
  data: readonly string[];            // loaders the server fills before rendering
  script: string | null;              // module of the browser script; all scripts together at most 15 kB gzip
  texts(content: C): readonly TextSlot[];   // { path, text: Text, max } of every text
  render(input: PartRenderInput<C>): ReactElement;  // { content, variant, language, data, base }
}
```

Data that is read at every showing comes from a loader (`packages/server/src/sites/loaders.ts`, TWS1):
`registerSiteLoader(key: string, loader: { live: boolean; load(site: LiveSite, section: SiteSection, language: string): Promise<unknown> })`. A page with a `live` loader is not kept.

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

- **Q45.1001 Binding.** Setting `sites`/`shop`: `{ typeId, name, price, description?, imageId?, active?, soldOut? }`, one currency a site, countries served, one delivery fee or collection only, days for withdrawal (14 at least), terms page. A record is shown only if the binding's own policy may read it and `active` is true.
- **Q45.1002 The part `shop`** (feature `sites.shop`; needs `payments.tenant`): list, product page, basket, order page. Works without script. Prices include tax and say so; the delivery fee is shown before the order.
- **Q45.1003 The basket** is a signed cookie `__Host-vs_k` (needed for the service, no consent): product ids and quantities, at most 50 lines, 24 hours. It holds no price.
- **Q45.1004 The order.** 4535 `tenant.site_orders`: `id`, `number` (per tenant, without gaps promised), `site_id`, `version_id`, `person jsonb`, `delivery jsonb`, `currency`, `total_minor`, `state` (`started`, `waiting`, `check`, `paid`, `sent`, `cancelled`, `refunded`, `withdrawn`), `disputed`, `payment_id`, `closed_by` (`expiry`, `company`, `customer`), `withdrawn_at`, `terms_version`, times (no visitor: the trace stands in the entry alone); 4536 `site_order_lines`: name, price and quantity as
  they were. A repeated sending (the ticket's command id) gets the first order's `payUrl` before stage, mail or account are asked. The server reads each price at that moment; if the sum differs from the one shown, the page shows the new one and asks again.
- **Q45.1005 Paying.** order, entry (`order`, held) and `preparePayment` with purpose `site.order` are written in one change; the browser goes to `payUrl`. `waiting` moves the order to `waiting` and orders the mail of Q45.1012. `paid` moves the order, calls `recordSiteOutcome` (`sale`, `typeId` null, the order's id, the amount that came in: `received_minor`, also after a differing sum was accepted; visitor, landing and consent **from the held entry**, through `visitorNow`), then `releaseEntry(tx, entryId, outcomeId)`, whose job writes the lead into that outcome, and sends the confirmation, all in the payment's transaction or as its jobs. `expired` cancels (`closed_by` `expiry`; money that still comes in afterwards revives such an order). **An order withdrawn by the customer or cancelled by the company stays so, whatever is paid later** (a debit that succeeds days after the withdrawal): every handler reads the order under a row lock, notes the money on it, records no sale, tells advertising nothing, sends no confirmation, tells the admins, and the order stands in `sites.withdrawals.list` as "to pay back" with `received_minor` less `refunded_minor` until that is 0; it counts as 0 once a dispute is `lost`, since the bank has then taken the money back. `refunded` and `disputed` leave the state `withdrawn` or `cancelled` as it is and skip an outcome that does not exist: no handler may fail for lack of one, else the event would come back for ever. `refunded` lowers the outcome's amount by `changeSiteOutcome`; a lost dispute counts like a full refund, an open one only marks the order. `differs` puts the order into the state `check`: not confirmed, the admins told, to be accepted or paid back in full, and the customer reads that the company will be in touch. On a withdrawn or cancelled order it only counts as money to pay back. `form-action` of the shop page names the tenant's workspace host and Stripe's payment page.
- **Q45.1006 The button** in every language of the catalog says that the order obliges to pay; before it stand products, total, delivery, seller, withdrawal right and terms.
- **Q45.1007 Withdrawal.** Two ways to the same function `withdrawOrder(tx, orderId)`, which writes the state `withdrawn` with the time once, under the order's row lock. It works from **every state but `cancelled` by the company**, where nothing is left to withdraw: also from `started` (the buyer may have paid and Stripe's event be late) and from `cancelled` with `closed_by` `expiry` (late money would revive it), so also before anything is known to be paid. An entry still held is then closed without a lead (`closeEntry`, TWS8), and the mail says that money still on its way will be paid back. (a) On every page of a site for as long as one of its orders is within its period, also when the part `shop` or `sites.shop` has been switched off or the tenant is restricted: order number and e-mail → the same answer whether found or not → "confirm withdrawal".
  (b) **Without the site**: the order's confirmation mail carries a link to `/api/withdraw/<token>` on the tenant's own workspace host (the client app), a plain page of ours that names the company and the order, with "confirm withdrawal". It works for the whole period when the site is paused, stopped by staff, switched off for all, or the tenant is restricted or shut: the route asks neither the feature nor the stage. The host gives the tenant;
  the token is the order's id and an HMAC over tenant and order with a key of its own, `WITHDRAW_LINK_KEY` (project `client` only; `WITHDRAW_LINK_KEY_PREVIOUS` is accepted too, so that a changed key kills no link; not the sign-in's secret, which is changed after a leak); saving the binding of the shop (Q45.1001), which runs in the client app and without which there is no shop, is refused with `withdraw_key_missing` when the key is not set. The site app does not know the key and does not ask for it. Should it be missing later, no handler fails: the mail goes without the link, with the company's address and e-mail for a withdrawal, and staff are told. The form is that of `auth/signin-step.ts`, so a mail sent twice has the same link and nothing secret is stored; it opens this one order and nothing else, and pressing twice is one withdrawal. A GET changes nothing. The route is logged without the token, as TWS9's Q45.908 says.
  Both ways answer with a mail with content, date and time, and a notice to the tenant. Refunding is the tenant's press (`sites.orders.refund`), with a reminder before the 14 days end; `sites.withdrawals.list|answer` show what is open. The limit: when a tenant's account is **closed**, every address of it is a 404; so the mail also names the company's address and e-mail for a withdrawal, and `openWithdrawals(tenantId)` gives the number of orders in their period, which the staff procedure that closes an account (`packages/server-admin/src/procedures/delete.ts`, one line) shows before it goes on.
- **Q45.1012 The mail must really go out.** `email/tenant-mail.ts` refuses mail to outsiders finally as `held` while `email.external` is 0 (the default in a trial), and as `paused`, `limited`, `suppressed` or `invalid`. So the shop asks first. One additive export of `packages/server/src/email/limits.ts`, by the rules `sendTenantMail` itself uses: `outsideMail(tenantId, address?): Promise<'ok' | 'held' | 'paused' | 'limited' | 'suppressed' | 'invalid'>`.
  The POST of an order asks it right before its own change (it reads platform data, so not inside the tenant's transaction): `held` or `paused` → nothing is stored, `site_presentation_only` with the catalog's sentence, as in Q45.115; `suppressed` or `invalid` → "we cannot write to this address, please give another"; `limited` → the order is taken, the mail goes the next day. The shop page gets the same answer without an address as a flag, shows its products without a basket, and the admins read why.
  **Which mails.** One when the order is binding but not paid (`waiting`, `check`: "we have your order; the payment is still open"), one at `paid`; both with the withdrawal link. The first could reach strangers from somebody who never pays, so it counts by `countDoor`, three a day an address over all orders of the site; above that only the mail at `paid` goes.
  **If a mail is refused all the same**, the admins are told at once, with the order and the customer's phone and address: `held`, `paused`, `limited` → a job sends it again under a new key once `outsideMail` says `ok`, for as long as the period runs; `suppressed`, `invalid` → it is never repeated, and the company must reach the customer another way, which it marks as done (`sites.withdrawals.answer` for a withdrawal, `sites.orders.sent` else).
- **Q45.1011 In `restricted`** (`siteMode` of TWS1, Q45.115) the shop shows its products and takes no basket and no order; `preparePayment` refuses too. A payment begun before is finished. `sites.orders.list|get|sent|accept|cancel|refund` and `sites.withdrawals.list|answer` carry `lockExempt`, also in `shut`: the customer has paid and the law's periods run on.
- **Q45.1008 The tenant's side**: `sites.orders.list|get|sent|accept|cancel|refund`, `sites.withdrawals.list|answer` (grant `customize`, refund and accept with a fresh sign-in). They name the feature `core`, **not** `sites.shop`: switched off, the shop takes nothing new, but orders and withdrawals that exist must still be seen, answered and paid back.
  **States are guarded under the order's row lock**, else `order_closed`: `sent` only from `paid`; `cancel` from `started`, `waiting`, `check` and `paid`, never from `withdrawn`, `sent` or `refunded`, and it closes a held entry too. So a withdrawn order can be neither shipped nor rewritten.
  `accept` is for an order in `check`. It looks at the order **without keeping a lock**, calls `acceptPayment`, whose `paid` handler locks the order and decides, then reads the order again and answers `order_closed` if it was withdrawn or cancelled meanwhile.
- **Q45.1009 Tax**: every price and the delivery fee include tax, and are sent so (TWS9, Q45.910); the sum shown is the sum charged in every case. `automaticTax` when the tenant switched Stripe Tax on in its own account, which then only says how much of the price is tax; else the price is final and the tenant's rate from the binding is shown. Posting to the books waits for T15I: event `site.order.paid`.
- **Q45.1010 Erasing**: personal data of an order 7 years after it (bookkeeping), then emptied; joins `eraseSitePerson`, which answers "kept by law until".

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS21 orders | 1,000 histories with price changes, two orders at once, killed processes, late events: 0 charged other than shown, 0 orders lost or doubled, 0 withdrawals without confirmation, 0 orders of another person shown; with the site paused, stopped, off, restricted and shut: 0 withdrawals by the mail's link that fail, 0 new orders in `restricted` or while mail to outsiders is held, 0 orders without their mail; withdrawn or cancelled while the payment is `waiting` or `differs`, then paid, or accepted at the same moment; withdrawn in `started` before a late event, and after expiry; then `sent` or `cancel` pressed; refunded or lost in a dispute afterwards: 0 such orders `sent`, 0 events that fail, 0 such orders `paid`, 0 sales recorded, every one listed as to pay back; consent taken back between order and payment: 0 sales `granted` | `node tools/kpi/payments.mjs --only KWS21 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

With the shop on, visitors can buy; the tenant gets an order, a notice and the money in its own account.

## Independent review

**Fable, high** (money): price and quantity from the browser, foreign products, an order number guessed in the withdrawal function, a withdrawal link changed or on the host of another tenant, a refund twice, what the marks `lockExempt` open, what is in mails.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/server/src/sites/shop/**`, `packages/site/src/parts/shop/**`, `apps/site/server/routes/shop.ts`, the route `/api/withdraw/:token` of the client app, `outsideMail` in `packages/server/src/email/limits.ts`, one line in `packages/server-admin/src/procedures/delete.ts`, migrations 4535 to 4539, `packages/api-contract/src/contract/site-orders.ts`, `tools/kpi/payments/kws21.mjs`.

## Out of scope

Stock (part 16), invoices (part 15), variants, discounts, digital goods, subscriptions, customer accounts, delivery services.

## Decisions taken by default

- A company in a free trial cannot sell on its site, since the platform sends no mail to outsiders for it (open point C45-8).
- One delivery fee a site: enough for a small company, and no rule engine.
- Only "sold out" as a switch until stock exists.
- Business customers buy at the same prices; the company number is an optional field.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS10S01 | Binding and reading products | build | the setting, the shop's reader | opus, high | opus, high | Q45.1001 |
| TWS10S02 | Tables | build | 4535, 4536 | sonnet, medium | opus, high | Q45.1004 |
| TWS10S03 | The part | build | list, product, basket, without script | sonnet, medium | opus, high | Q45.1002 |
| TWS10S04 | Basket | build | the signed cookie | sonnet, medium | opus, high | Q45.1003 |
| TWS10S05 | The order | build | prices, sum, terms, button | opus, high | fable, high | Q45.1004, Q45.1006 |
| TWS10S06 | Paying | build | the purpose, lead, outcome, mail | opus, high | fable, high | Q45.1005 |
| TWS10S07 | Withdrawal | build | the function on the site and by the mail's link, its mail, mail that is refused | opus, high | opus, high | Q45.1007, Q45.1011, Q45.1012 |
| TWS10S08 | The tenant's side | build | procedures, refund, reminder | sonnet, medium | opus, high | Q45.1008 |
| TWS10S09 | Tax and erasing | build | both rules | opus, high | opus, high | Q45.1009, Q45.1010 |
| TWS10S10 | Measuring and browser test | test | KWS21; a purchase against the stand-in | opus, high | opus, high | KPIs |
| TWS10S11 | Independent review | review | the list above | opus, high | fable, high | all |
| TWS10S12 | Acceptance | accept | documents, 12.TWS10-1, 12.TWS10-2 | sonnet, medium | opus, high | all |
