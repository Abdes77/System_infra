# Part 39: lead finding, one order with advertising

Design of 22 December 2026 (track TLFR). It replaces the design of 16 December 2026 (pull request 50,
branch `claude/happy-bell-99l7cl`), which does not land. What the owner asked: `docs/REQUIREMENTS.md`
sections 15 and 16, and his words of 22 December 2026 (section 1.1). Home: chain E. Numbers:
migrations 3900 to 3999, requirements `Q39.<n>`, measurements `KLF<n>`, tracks `TLF<letter>`. The old
specs on that branch use some of the same track ids for other things; they are void.

What is said of code was checked by an agent that read it, on `main` at `7cdb25467` or on the branch
named. **[41]** marks what only the design or a spec of part 41 says and nobody has built (specs of TADA,
TADP, TADI and TADV: branch `claude/friendly-knuth-ssi1kl`). The faults that the review of part 44 found were looked for here too
(`autobuild/specs/part-44/DESIGN_REVIEW.md` there); what came of it is worked in. A spec writer
needs this file, `CLAUDE.md`, the spec and the code. Where a spec and section 9 disagree, section 9 wins.

## Summary in plain language

- **One order.** The tenant sets a monthly budget and clicks "advertise". It is the order part 41 already
  has. This part adds a second way to spend it: finding businesses that could become customers, and
  writing to them.
- **Who decides.** A rule of the staff gives lead finding a share of the budget, the rest goes to the
  advertising platforms. A tenant that sells to households gets no lead finding, because this part only
  finds businesses.
- **What it does.** It looks in an open catalogue of businesses, reads their public websites, keeps those
  that fit, writes a short letter to each from the tenant's own mailbox, once and once more, and stops.
  Who answers is a lead in the CRM. Or it puts them on a call list for a person.
- **The law comes first.** One function decides whether a business may be approached. Where we did not
  read the rule on an official page, the answer is no. E-mail starts in eight countries. Only general
  addresses of companies are written to, never named people.
- **One stop is enough.** A business that says stop is never approached again, by any tenant.
- **Money.** The share is reserved inside the advertising guard, so no euro can be spent twice. The tenant
  pays a fixed price per business approached. No price set by staff: nothing starts.
- **Never through our own mail service.** Every provider of that kind forbids it, ours included.
- **Half the size.** 12 tracks and 141 steps instead of 17 and 303. Two can start as soon as this is in `main`.
- The owner has five points to decide (section 13). Nothing waits for him.

## 1. What exists, and what is used

### 1.1 The owner's words

`docs/REQUIREMENTS.md` section 15 says his words of 22 December were not kept. They were, as `OWNER` lines
on the old branch, and this part carries them over into `docs/DECISIONS.md`:

- "it should be usable from the admin pannel, but also when a customer decides to spend a given budget on
  our advertising service it should be able to trigger lead generation to be fed into the cold email
  automation that will be building soon, or manage our company's own campaigns". "Customers only order".
- The cold e-mail automation: "Inside this platform". How the budget limits it: "A share of the budget".
- "customers has a page that says advertise, he selects a budget and clicks advertise, then an automation
  should decide which part of the budget to spend on each type of advertising and trigger the automations
  (meta ads automation for example that is built on another chain, cold email automation that triggers the
  lead generation first etc)".
- "the automation should actually adapt to cold calling and email, or any kind of outreach".

So writing to the businesses belongs to this part. No other part has it: a search of `main` and of every
remote branch found no code and no design for it.

Two questions stood open there. *Where does the description of the business come from when the tenant only
picks a budget?* Section 16 answers it: from what the platform knows (website, CRM, address, trade). *Does
this work include the page and the split?* The page is part 41's order; the split between advertising and
lead finding is here (4.2); the split between platforms stays in part 41.

### 1.2 Need by need

| Need | Met with | State |
| --- | --- | --- |
| The order, start, stop, terms | `advertising.budget.*`, `.start`, `.stop`, the terms and their version | [41] TADS |
| The prepaid balance, invoice, fee, renewal, refund | The ledger `ads_funds`, port `FundsPort` | TADY, on its branch, 11 of 25 steps |
| The spending guard | `guardChanges` and, inside the package, `fundsNeeded` in `packages/ads`; `limits/guard-input.ts`, its only feeder | guard on TADK's branch; feeder [41] TADS |
| Splitting by results | `splitBudget` of `@erp/ads-signals`; its item ids are plain text | in `main` |
| Outgoing calls | `egress().request` with an `EgressPolicy` (`packages/server/src/adapters/egress.ts`) | in `main` |
| Reading a website | `crawlSlice(site, store, …)` and `sitePolicy(site)` in `packages/server/src/knowledge/{crawl,site}.ts`: any site, own store, robots rules kept; `extractPage`, `looksLikeInstruction` of `@erp/knowledge` | in `main` |
| What we know of the tenant's business | `gatherBrief(db)` → `AdBrief` (Q41.1405), `readBusiness` (Q41.1404), the lists of trades `trades.json` (Q41.1408), `ai/ask-once.ts` (Q41.1415) | [41] TADA |
| Facts for a letter | `coreFacts`, `retrieveKnowledge` (`packages/server/src/knowledge/retrieve.ts`); later the one way of TWS5 | in `main` |
| AI | `askModel` with `output`, `AI_TASK_SETTINGS`, `pnpm ai:eval` | in `main` |
| Sending, and answers | The connected mailbox of the inbox (IMAP and SMTP), its adapter, its reading of answers (`packages/server/src/inbox/**`) | in `main`; TINB2 changes files beside it |
| The lead in the CRM | The inbox makes the `lead` when an answer arrives; the record store and `binding/by-keys.ts` for the call list | in `main` |
| Where a lead came from | `recordOrigin(tx, { source, sourceKey, … })`, table `record_origins`; a new source is one entry in `origins/sources.json`, and its spec names part 39 | [41] TADI, spec Q41.1603 to 1608 |
| Jobs, events, audit, ids, sealed secrets | `defineJob`, `defineSchedule`, `onEvent`, `commitChange`, `newId` | in `main` |
| Staff procedures and permissions | `adminProcedure`, `staffTenantContext`; permissions `advertising.read`, `.manage`, `.money` | pattern in `main`; permissions on the branches of TADH, TADY, TADS |
| Versions that improve themselves, tests | `registerAutomation`, `withVersion`, `mayAct` | designed: part 44 |
| Text of a phone number | `libphonenumber-js` (MIT) | in `main` |

**Not used, though the brief of this redesign names it: the door of part 41 (`sendWire`).** It is closed to
the five advertising platforms on purpose (a frozen list, and a check in the database). What this part calls
outside is open data and public websites, through the general gate every call passes. The rules of that door
hold here too: only official ways in, hosts named in code, nothing a tenant, workflow or AI model can aim.

### 1.3 What does not exist and is built here

A catalogue of businesses; a rule for who may be approached; a do-not-approach list over all channels;
the first letter to somebody who never wrote; an unsubscribe link and header; a limit per person; a call
list; a share of the budget for something that is not a platform.

### 1.4 Open source and open data

| What | Licence | For |
| --- | --- | --- |
| Overture Maps, theme "places" | CDLA-Permissive-2.0; the rows from Foursquare Apache-2.0 (keep the notice); the rows from AllThePlaces CC0 and **left out** (they come from reading shops' websites) | The catalogue. About 13 GB per release, monthly, kept online 60 days |
| Norway's company register (Brreg) | NLOD 2.0 | Legal form in Norway |
| `@duckdb/node-api` | MIT | The monthly import only, in `tools/` |
| `tldts` | MIT | The domain a company registered (`shop.firm.co.uk` → `firm.co.uk`) |
| `fast-check` | MIT | Property tests; TADK adds it to the catalog |

Robots rules and page text are already in `@erp/knowledge`: no package is added for them.

Rejected sources, with what their own pages say (read 22 December 2026):

- **Google Places.** Names and addresses may not be stored; for customers billed in the European Economic
  Area only nine uses are allowed and finding leads is not one of them.
- **Google Maps through Apify**, the old design's main source. It reads Google Maps by machine, which
  Google's terms forbid. It is not the front door.
- **OpenStreetMap.** Its licence (ODbL) would oblige us to give the merged list away.
- **Apollo, Hunter.** Their terms forbid use for one's own customers, or a competing service, without a
  contract. People Data Labs and Dropcontact: terms not found.

## 2. What this delivers, and what stays out

| Id | Requirement | Track |
| --- | --- | --- |
| Q39.1 | One order: the budget and start of part 41 also start lead finding; nothing else is needed except one mailbox, asked once | TLFM, TLFE |
| Q39.2 | A staff rule and, later, results decide the share of the budget; staff can set it for one tenant | TLFK, TLFM, TLFN |
| Q39.3 | Money given to lead finding cannot be spent by advertising, nor the other way round; never more than the share, the budget or the money received | TLFM |
| Q39.4 | A fixed price per business approached, set by staff; no price, no start | TLFM |
| Q39.5 | A catalogue of businesses from open data, fetched once for all tenants, renewed monthly | TLFC |
| Q39.6 | A plan (whom to look for, what must be true of them, what to offer) is made from what we know, with no person | TLFP |
| Q39.7 | The runner carries out one plan version and decides nothing by the AI's judgement alone | TLFS, TLFW |
| Q39.8 | Public websites are read politely, robots rules kept, no barrier got around | TLFW |
| Q39.9 | One guard decides whether a business may be approached; unknown means no | TLFK, TLFG |
| Q39.10 | A stop by the business holds at once, for ever, for every tenant and channel | TLFG |
| Q39.11 | A business is approached first by one tenant at a time: once in 14 days over all tenants, once in 12 months by the same | TLFG |
| Q39.12 | Letters go out from the tenant's own mailbox, few a day, never through the platform's mail service | TLFE |
| Q39.13 | Every letter says who writes, why, where the address was found and how to stop | TLFE |
| Q39.14 | A call list for people, where staff named callers | TLFL |
| Q39.15 | An answer is a lead in the CRM with its origin, once | TLFN |
| Q39.16 | The tenant sees what it cost and what it brought, beside advertising | TLFN |
| Q39.17 | Staff steer, approve, stop and look at everything from the admin app; tenants get none of it | TLFS, TLFZ |
| Q39.18 | Every decision is recorded with reason and figures; what can be undone, can be undone | TLFS |
| Q39.19 | One switch stops one tenant, one channel, one country or everything, without a deployment | TLFG, TLFS |
| Q39.20 | The automation exists as versions that the improver of part 44 can change and put back | TLFV |
| Q39.21 | The owner's company uses it as tenant number one, like any tenant | TLFM |

**Stays out:** named people and their addresses; phone calls made by a machine or an AI voice; text messages
and social networks as a first approach; buying lists; forms filled in on other companies' websites; reading
pages behind a login or built only by scripts; page-speed and technology checks; learned scoring models; new
order pages; mailboxes bought by us (C20). A new channel is one adapter (9.6); a new source is one entry
that delivers the common shape (9.2).

## 3. The words

- **Order**: the tenant's budget and start (part 41). **Share**: the part of a month's budget that is for
  lead finding.
- **Catalogue**: our copy of the open list of businesses. **Place**: one row of it.
- **Prospect**: a business a tenant's plan found. It is not a CRM record. **Lead**: a CRM record; a
  prospect becomes one when it answers or is given to a caller.
- **Approach**: the first letter or the call entry. It is what the tenant pays for.
- **Letter**: one e-mail to a prospect. **Follow-up**: the second and last one.
- **Approach guard**: the function that says whether a business may be approached. **Stop**: a business's
  "do not contact me".
- **Hold**: money set aside for one approach before it happens.

## 4. How it works

```
 tenant: budget + start (part 41) ─► money received (TADY)
        │
        ├─► share rule (TLFK, TLFM) ─► the rest ─► advertising (part 41)
        ▼
 what we know (TADA's brief) ─► plan (TLFP)
        ▼
 catalogue (TLFC) ─► prospects (TLFS) ─► read website (TLFW) ─► fit, order by score (TLFK)
        ▼
 approach guard (TLFK, TLFG) ─► hold (TLFM) ─► letter (TLFE) or call list (TLFL)
        ▼
 answer in the inbox ─► lead + origin (TLFN) ─► results ─► next month's share (TLFN)
```

As in part 41, a part hands over data and nothing else: the planner makes a plan and searches nothing; the
runner carries it out and changes nothing in it; the guard says yes or no and knows no plan; the sender
sends one letter and picks nobody.

### 4.1 One working day of one tenant

A sweep every 15 minutes starts `finder.day` for tenants that are due. A day has steps, each short and
repeatable (4.6):

1. **May we?** Order running, share granted, price set, mailbox healthy, no switch off. Else end, with
   the reason in the journal.
2. **How many today?** The least of: what the mailbox may send today (4.5), what the share still pays for,
   spread over the working days left.
3. **Follow-ups** that are due come first; they are paid already.
4. **Find.** If fewer than five days' worth of fitting prospects are in stock, take the next places from
   the catalogue, drop known, stopped and double ones, and read up to three websites per place needed.
5. **Fit.** Rules and quoted answers give each a score. Below the plan's line: `unfit`.
6. **Choose** the best that `checkApproach` lets pass (it only reads), write the letter, check it, queue it for the
   recipient's working hours, at most two working days ahead.
7. **Send**, one at a time, minutes apart. Only now, in the one transaction that marks the letter as going out, is
   everything asked again, the money held and the business claimed (4.6).

### 4.2 Who gets how much: advertising or lead finding

`shareOf` (9.3) is arithmetic over facts. Staff own the numbers (`finder_defaults`, key `share_rule`). The
defaults, first match wins:

| # | When | Share |
| --- | --- | --- |
| 1 | Staff set a share for this tenant | that one |
| 2 | The tenant sells to households only | 0 |
| 3 | No channel: no mailbox connected and no callers named | 0, and the tenant is asked for a mailbox |
| 4 | None of the plan's countries is open for the channel (section 6) | 0 |
| 5 | Fewer than 200 matching places | 0 |
| 6 | No advertising platform can be used for this tenant | all of it |
| 7 | It sells to businesses | 40 % |
| 8 | It sells to both | 20 % |

Then: never more than what the mailbox can send in the month times the price; and if what is left pays for
fewer than 40 approaches, 0, because so few say nothing.

After 28 days, once a month, results move the share: `splitBudget` over two items, `advertising` and
`finder`, fed as part 41's rule A21 demands for a split between platforms: only what we allotted and the
leads and customers of the tenant's own CRM, never a platform's figures. It moves at most a fifth at a
time, and never above the capacity, and only with at least 10 leads on each side. A "no" is no lead (4.7). This is the outer
split; part 41's own `split_accounts` (Q41.1320) then divides what is left for advertising among the platforms. As
there, it ships switched off until the owner's point on A21 is confirmed (HUMAN_TODO 41-6): it needs our switch
`share_by_results` and part 41's `meta_data_rule`. Until then the table decides.

**When a share changes.** A raise begins at 12:00 UTC on the first of a month, when the month has begun at
every advertising account. Begun earlier, it would make the month's advertising look too dear at once and the
watchdog would pause it. That holds for a raise by staff too, and for a tenant whose advertising already runs
when lead finding is switched on. At once: a lowering, and the share of an order that starts both together.

**While it is not known yet.** When an order starts and `finder.core` is on, the share is *pending*:
advertising plans as if 40 % were taken; the port answers so even before a row exists, because part 41's planner splits
and launches within its first run (Q41.1421). The plan's first step (TLFP) says whom the tenant sells to within
minutes. After 24 hours without an answer the share is 0.

### 4.3 The money

The tenant pays one invoice (part 41): budget, fee, tax. Nothing changes there, also not the fee: it is a
percentage of the whole budget.

**The share is a reservation the advertising guard can see.** `finder_shares` has one row per tenant and month (UTC):
`planned` (what the month shall have), `wanted` (what it claims from advertising's limits now), `granted`, `reserved`
(holds), `charged` (approaches made), `booked` (what the ledger shows already).

- `claimed` = the larger of `wanted` and `granted`; where the accounts stand in two months at once, at a turn of the month, the higher of
  the two rows. The guard's monthly total and the account limits may reach `min(budget in force, ceiling) − claimed`.
- `open` = over every month not closed: the largest of `planned`, `wanted` and `granted`, less `booked`. The guard's
  money received becomes `received − open`.
- A booking is a ledger row of the new kind `shared`. It lowers `received` and `open` by the same amount in one
  transaction. So what the guard sees does not move, and nothing is counted twice or not at all.

**The turn of the month.** The money for the next month comes about five days early, and part 41 moves the campaigns' end days with
whatever is free. So the next month's share is kept free from the moment its money is there: `view` asks part 41
`paidThrough(tx)`, and a paid month without a row counts with this month's share. The row itself is written at once, `planned` with
the new share, `wanted` with the smaller of old and new. At 12:00 UTC on the first, `wanted` becomes `planned`.

**Granting.** A higher `wanted` first makes room: part 41 splits its account limits again. Then, under the locks of
part 41 (order: `ads_settings`, `ads_months`, `ads_funding`, then `finder_shares`), the row gets the smallest of `wanted` and

1. `min(budget, ceiling)` less, for each advertising account, the larger of its limit and what it has spent and can still
   spend this month; and
2. `received` less what the managed accounts have spent and can still spend up to their end days, less what the
   **other** rows keep open and what this row has granted and not booked yet. No managed account: 0. Not known: nothing is granted.

The same sum is made when the budget, the ceiling or the money falls; then `granted` falls too, never under `charged + reserved`.
What is not free now is tried again each day. Running advertisements get smaller through part 41's rules (TADP, once a day after
the figures); without them only the watchdog holds the limit, by pausing. For an order that starts both, the share is granted before
any advertising account gets a limit.

**One approach.** Hold the price (`reserved + price ≤ granted − charged`, in the row lock) → act → `charged`
when the mail server took the letter or the call entry stands in the CRM → or release. A letter whose fate is
unknown (4.6) is **not** charged: that is our loss. Follow-ups cost nothing. Once a day, and when the order
stops, `charged − booked` is written to the ledger in one row per day.

**Booking does not hang on our own switch.** Closing, booking and settling run under the feature key of the money
(`advertising.funds`), not under `finder.core`: else staff who switch lead finding off would leave approaches unbooked and
part 41 would pay that money back. Before TADY plans a refund or deletes a tenant it calls `settle(tx)` of the share port
and waits while a hold is open.

**At the end.** Month over: `granted` falls to `charged`; the rest is money of the tenant again and carries
over by part 41's own rule. Stopped: the same within a day; part 41 plans the refund 30 days after a stop, or 7 when the
tenant asks for it now. A dispute lowers the money received: grants fall to what is free, never under what was charged;
if the ledger then lacks money for approaches already made, the gap is our loss (`absorbed`), as with advertising.

**The owner's company** is tenant number one and uses the same order. It need not pay itself: staff put money
in with the ledger's own correction (`funds.adjust` of TADY **[41]**), which counts as received and is never
paid out.

**Why no second balance.** Rejected: moving the share out of the funds and the rest back. It strands money
when an order stops, and part 41 would turn an overlap into our loss and lend the same money twice. Also
rejected: booking an approach as spending of a pretended advertising account. The guard does not see it.

**What it costs us.** The price is ours to set; what we pay for AI is counted apart and has its own brake:
each AI call is reserved before it is made, in one locked row per tenant, month and purpose, and settled once by the number
of its reservation. A month's `work` never costs more than 40 % of its granted share (staff setting), at a dollar rate frozen in the
share's row. Making the plan comes before any share is known, so `plan` has an allowance of its own: 1 US dollar per tenant
and month. Lead finding does not eat the tenant's daily AI allowance
(`aiRequests`), which all its AI features share.

Rough figure: three websites read and one letter written are about 8 US cents per approach, at 4 and 20
dollars per million tokens (the price in the old design's notes; TLFW measures the real one).

### 4.4 Finding and fitting

**Catalogue.** Once a month a program outside the app reads the new release, keeps the countries that are
open for at least one channel (section 6; eight today), drops places with a confidence under 0.6, closed
ones, and rows of AllThePlaces, and writes small packed files, one per map
square of at most 5,000 places, to the file store under a key without a tenant. One database row names the
release in use; changing it swaps the catalogue in one moment. The one before is kept for a way back. So
the app reads a few files of about 200 kB per search, the database does not grow, and no tenant's search is
seen by anybody.

An e-mail address in the open data is **not** taken over. Addresses are read from the business's own
website, because Canada asks for proof of where it was published, and because it is fresher.

**Same business.** One function, `keysOf`, is used everywhere, also for stops. It gives every key there is, of four kinds: domain,
e-mail address, telephone number, name with postal code. Shared domains (free mail, marketplaces, social networks) give
no domain key. One equal key means the same business. A key carries the number of the rules it was made by, and every question asks the
keys of all rules ever used: else a new list of shared domains would make old stops unfindable.

**Known already.** Before a prospect is chosen, the CRM is asked by domain, address and telephone number
through the record store as the automation's role. Found: `known`, never approached. When a record type is
large and the field has no index, the answer cannot be had in time: the tenant's lead finding waits and
staff get the task `known_check_slow`.

**Reading.** At most 4 pages: the first page and those whose address or link text says contact, about or
services. Two seconds between two pages of one host, over all tenants. Script-only sites, logins, blocks and
"no robots" mean: not read, `unreadable`, next one.

**Fit.** The plan has at most five questions with yes or no. The AI answers each and must quote the page;
code checks that the quote is there. No quote, no answer. The score is a sum of the plan's weights. The AI
never says "good lead", and never chooses.

**A site that says no.** If a page says that advertising is not wanted, in any of the languages we work
in, the prospect is `refused` with `said_no`. A list of phrases finds the usual ones and the AI is asked for
others; either is enough, and here the AI needs no quote. Only a phrase of the list also stops the business for every tenant:
a stop for ever does not rest on what a model said.

### 4.5 Writing

**From where.** A mailbox the tenant connected in the inbox (it exists in `main`), chosen once for this use
with `finder.mailbox.choose`. We advise a mailbox on a second domain, so that complaints cannot hurt the
company's daily mail.

**How many.** Per mailbox and day: 5 on the first five days on which letters really left, 5 more after each five such days, at most
30, follow-ups included. A mailbox that rested four weeks starts again at half. The number is counted in the claim, not when the day is
planned: letters that piled up behind a weekend or an approval do not all go at once. That is about 660 letters a month at full speed, roughly 400 businesses. The inbox's own caps (60 an
hour, 400 a day) count only the inbox's mail; these letters come on top and are few.

**When.** Monday to Friday, 08:00 to 17:00 where the recipient is, 3 to 12 minutes apart, not on public
holidays of a short list per country.

**What.** The AI writes at most 120 words from: the plan's offer, facts of the tenant's knowledge base by
their id, and one quoted fact from the prospect's website. A fixed part is added by code: the tenant's legal
name and postal address, why they get this and where the address was found, the link to stop. The checker
(9.5) refuses a letter with a claim that has no source, a price not in the knowledge base, a false "Re:", a
link other than the tenant's own, more than one link, any attachment or picture, or too many words. Refused
twice: this prospect gets no letter.

**No tracking.** No hidden picture and no counted links: whether a letter was opened says little, harms
delivery, and needs consent in much of Europe.

**The second letter.** After five working days without an answer, in the same thread. Then never again.

**Brakes on the mailbox.** From 100 letters on: 8 or more of the last 100 came back, or 10 or more of the last 200 recipients
said stop: the mailbox pauses and staff get a task. Counting starts anew when staff end the pause. (Without a least
number and a distance from chance a healthy mailbox with 2 % returns would have paused in a third of all cases; simulated with 600
letters.) Two refusals by the tenant's mail server for reasons of reputation: pause at once. **A mailbox we cannot read
does not write**: when its last good reading is more than an hour old, nothing leaves, because we would not see a "no".

**What the mail companies say.** Google and Microsoft forbid unsolicited *mass* mail; both allow a business to
write to a business. Few letters, one by one, with a real sender and a stop link is on the right side as we
read it, but a company can still lose its mailbox. The tenant is told this in the terms, and it is why the
numbers are low. C20 is the owner's choice of a better way.

### 4.6 Killed half-way, or run twice

- **A day** is one row per tenant and date with a step, a lease and a cursor. Running it twice finds the
  row taken or the step done. A dead job's lease ends after two minutes and the next one goes on.
- **A prospect** moves through states in one transaction each. Reading and thinking may be repeated: they
  change nothing outside.
- **A letter** has its `Message-ID` before it is sent. States: `draft` → `ready` → `sending` → `sent`. **The claim** is one
  transaction, in this order: lock `finder_settings` (mode, pause, mailbox, keys, today's number and the time of the last letter are
  read there and then); lock the prospect and the letter; the order runs; no answer or stop has come (the inbox's tables are asked
  in the same transaction); `checkApproach`; the hold; `sending`; and as the very last statement `takeApproach`, which claims the business
  over all tenants. A platform table may live in another database and commits by itself, so everything that can say no comes before it.
  Sending happens outside. A letter still `sending` after ten minutes is `unsure`, the prospect with it, and is **never sent
  again**: mail servers cannot be asked, and a second letter is worse than none. An answer to it still finds its prospect.
- **Try again** after a clear temporary refusal: the prospect's own claim and its open hold count as a yes, not as `recent`.
- **A call entry** is made with a `commandId`: the record store makes it once.
- **Money**: one hold per approach, one ledger row per tenant and day (`finder:<day>:<n>`), both unique keys.
- **Stops** are written in the request that brings them, with the mark on the link in one transaction, before the page says
  thank you.

### 4.7 What an answer means

`finder.link` finds the prospect of an answer and reads the stored text itself. It runs with the inbox's feature key, not with
`finder.core`, and goes on from a stored place, so that nothing is missed while lead finding was off.

- **A stop or a refusal** ("ta bort oss", "nej tack", "not interested"; lists in the five languages): a stop for all tenants. The inbox's own stop words
  are English and count only when they are the whole message, so they are not enough.
- **Anything else**: this tenant writes no more, and no other tenant approaches the business for 12 months. We cannot be sure that
  a text we do not understand is not a "no".
- An answer that is neither stop nor refusal counts as a **lead**; the others only as answers. Else a sharper letter that
  annoys more people would look like the better one.

## 5. The approach guard

Pure rules in `@erp/finder` (`mayApproach`), and two database steps: `checkApproach` asks everything and changes nothing;
`takeApproach` claims. Nothing may send or hand over a prospect without both; a check in `pnpm check` keeps it so.

Asked in this order; the first no is the answer, and it is written to the journal:

| Question | No is |
| --- | --- |
| Everything, this channel, this country and this tenant switched on? | `switched_off` |
| Did this business say stop, to anyone, ever? | `stopped` |
| Did its website say no? | `said_no` |
| Country known, and the same from address, telephone and domain? | `country_unknown` |
| Country open for this channel (section 6)? | `country_closed` |
| Legal form allowed there? | `legal_form` |
| General address, not a person's? | `address_kind` |
| Proof of where the address was published, not older than 30 days? | `no_evidence` |
| In the tenant's CRM? Asked at most ten minutes before | `known` |
| Approached by this tenant in the last 12 months (this very prospect with an open hold excepted), by any other in the last 14 days, or answered anybody in the last 12 months? | `recent` |

- **Legal form.** `legal_person` when the name has the country's ending for one (AB, Oy, AS, Ltd, SARL,
  Inc, LLC and the others of a list per country), when the website shows a company number of the right kind,
  or when Norway's register says so. What the AI reads can only make it stricter (`sole_trader`, `unknown`). A Swedish number that is a personal number means `sole_trader`, and the
  number is not stored. Nothing found: `unknown`. Only the United States and, with proof, Canada allow
  `unknown`.
- **General address.** The part before the @ is on a list per language (info, kontakt, contact, office, mail,
  sales, hello and so on), and the domain is that of the website. Everything else counts as a person's.
- **Two countries.** When address and telephone point to different countries, both must allow it.
- **Staff can only tighten**: close a country, a channel, a trade. Opening one needs a release with the source
  that was read. A setting that opened Germany by a slip would be a breach of law on the same day.

## 6. The law, and how sure we are

Read on 22 December 2026. This is reading, not legal advice; a lawyer checks it before the first letter
(39-1). **The old branch holds no research on this**: its design leaves the law to each tenant and names no
source. Sureness: **P** read on the official page; **S** read on another page or an unofficial copy of the
law; **X** only seen in a search result.

### 6.1 First e-mail, per country

| Country | General address of a company | Named person | Sole trader | Sure | Here |
| --- | --- | --- | --- | --- | --- |
| Sweden | allowed until they object; a working stop address is a duty (Marketing Act 19 to 21) | not settled | needs consent (our reading) | P | open |
| Finland | allowed until they object | needs consent unless the job is about it | needs consent (our reading) | P | open |
| Norway | allowed until they object | needs consent | needs consent (our reading) | P | open |
| France | outside the consent rule | allowed until they object, if it is about their work | not said | P | open |
| Ireland | allowed until they object | the same, for work addresses | the same | P, the text as made in 2011 | open |
| United Kingdom | allowed until they object | the same at a company | needs consent | P | open |
| United States | allowed until they object, for everybody (CAN-SPAM) | the same | the same | P | open, also `unknown` and `sole_trader` |
| Canada | only with consent; publishing the address openly, without a refusal, counts as consent for what concerns their role; we must prove it | the same | the same | P for the guidance, the law's text not read | open with proof, also `unknown` and `sole_trader` |
| Belgium | allowed for general addresses | needs consent | needs consent (our reading) | S | closed, first to look at |
| Netherlands | only an address published for that purpose | the same | the same | S | closed |
| Denmark, Germany, Austria, Spain, Italy, Poland | needs consent | needs consent | needs consent | P for Austria, Spain, Italy; S for the others | closed |
| every other country | not looked at | | | | closed |

### 6.2 Calls by a person

Open: Sweden, Finland, Norway, France (all P) and the United States (S, a copy of the federal rules), companies
with a proven legal form only. Closed: the United Kingdom (its two registers of objections must be checked first
and we have no access), Ireland (mobile numbers need consent, others a register), Germany (at least presumed
consent), Austria, Poland, Canada (callers must register; X), every other. Never an automatic dialler, never
an artificial voice: the United States counts both as needing written consent.

### 6.3 Data about people (GDPR)

- **Basis**: our legitimate interest in direct marketing (recital 47), with a written balancing test. The
  European Data Protection Board's guidelines of 10 November 2026 say it cannot be used where national law asks
  consent for the message (P). So the table above decides first.
- **Little data.** A company's general address and telephone number are not personal data as a rule; of a
  one-person company they can be. We treat all as if they were. Names of people are not kept: the reader returns
  none, and the checker refuses a letter that greets a person.
- **Telling them.** The law wants the business told who has its data, from where and why, within a month and
  at the latest with the first letter (Article 14). The letter says the main points and links to a page that
  says the rest. A prospect that is not approached within **28 days** is deleted, so none is kept a month
  without being told. The shared catalogue also holds one-person companies: its notice is a public page of the
  platform; whether that is enough for them is for the lawyer (Poland's highest court was strict on this).
- **Objection** is absolute (Article 21): section 5, `stopped`. Any answer at all also ends our letters.
- **Who is responsible.** For the letters the tenant, with us working for it; for the catalogue most likely
  ourselves. Our reading; for the lawyer.
- **United States**: the letter says that it is an advertisement and carries a postal address. Up to 53,088
  dollars per letter otherwise. California's rules on companies that trade in data may touch the catalogue (X).

### 6.4 What the platform already demands

The mail limits of the inbox, `email_suppressions` (the inbox asks it before each send), the hard limits of
part 43 ("never more than a set number of messages to one person in a day": here at most one), and the limits
of part 44 before each act. None is loosened. A stop is **not** written to `email_suppressions`: that list
also stops invoices and answers, which a customer still wants.

## 7. What the old design had, and what becomes of it

| Old part | Now | Why |
| --- | --- | --- |
| Planner, runner, learning as separate parts that meet in documents | **Kept**: TLFP, TLFS and TLFW, TLFN | Sections 15 and 16 want it |
| Tenants run it through `customize` procedures (R17); the template switches it on (R12, F3, track TLFX) | **Dropped** | Staff run it; tenants order |
| Workflow steps `leadfinderPlan`, `leadfinderRun` (R11) | **Dropped** | The same |
| Caps in the platform plan, own dollar ledger (R8, 4.7) | **Changed** | One order, one ledger, one guard. The reservation before each paid step is kept, for money and for AI cost |
| "Nothing on the tenant's invoice" | **Changed** | The owner: "A share of the budget" |
| Apify for Google Maps and 14 further sources, installation-wide leases for it (R5, R9, TLFM) | **Dropped** | Not the front door |
| `public` sources fetched once and shared; who asked stays private (R6) | **Kept, simpler** | The catalogue is one import; there is no shared cache with claims and generations |
| Website reading with the crawler of `main`, robots always | **Kept** (TLFW) | |
| Buying signals, people and their addresses, guessed addresses (TLFG, R23) | **Dropped** | Named people need consent in much of Europe; the notice within a month could not be kept |
| Paid lookups, technology and page-speed checks (TLFF) | **Dropped** | Nothing showed that they pay; a plan question can ask what a page can answer |
| The AI writes rules and quotes facts, never judges a lead (R18) | **Kept** | |
| The trained scoring models, the revenue-per-hour ranking, capacity of sales people (TLFK, TLFT) | **Dropped** | A weighted sum is enough to begin; part 44 improves the plan by results |
| Matching of the same business (R14, TLFI) | **Kept, simpler**: exact keys | Fuzzy names need a person for the doubtful cases |
| Do-not-contact lists (R22) | **Changed**: over all tenants | One stop is enough |
| Law left to the tenant, country packs filled in by a person (R19) | **Dropped** | "Customers only order"; we write the letters |
| Test groups, numbers versions (F6, TLFL) | **Dropped** | Parts 43 and 44 do this for every automation |
| `recordOutcome` as the way in for results | **Changed** | The inbox and the CRM say it; TADX no longer calls it (section 11) |
| Port of leadrank and the 98 % sameness measure | **Dropped** | Its method is kept out of this public repository, and its sources fall away. No file is taken |
| Never searched twice, never lost, killed runs | **Kept** (4.6) | |
| 17 tracks, 303 steps | 12 tracks, 141 steps | |

## 8. Data

Every `tenant.*` table: primary key starts with `tenant_id`, `tenant_fn.protect`, a line in `TENANT_TABLES`,
a row factory. Money is `bigint` minor units with `currency char(3)`. `created_at` and `updated_at` are
everywhere and not repeated. All tables are new: no online step.

| Mig. | Track | Table | Key | Columns | Restore |
| --- | --- | --- | --- | --- | --- |
| 3900 | TLFC | `platform.finder_catalogues` | `(release)` | `source text`, `state text` (`importing`, `ready`, `active`, `old`), `places bigint`, `countries jsonb`, `measured jsonb`, `imported_at`, `activated_at`; one `active` | no tenant |
| 3905 | TLFG | `platform.finder_known` | `(key_hash bytea)` | `last_at timestamptz`, `last_holder bytea`, `quiet_until`, `dead_at` (an address that does not exist), `stopped_at timestamptz`, `stop_how text` | no tenant id inside |
| 3905 | TLFG | `platform.finder_stop_links` | `(token_hash bytea)` | `tenant_id`, `prospect_id` (both emptied when the tenant is deleted: the link must still stop), `key_hashes bytea[]`, `used_at` | `RESTORE_OUTSIDE`, not restored |
| 3905 | TLFG | `platform.finder_switches` | `(key)` | `key` is `all`, `channel:<c>`, `country:<cc>`, `trade:<category>`; `off_at`, `reason`, `set_by uuid` | no tenant |
| 3906 | TLFG | `tenant.finder_approaches` | `(tenant_id, key_hash)` | one row per key; `prospect_id`, `channel`, `at` | keep |
| 3910 | TLFS | `tenant.finder_settings` | `(tenant_id)` | `state text` (`off`, `starting`, `on`, `stopping`), `mode text` (`automatic`, `approve`, `suggest`), `sells_to text` (`businesses`, `both`, `households`, null: not known), `sells_to_by text` (`ai`, `staff`), `channel_id uuid`, `sending_days int`, `last_sending_day date`, `mailbox_paused text`, `mailbox_counts_from`, `sender jsonb` (legal name, postal address), `callers uuid[]`, `bindings jsonb`, `run_role_id uuid`, `stopped_at`, `stopped_by uuid`, `stopped_by_staff boolean`, `stop_reason`, `version int` | keep |
| 3911 | TLFS | `tenant.finder_plans`, `tenant.finder_plan_versions` | `(tenant_id, id)`; `(tenant_id, plan_id, version)` | `status`, `current_version`; `plan jsonb`, `hash`, `source text` (`ai`, `staff`), `problems jsonb`, `by uuid`, insert only | keep |
| 3912 | TLFS | `tenant.finder_prospects` | `(tenant_id, id)`; unique `(tenant_id, key_hash)` (the first key) | `key_hashes bytea[]` (all, indexed), `plan_id`, `plan_version`, `place_id text`, `name`, `country`, `city`, `category`, `site text`, `email`, `phone`, `legal_form`, `evidence jsonb`, `answers jsonb`, `score int`, `state text`, `because text`, `type_id uuid`, `record_id uuid`, `expires_at` | keep |
| 3913 | TLFS | `tenant.finder_days` | `(tenant_id, day)` | `step text`, `lease_until`, `cursor jsonb`, `wanted int`, `counts jsonb`, `ended_because text` | keep |
| 3913 | TLFS | `tenant.finder_journal` | `(tenant_id, id)` | `kind text`, `subject text`, `reason jsonb`, `figures jsonb`, `before jsonb`, `after jsonb`, `by text` (`automation`, `staff`, `tenant`), `actor uuid`, `undo_of uuid`; insert only | keep |
| 3914 | TLFS | `platform.finder_tasks` | `(id)` | `tenant_id`, `code`, `params jsonb` (ids and codes only), `state`, `done_by uuid`; one open per tenant and code | `RESTORE_OUTSIDE`, not restored |
| 3920 | TLFM | `tenant.finder_shares` | `(tenant_id, month)` | `currency`, `rule int`, `share_bp int`, `usd_rate text`, `planned_minor`, `wanted_minor`, `granted_minor`, `reserved_minor`, `charged_minor`, `booked_minor`, `state text` (`pending`, `open`, `closed`), `set_by text`, `staff_bp int`; checks: `reserved + charged ≤ granted`, `booked ≤ charged`, none negative | keep |
| 3920 | TLFM | `tenant.finder_holds` | `(tenant_id, prospect_id)` | `month`, `kind text` (`letter`, `call`), `price_minor`, `state text` (`reserved`, `charged`, `released`, `lost`) | keep |
| 3920 | TLFM | `tenant.finder_costs`, `tenant.finder_cost_holds` | `(tenant_id, month, purpose)`; `(tenant_id, id)` | `reserved_micros`, `spent_micros`; `month`, `purpose`, `micros`, `settled_at` | keep |
| 3921 | TLFM | `platform.finder_prices` | `(plan_key, currency)` | `letter_minor`, `call_minor`, `set_by` | no tenant |
| 3921 | TLFM | `platform.finder_defaults` | `(key)` | `value jsonb`, `version int`, `set_by`; keys `share_rule`, `cost_share_bp`, `share_by_results`, `calls_per_day` | no tenant |
| 3925 | TLFW | `platform.finder_hosts` | `(host_hash bytea)` | `next_at` | no tenant |
| 3926 | TLFW | `tenant.finder_pages` | `(tenant_id, prospect_id, url_hash)` | `url`, `state`, `text` (at most 12,000 characters, emptied after the reading), `read_at` | transient |
| 3930 | TLFP | `tenant.finder_plan_runs` | `(tenant_id, id)` | `input_hash`, `state`, `attempts`, `plan_id`, `error` | keep |
| 3935 | TLFE | `tenant.finder_letters` | `(tenant_id, id)`; unique `(tenant_id, prospect_id, number)`; index `(tenant_id, message_id)` | `number smallint` (1, 2), `subject`, `body`, `checks jsonb`, `message_id text`, `state text`, `send_after`, `sending_at`, `sent_at`, `error text`, `version_label text` | keep |
| 3940 | TLFL | `tenant.finder_calls` | `(tenant_id, prospect_id)` | `type_id`, `record_id`, `caller uuid`, `outcome text`, `outcome_at` | keep |
| 3945 | TLFN | `tenant.finder_results` | `(tenant_id, prospect_id, kind)` | `kind text` (`answered`, `qualified`, `customer`), `type_id`, `record_id`, `value_minor`, `currency`, `at` | keep |
| 3955 | TLFZ | `platform.finder_totals` | `(tenant_id, day)` | counts per state, `charged_minor`, `currency`, `ended_because` | `RESTORE_OUTSIDE`, not restored |

`key_hash` is an HMAC with a secret made for this alone (`FINDER_KNOWN_SECRET`; it is never changed, because a stop
holds for ever, so no key that is rotated may serve), of each key of `keysOf` with the number of its rules. So the
platform table holds no readable business, and nobody can test a guess without the secret.

Nothing is `restore`: rewinding would forget stops and letters sent. `platform.finder_known` is outside a tenant's
restore on purpose, for the same reason.

Functions in `platform_api`: `finder_catalogue_active()`, `finder_catalogue_put`, `_activate`;
`finder_ask(key_hashes, holder, days)` and `finder_claim(…)` → `ok`, `recent`, `stopped`: the claim makes missing rows in key order,
locks all, reads, decides, and writes all or none; `finder_stop(key_hashes, how)`; `finder_quiet(key_hashes, until)`; `finder_dead(key_hash)`;
`finder_link_put`; `finder_link_stop(token_hash)` (stop and mark in one transaction); `finder_off(keys)`;
`finder_host_slot(host_hash, gap_ms)` → wait in ms; `finder_price_of(plan_key, currency)`; `finder_default(key)`.
They answer a word, never who else asked.

**Kept how long** (`finder.purge`, daily, 5,000 rows a slice): prospects never approached 28 days, and never one with a letter under way,
an open hold or an unknown fate (a claim is refused in the last day before the end); page text until
the reading, at most 2 days; bodies of letters 12 months; approaches, holds, results, journal 25 months; stops for
ever, as a hash. A prospect that became a lead lives on as the CRM record.

**Erasing one person** (T12I, not built): the tables with an address or a telephone number are listed for it in the
form its design asks; until then retention and the stop page do it.

## 9. Contracts

Names, members and meanings are fixed here.

### 9.1 The plan (`@erp/finder`)

```ts
export type FinderChannel = 'email' | 'call';
export type LegalForm = 'legal_person' | 'sole_trader' | 'unknown';
export interface FinderPlan {
  version: 1;
  /** BCP 47, language of the letters. */
  language: string;
  sellsTo: 'businesses' | 'both';
  /** 1 to 20, tried in this order. */
  searches: { key: string; categories: string[]; places: FinderPlace[] }[];
  exclude: { categories: string[]; names: string[]; domains: string[] };
  /** 0 to 5. `must`: a wrong or missing answer makes the prospect unfit. */
  questions: { key: string; ask: string; wants: 'yes' | 'no'; weight: 1 | 2 | 3 | 4 | 5; must: boolean }[];
  /** 0 to 1000. Below: unfit. */
  line: number;
  offer: {
    /** At most 300 characters each. */
    what: string; whyThem: string;
    /** Ids of knowledge items a letter may lean on, 1 to 10. */
    facts: string[];
    /** https, on a domain of the tenant. */
    url: string;
  };
}
export interface FinderPlace {
  country: string; region: string | null; city: string | null; postalPrefix: string | null;
  /** Around the middle of the city. 1 to 100, only with a city. */
  radiusKm: number | null;
}
export type FinderPlanProblem = {
  code: 'shape' | 'category_unknown' | 'place_unknown' | 'country_closed' | 'question_personal'
    | 'fact_unknown' | 'url_domain' | 'text_length' | 'too_few_places' | 'trade_refused';
  path: string; severity: 'error' | 'warning';
};
export function checkFinderPlan(value: unknown, ctx: FinderPlanContext):
  { plan: FinderPlan | null; problems: FinderPlanProblem[] };
```

At most 64 KiB. `question_personal`: a question about a person, health, belief, origin or money troubles of an
owner is refused by a word list and by the AI task's own rule.

### 9.2 A place, and the catalogue

```ts
export interface CataloguePlace {
  /** Stable over releases. */
  id: string;
  name: string; category: string; otherCategories: string[];
  country: string; region: string | null; city: string | null; postalCode: string | null; street: string | null;
  lat: number; lng: number;
  site: string | null; phone: string | null;
  /** Thousandths. */
  confidence: number;
  source: 'overture';
}
export interface CatalogueReader {
  release(): Promise<string | null>;
  /** Without reading the files: from the index of the country. */
  count(search: { categories: string[]; places: FinderPlace[] }): Promise<number>;
  /** At most 500 places a page, always in the same order for one release and salt. */
  page(search: { categories: string[]; places: FinderPlace[] }, salt: string, cursor: string | null):
    Promise<{ places: CataloguePlace[]; next: string | null }>;
}
```

Files: `p/finder/places/<release>/<country>/<square>.json.gz` and `…/<country>/index.json.gz` (squares, counts per
category, cities with their middle). A square is a web-map tile, zoom 8 to 14, cut until it holds at most 5,000
places. The file store has only tenants' files today (`adapters/object-store.ts`); TLFC adds `readShared(key)`
to the server's adapter, and writing exists only in the import program.

### 9.3 Arithmetic

```ts
export interface ShareFacts {
  staffBp: number | null; sellsTo: 'businesses' | 'both' | 'households';
  channels: FinderChannel[]; openCountries: number; matching: number; adPlatforms: number;
  budgetMinor: number; priceMinor: number; monthCapacity: number;
}
/** rule is the number in the table of 4.2, or 'too_small', 'capacity'. */
export function shareOf(facts: ShareFacts, rule: ShareRule): { shareBp: number; minor: number; rule: number | string };
/** Pure model of one tenant's share; the database code is tested against it. */
export function shareStep(state: ShareState, event: ShareEvent): { state: ShareState; refused: string | null };
/** Days on which letters really left. */
export function mailboxAllowance(sendingDays: number): number;
export function scoreOf(plan: FinderPlan, answers: Answers): { score: number; fit: boolean; because: string[] };
```

`scoreOf`: 1000 × weights of right answers ÷ all weights, rounded down; no questions: 1000. Equal scores are
ordered by a hash of the plan's id and the prospect's key, so that two runs choose the same.

### 9.4 The approach guard

```ts
export interface ApproachCase {
  channel: FinderChannel;
  countries: string[];          // from address, telephone, domain; empty: unknown
  legalForm: LegalForm;
  address: { kind: 'general' | 'personal'; domainIsSite: boolean } | null;   // e-mail only
  evidence: { url: string; seenOn: string } | null;
  siteSaysNo: boolean;
  today: string;
}
export type ApproachNo = 'switched_off' | 'stopped' | 'said_no' | 'country_unknown' | 'country_closed'
  | 'legal_form' | 'address_kind' | 'no_evidence' | 'known' | 'recent';
export type Duty = 'who' | 'postal_address' | 'where_found' | 'stop_link' | 'is_advertising';
export function mayApproach(c: ApproachCase, law?: LawTable):
  { ok: true; duties: Duty[] } | { ok: false; because: ApproachNo };
export interface LawRow {
  country: string; channel: FinderChannel; open: boolean; forms: LegalForm[]; duties: Duty[];
  sources: { page: string; section: string; read: string; how: 'official' | 'copy' | 'search' }[];
}
/** Everything the guard needs comes in: it reads no table of another track. `keys` from `keysOf`. */
export interface ApproachAsk {
  prospectId: string; keys: string[]; category: string; number: 1 | 2;
  known: { inCrm: boolean; askedAt: string }; case: ApproachCase;
}
/** packages/server/src/finder/guard/claim.ts. Reads only: switches, stops, the pure rules, known, recent. Also before a second letter. */
export function checkApproach(tx: TenantWriteTx, ask: ApproachAsk):
  Promise<{ ok: true; duties: Duty[] } | { ok: false; because: ApproachNo }>;
/** Claims: the tenant's own rows, then, as the last statement of the transaction, the claim over all tenants. */
export function takeApproach(tx: TenantWriteTx, ask: ApproachAsk): Promise<{ ok: true } | { ok: false; because: ApproachNo }>;
/** Makes the stop link of a prospect. */
export function stopLink(tx: TenantWriteTx, ask: { prospectId: string; keys: string[] }): Promise<string>;
export function recordStop(keys: string[], how: 'link' | 'answer' | 'caller' | 'staff' | 'site'): Promise<void>;
/** What the stop page shows. TLFS gives it. */
export function registerStopFacts(read: (db: TenantDb, prospectId: string) => Promise<StopFacts | null>): void;
```

If the process dies between the claim over all tenants and the commit, the business is blocked for other tenants for 14 days
with no letter sent. That is the safe side, rare, and accepted. A refusal never leaves that behind, because every refusal comes earlier.

### 9.5 Letters

```ts
export interface LetterDraft { subject: string; paragraphs: string[]; usedFacts: string[]; usedQuote: string | null }
export type LetterProblem = 'length' | 'subject_false_reply' | 'subject_length' | 'claim_without_fact' | 'price'
  | 'link' | 'greets_person' | 'pressure' | 'instruction' | 'language' | 'placeholder' | 'sensitive';
export function checkLetter(draft: LetterDraft, ctx: LetterContext): LetterProblem[];
/** Adds the fixed part; duties decide its lines. The result is what is sent. */
export function finishLetter(draft: LetterDraft, duties: Duty[], fixed: FixedPart): { subject: string; text: string };
```

### 9.6 Ports between the tracks

```ts
/** TLFS defines, TLFM gives. None registered: nothing is approached. */
export interface FinderMoneyPort {
  /** Read-only: for "may we?" and "how many?". */
  room(db: TenantDb): Promise<{ approaches: Record<'letter' | 'call', number>; because: string | null }>;
  hold(tx: TenantWriteTx, prospectId: string, kind: 'letter' | 'call'): Promise<{ ok: true } | { ok: false; because: string }>;
  charge(tx: TenantWriteTx, prospectId: string): Promise<void>;
  release(tx: TenantWriteTx, prospectId: string, lost: boolean): Promise<void>;
  /** The order runs and nothing of part 41 stopped it; else the reason. Asked in every claim. */
  running(tx: TenantWriteTx): Promise<string | null>;
  /** AI cost in millionths of a US dollar; null: the month's brake holds. 'plan' has its own small allowance. */
  mayCost(db: TenantDb, purpose: 'plan' | 'work', micros: number): Promise<{ id: string } | null>;
  /** Once per id; again changes nothing. */
  settle(db: TenantDb, id: string, realMicros: number): Promise<void>;
}
/** TLFS defines, TLFE and TLFL give. A new channel is one of these. */
export interface FinderChannelAdapter {
  channel: FinderChannel;
  ready(db: TenantDb): Promise<string | null>;      // null, or what is missing
  capacity(db: TenantDb, day: string): Promise<number>;
  /** From `chosen` to its own states. Calls checkApproach, hold and takeApproach itself, in its claim. `suggest`: writes, sends nothing. */
  approach(db: TenantDb, prospectId: string, mode: 'automatic' | 'approve' | 'suggest'): Promise<void>;
  /** What became of an approach whose hold is still open; for closing a month. */
  fate(tx: TenantWriteTx, prospectId: string): Promise<'open' | 'charged' | 'released' | 'lost'>;
  due(db: TenantDb, day: string): Promise<number>;  // follow-ups
}
/** TLFS defines, TLFW gives. */
export interface FinderReader { read(db: TenantDb, prospectIds: string[], deadline: number): Promise<void> }
export function registerFinderMoney(p: FinderMoneyPort): void;
export function registerFinderChannel(a: FinderChannelAdapter): void;
export function registerFinderReader(r: FinderReader): void;
/** TLFM gives, TADS and TADY take (section 11). */
export interface BudgetSharePort {
  /** After the locks on ads_settings, ads_months, ads_funding. */
  /** months: every month an account of the tenant is in now, 'YYYY-MM'; one, or two at a turn. */
  view(tx: TenantWriteTx, months: string[]): Promise<{ claimedMinor: number; openMinor: number }>;
  /** Books what is charged and closes what can be closed. 'open': a hold is still under way. */
  settle(tx: TenantWriteTx): Promise<'settled' | 'open'>;
}
```

Prospect states: `found`, `reading`, `read`, `fit`, `unfit`, `unreadable`, `chosen`, `waiting` (for staff), `approached`,
`unsure`, `answered`, `silent`, `stopped`, `bounced`, `refused`, `dropped`.

### 9.7 Procedures, keys, jobs, events

**Tenant** (`packages/api-contract/src/finder/`, scope `tenant`, grant `config.edit.workflows`, as advertising):

| Procedure | Effect | Input → output |
| --- | --- | --- |
| `finder.status` | read | `{}` → `{ state, because, needs: { code }[], share: { minor, currency } \| null }` |
| `finder.results` | read | `{ from, to }` (≤ 400 days) → `{ approached, answered, refused, leads, customers, chargedMinor, currency, perLeadMinor, perCustomerMinor }` |
| `finder.mailbox.choose` | change, tenant admin | `{ channelId \| null, sender: { legalName, postalAddress } }` → `{ ok }` |
| `finder.calls.outcome` | change, the caller or an admin | `{ recordId, outcome: 'reached' \| 'no_answer' \| 'meeting' \| 'not_interested' \| 'stop' }` → `{ ok }` |

No tenant procedure shows prospects that did not answer, plans, letters waiting, or the reason why a business was
left out. Each needs its row for the assistant (`defineRules`, part 46): `mailbox.choose` and `calls.outcome` are
`always` (a "stop" entered there cannot be taken back), the reads are `read`.

**Open pages** (no sign-in, in `OPEN_ROUTE_LIMITS`): `GET /api/finder/stop/:token` shows who wrote, which data we
have, from where, the rights, and one button; `POST` stops. The mail program's one-click `POST` does the same.
A `GET` never stops anything: mail scanners open links.

**Staff** (`admin.finder.*`, the four staff packages, each a thin call on `getTenantDb(tenantId)`, journal and
staff audit row for each change). No new permission: it is managed as one thing with advertising.

| Procedures | Permission | Track |
| --- | --- | --- |
| `tenant.get`, `.setMode`, `.stop`, `.start`, `.setCallers`, `.setSellsTo`; `tasks.list`, `.done` | `advertising.read`; `.manage` | TLFS |
| `plans.list`, `.get`, `.save`, `.preview`, `.launch`; `planner.run` | read; manage | TLFS, TLFP |
| `prospects.list` (states and reasons), `waiting.list`, `waiting.decide` | read; manage | TLFS |
| `journal.list`, `.undo` | read; manage | TLFS |
| `switches.list`, `.set`; `law.list` (the table with its sources); `stops.add` (by hand, for a request by letter or phone) | read; manage | TLFG |
| `share.get`, `.set`; `prices.list`, `.set`; `rule.get`, `.set` (every key of `finder_defaults`) | read; `advertising.money` | TLFM |
| `catalogue.list`, `.activate` | read; manage | TLFC |
| `mailboxes.resume` | manage | TLFE |
| `overview`, `mailboxes.list` | read | TLFZ |

Staff see the prospect's business data, because they answer for the letters. They see no lead's record and no
answer's text.

**Feature keys**, all start off: `finder.core` (needs `advertising.core`), `finder.email` (needs `inbox.email`),
`finder.calls`.

**Jobs**: a run takes at most 20 s, its work slices 14 s.

| Job | Queue | Started by | Does |
| --- | --- | --- | --- |
| `finder.day` | bulk | sweep every 15 min, tenants that are due | 4.1, one step a slice |
| `finder.read` | bulk | `finder.day` | Pages and questions of up to 3 prospects |
| `finder.letter` | automation | `send_after` reached | Sends one letter |
| `finder.plan` | automation | first start, new knowledge, monthly | TLFP |
| `finder.share` | automation, under `advertising.funds` | order events, daily | Decides, grants, books, closes months |
| `finder.link` | automation, under `inbox.core` | `inbox.message.stored`, daily | TLFN: answer to prospect, and what it means (4.7) |
| `finder.purge` | bulk | daily | Retention |

**Events**, ids and codes only: `finder.started`, `finder.stopped`, `finder.approached`, `finder.answered`,
`finder.share.changed`. TLFS defines them and sends the first two; TLFE and TLFL the third, TLFN the fourth, TLFM the
last. Notifications to the tenant's admins: a mailbox is needed, the mailbox is paused, the
monthly summary (one text with advertising's). To staff: tasks.

### 9.8 Steering by staff, modes, undo

`mode` as in part 41: `automatic` (default), `approve` (each letter waits for staff, `waiting.decide`), `suggest`
(prospects are chosen and letters written as drafts, nothing goes out). The claim reads the mode: a letter that stood ready when staff
changed to `suggest` becomes a draft again, and under `approve` it needs a recorded yes. The tenant never approves.

**Undo.** Undone from the journal: a share, a plan version, a mode, a switch, callers, a price. **Not undone, and
said so there:** a letter that was sent, a call that was made. Undoing a stop is not offered.

### 9.9 Versions (part 44)

Three registrations, because they have three units: `finder_plan` (unit: a tenant), `finder_read` (a prospect read) and
`finder_letter` (a letter pair). One automation for all would hide a worse plan, because both versions run the same one, and would let the reading
choose its own sample. Open parts, text only: their instructions.

- **Limits.** `never`: only what is fixed while a run lasts and what a sound version cannot touch: the prospect and the letter are those of
  this run, the text goes to nobody else. A stop, a switch, a missing hold or a "no" of the guard are **no** limits of the version:
  they change by others' hands while it runs, so the claim ends the run quietly. `output`: `checkLetter`, a quote that is not on the
  page. `most`: one message to one person in a day.
- **Figures.** Letter: a lead (4.7, not every answer) within 14 days after sending names the winner, counted 21 days after writing; a letter not
  sent within 5 days of writing is written again and counts for nobody; stops, fewer is better; the judge's grade is the early one. Reading: right answers by
  the judge. Plan: leads per 100 approaches of the tenant.
- Money, the law table, the guard, the numbers a day and the share are constants or staff settings and no part of a version.

## 10. What happens at 5,000 tenants, and the measurements

**Load.** If all 5,000 ordered it and approached 300 businesses a month each: 1.5 million approaches, about 68,000
on a working day; three websites read for each, three pages a website: 614,000 pages a day, 7 a second. One worker
reads about one page a second (two bulk slices of 8 pages in 14 s), so about 7 workers around the clock. At 1,000
ordering tenants, two. Letters: 2.4 a second in working hours, each a waiting connection.

Without a worker, the cron runs one job at a time for 20 s a minute. That carries roughly 60 ordering tenants
beside the rest. Above it the worker app must run, as for advertising (41-15).

**Rows.** Prospects not approached live 28 days: about 3 million. Approaches, 25 months: about 37 million, 300 bytes
each. Every query starts with the tenant and a state or a day; no list counts over all tenants except
`overview`, which reads daily totals. The catalogue is a few GB in the file store (estimate; TLFC measures it) for
all tenants together.

**The app's normal pages** ask this part nothing. Its work is on the queues `bulk` and `automation`, whose limits
per tenant exist. Measured with KLF10.

| KPI | Measures | Target | Track | Command |
| --- | --- | --- | --- | --- |
| KLF1 | Share, budget or money received exceeded, or one amount used by both sides, in generated histories with TADK's hostile platform: grants, raises, crashes, turns of the month in all zones, disputes, stops, keys switched off | 0 in 100,000 (model), 0 in 1,000 (database, killed jobs) | TLFM | `node tools/kpi/finder-money.mjs` |
| KLF2 | Approaches the law table, a stop, a switch or the 14 days forbid, in generated cases, 32 at once | 0 of 100,000 | TLFG | `node tools/kpi/finder-guard.mjs` |
| KLF3 | Letters sent twice, approaches charged twice or without a letter, answers lost, with kills at every point | 0 in 1,000 killed runs | TLFE | `node tools/kpi/finder-letters.mjs --only KLF3` |
| KLF4 | From the click on stop until no letter can leave, any tenant | ≤ 5 s, and 0 after it | TLFG | `node tools/kpi/finder-guard.mjs --only KLF4` |
| KLF5 | Businesses (20 descriptions, 10 of them selling to businesses) that get the right side and, if right, a valid plan with no person | ≥ 19 of 20 | TLFP | `node tools/kpi/finder-plan.mjs` |
| KLF6 | Answers of the reader on 100 stored sites: quotes on the page; right answers; names of people returned | 100 %; ≥ 90 %; 0 | TLFW | `node tools/kpi/finder-read.mjs` |
| KLF7 | Letters that pass the checker at the first try; refused letters sent; letters without every duty | ≥ 95 %; 0; 0 | TLFE | `node tools/kpi/finder-letters.mjs --only KLF7` |
| KLF8 | From the arrival of an answer to the lead with its origin | p95 ≤ 5 min | TLFN | `node tools/kpi/finder-results.mjs` |
| KLF9 | 5,000 tenants, of them 1,000 ordering, one working day in simulated time: days finished, workers needed; the cron's largest number | 100 % with the workers named above | TLFZ | `node tools/kpi/finder-scale.mjs --only KLF9` |
| KLF10 | p95 of `records.list` and the home page while KLF9 runs, against none | ≤ 1.05 × | TLFZ | `… --only KLF10` |
| KLF11 | Leaks: K1, K2, job isolation; what a tenant can learn about others from `finder_known` (TLFG) | 0 | every server track | `pnpm verify` |
| KLF12 | From a switch (one tenant; everything) to the last letter | ≤ 60 s, at most the one already going out | TLFG, TLFZ | `node tools/kpi/finder-guard.mjs --only KLF12` |
| KLF13 | One catalogue search (count and first page), a city, a warm file store | p95 ≤ 2 s; how many places have a site or a telephone number per country is recorded without a target | TLFC | `node tools/kpi/finder-catalogue.mjs` |
| KLF14 | Same plan, catalogue and pages, other order or choice | 0 of 1,000 | TLFS | `node tools/kpi/finder-run.mjs` |

Two figures exist only with real recipients and are counted from the first letter: answers per 100 businesses and
the price of a lead. No target is claimed.

**Switching off, without a deployment.** One tenant: `tenant.stop`, the tenant's own stop of the order, or
`finder.core` off for it. All: `switches.set all`. The guard reads the switch in the transaction that lets a letter
go. A feature key takes up to 30 s for requests and until the next run for jobs; and an event queued for a feature
that is off is dropped, not kept (`packages/jobs/src/run.ts`). So the switch is the brake and the key is not.
Money and answers are worked off under other keys (4.3, 4.7).

## 11. What this part asks of others

Written out for the running sessions in `autobuild/specs/part-39/HANDOVER.md`. If a track is past the step when it
reads this, TLFM or TLFN makes the change itself.

| Track | Ask | Steps, not built yet on 22 December |
| --- | --- | --- |
| TADY | Ledger kind `shared` (never above 0), and `receivedMinor`, in `ledgerView` **and in the port's `view`**, also less `shared`; `paidThrough(tx)`; refund and deletion call `settle(tx)` first; renewal of a tenant without managed account | TADYS09b, S10, S11, S13b; the check in 4105 is not merged |
| TADS | `BudgetSharePort` in the guard's input and in the split of account limits; the collected part includes the share also when no managed account exists; a share change splits again | TADSS12, TADSS13 |
| TADS | The lock order gets `finder_shares` after `ads_funding` | TADSS15 |
| TADS | `advertisingStopped(tx)`; `adsNeeds(tx)`; `registerNeeds` takes a need without a platform | TADSS13, TADSS19, TADSS25 |
| TADS | The terms text names lead finding: we write to businesses in the tenant's name, from its mailbox | TADSS19 |
| TADA | Its split and choice of platforms use the budget less `claimed` (Q41.1409, Q41.1410), else its first run is refused `over_budget`; a share change is a cause `budget` (Q41.1424); `gatherBrief`, `readBusiness` and the number of usable platforms are exported | not started |
| TADP | `split_accounts` divides the budget less `claimed` (Q41.1320) | not started |
| TADI | Nothing: `recordOrigin` with a source of ours is what its spec already offers | not started |
| TADC, TADV | Nothing. TADC sends only origins that hold a click id; the public report of TADV stays advertising only | |
| TADX | Its step 7 (`recordOutcome` for part 39) falls away | no spec seen |
| TADO | Its overview shows a tenant's share | no spec seen |

Of the inbox (TINB, TINB2) TLFE changes three places, after TINB2 is in `main`: an optional header list in
`inbox/email/mime/build.ts` and its message type, an exported way to send one letter through a channel, and a hook
where `processEmail` (`inbox/email/poll.ts`) recognises a returned letter, whose details it throws away today.

## 12. Tracks

| Track | Holds | Needs | Steps |
| --- | --- | --- | ---: |
| **TLFK** | Kernel: `packages/finder` (`@erp/finder`): plan, share, score, approach guard, law table, letter checker | this design (TLFR) | 14 |
| **TLFC** | Catalogue: `tools/finder/`, `packages/server/src/finder/catalogue/` | this design (TLFR) | 11 |
| **TLFG** | Approach guard in the database, stops, switches: `…/finder/guard/`, `routes/finder-stop.ts` | TLFK | 12 |
| **TLFS** | Server core: settings, plans, prospects, day, journal, staff procedures: `…/finder/{core,plans,run}/` | TLFK, TLFC | 17 |
| **TLFM** | Money: `…/finder/money/` | TLFS, TADS, TADY | 15 |
| **TLFW** | Reading websites: `…/finder/reading/`, AI task `finder.read` | TLFS | 11 |
| **TLFP** | Planner: `…/finder/planner/`, AI task `finder.plan` | TLFS, TADA | 10 |
| **TLFE** | Letters: `…/finder/letters/`, AI task `finder.letter` | TLFG, TLFW, TINB2 | 17 |
| **TLFL** | Call list: `…/finder/calls/`, `templates/crm/finder/` | TLFG, TLFW | 7 |
| **TLFN** | What it brought, and the monthly share by results: `…/finder/results/` | TLFE, TLFM, TADI | 10 |
| **TLFV** | Versions: registration with part 44 | TLFN, TLFP, TSI1 | 8 |
| **TLFZ** | Staff overview, the whole from order to customer, scale | TLFN, TLFL, TLFP | 9 |

**141 steps.** At once: TLFK, TLFC. Then TLFG and TLFS; then TLFW, TLFP, TLFM; then TLFE, TLFL; then TLFN; then TLFV
and TLFZ. The smallest useful whole is TLFE with a staff-written plan and TLFM. If TSI1 lands first, its check
(`automations-registered`) asks every file that calls the model to be registered or excused: TLFW, TLFP and TLFE then
add an exception that names TLFV, and TLFV removes it.

**Fable** (COORDINATION section 13) is asked for six times: this design (point 4); TLFG and TLFS, one review each before
the merge (point 1: a table over tenants, an open page, staff access); TLFM (point 2) and the share arithmetic of
TLFK (point 2), one each; TLFV (point 3), one. All other reviews are Opus at high effort: the other tracks add procedures
under grants and permissions that exist, each with its cases in K1 and K2, and change no rule of who may do what.

**Shared files**, one line or entry each: `tools/checks/layout.mjs`, `.dependency-cruiser.cjs`, `pnpm-workspace.yaml`,
`pnpm-lock.yaml`, `packages/config/src/features.ts`, `packages/server/src/{ai/tasks,jobs/index,procedures/index,routes/index}.ts`,
`middleware/route-limiter.ts`, `packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts`, the client-role lists,
the contract and admin indexes. The check `no-crm-code` refuses the words company, contact and deal in code and strings of
`packages/`: say `legal_person`, `approach`, `business`.

## 13. What stays open for the owner

`docs/OPEN_QUESTIONS.md`, each with the default that is built: **C19** the price per business approached. **C20** mailboxes:
the tenant's own, or bought and run by us on separate domains. **C21** whether letters go out by themselves once a lawyer
has agreed. **C22** who makes the calls. **C23** no Google Maps through Apify.

## 14. Stand-ins, and lines for `docs/HUMAN_TODO.md`

Built and tested without any account: a small catalogue of 20,000 invented places in five countries; a gate that answers
with 100 stored, invented websites; a mail server of the inbox's tests; the model stand-in; TADK's simulated platform;
ports with a stand-in for the money.

- **39-1** A lawyer reads section 6, the letter's fixed part, the stop page, the balancing test, the roles, and the terms.
  Until then `FINDER_TERMS_READY` is not set and nothing goes out in production.
- **39-2** Set the prices (C19).
- **39-3** The catalogue needs the file bucket of item 2.11, and once a month the import (workflow `finder-catalogue`, started
  by hand the first time).
- **39-4** A public page: which open data we hold, from where, how to be removed; with the credit "Overture Maps Foundation,
  overturemaps.org".
- **39-5** Run the worker before about 60 tenants use it.
- **39-6** One letter to ourselves from a real mailbox at Google and one at Microsoft: `node tools/finder/live-letter.mjs`.
- **39-7** At go-live Claude makes `FINDER_KNOWN_SECRET` once and stores it with the other keys. It is never changed.
- **39-8** Later: access to Sweden's company data (free, on request), so that more Swedish companies are recognised.

## 15. Isolation, permissions, and what is examined

New attack cases: every procedure and job with another tenant's prospect, letter, plan or mailbox; a mailbox of another
tenant; a stop link used twice, changed, guessed; 32 tenants claiming one business; a tenant that measures from answers or
time whether another approached somebody (it sees only the count of its own approaches, once a day); staff procedures
without each permission; a website that gives the AI orders, asks for other tenants' data, or hides text; an answer with a
forged `In-Reply-To`: it links only inside the same mailbox and only to a letter that mailbox sent.

`systemPolicy()` gets no new importer: records are read and made as the role in `run_role_id`. No frozen contract
changes, except lists that grow (tables, grants, keys, procedures, open routes); each is recorded in `docs/DECISIONS.md`.

**What people notice:** nothing until staff switch it on. Then a status and results beside advertising, and leads that
arrive in the inbox like any other.

## 16. Screens

None is needed to run it, except the stop page: plain, in the recipient's language, from the design system's own
styles. For `autobuild/UI_DEFERRED.md`: on the tenant's advertising page "found for you" with the figures of
`finder.results` and "connect a mailbox"; the caller's list; for staff the tenant's page, letters waiting, the law
table, switches, prices, the overview.

## 17. Not verified

- How many places in Sweden, the United States and the other countries have a website or a telephone number. TLFC measures
  it in its first step; if fewer than a fifth have a website in a country, it is reported to the chain before the rest.
- The size of the packed catalogue, and the AI cost per approach: estimates.
- How often businesses answer. No source was looked for.
- Everything marked S or X in section 6; the text of Canada's law; calls in Denmark, the Netherlands, Belgium, Spain,
  Italy; state laws in the United States; whether a recipient's own country's law always applies (assumed).
- The written terms of Microsoft for its mail (an older copy was seen).
- What part 41 has not built: everything marked [41].
