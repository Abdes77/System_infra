# TWS8: where the spec and the code differ

Compared on 31 December 2026: branch `claude/final-build-tws8-f` at `06fb13d152` (TWS1 to S10, TWS18), and `origin/main` at `2efc83bb8f`. The code wins. autobuild/SPEC.md was corrected in names and signatures only; those lines are marked **SPEC**.

## The door (TWS18)

| The spec says | The code has | What the briefs do |
| --- | --- | --- |
| `Ticket { id, command, door, versionId, pageKey, sectionId }` | also `digest`, a keyed hash of the words sent with it | **SPEC.** S01b claims with `id: <site id>:<digest>` |
| "The ticket's own id is the command id" | `ticket.command` is; `id` is new for each ticket, also for the one that replaces a used one. By `id` a repeated sending would be stored twice | **SPEC.** `site_entries.command_id` is `ticket.command` (S01a) |
| `confirm` answers `{ …, ticket }` | `{ ok: false, status: 200, code: 'confirm', ticket, repeat, place, body }` | **SPEC.** S01b's page shows `body` and `place` |
| "Sent twice, stored once" by the command alone | Other words with a used ticket are `key_reused`; by the command alone the corrected words of a person who went back would be lost | S01b: `claimCommand` with the digest, `askAgain`, never "sent" |
| The rule with numbers "an hour" | `{ window, max }`; a rule needs a line in `DOOR_RULES` and a driver in packages/server/test/sites/door/drivers.ts; `CALLER_KEEPS` names `form` already | **SPEC.** S01b adds both lines |
| "senders with script solve a sum" above the day's limit | `openDoor` takes the same rule with `proofAfter: 0`; `countDoor` counts and answers in one, it cannot only look | S04 counts after an entry was stored and remembers "over" in the process until the day ends; the number is not exact |
| Nothing on it | With `proofAfter: 30` most people without script are marked suspect once a busy site used the 30 (KWS9: 15 to 20 of 20) | As the spec wants it; an admitted limit, reported again by S06 |

## The website server (TWS1)

| The spec says | The code has | What the briefs do |
| --- | --- | --- |
| `registerSiteLoader(… load(site: LiveSite, …))` | `load(site: ShownSite, section: SiteSection, language)`; `SiteSectionRef` is gone | **SPEC.** No loader is needed here |
| Nothing on modes | `siteMode`: `open`, `presentation`, `pages`; in the page's data as `site.mode`. In `pages` a POST is 403 `{ code: 'site_presentation_only' }` as JSON before the route runs; `GET /_s/ticket` still gives a ticket | S01b: in `pages` the part draws no form but the sentence, and the refusal in serve.ts answers a browser without script with a page (TWS1 agreed: the body alone, by `Accept`); S02: the script says the sentence for the code |
| Nothing on a preview | `base.preview`; the address of a preview has `no-referrer`, so a sending from there is refused anyway | S01b: the form is shown, disabled, without `action` |
| `landing` from the `Referer` | After the confirm page the `Referer` is `/_s/form` | S01b: the confirm page carries the first one in a hidden field `from`, held to the same rule (the site's own host, cut by `visitorNow`) |
| `recordSiteOutcome` as the last word | It does not look whether the record still exists | S03: the entry's change holds the lead with `holdReadable` (packages/records, exported) |
| Order of locks not said | Withdrawal: visitor, then the list `entries`, `outcomes`; erasure: record, then the same list | One order, written in S01a: **person's key, visitor, lead, entry, outcome**, several entries by id. The first is an advisory lock that only part b of the job takes (S03). Entry before lead, or two passes over the entries, would deadlock with an erasure or a withdrawal (S05) |
| "a deleted record empties its entries" | `sites.forget` empties outcomes alone and is TWS1's | S05: a job of its own, `sites.entries.forget` |
| `eraseSitePerson` "a list" | `onSitePersonErased(key, erase)` in erase.ts, called in register.ts | **SPEC.** S05; it also looks for the keys of the record itself, so T12I calls the list before it empties the record |
| `fakeVisitors()` | packages/server/src/sites/testing.ts, for tests only, not exported | **SPEC.** S01a, S03, S05, S06 |

## The part (TWS7)

| The spec says | The code has | What the briefs do |
| --- | --- | --- |
| `PartDef` without `css`; `render` gets five things | also `css?`; `render` also gets `site`, `sectionId`, `page`, `heading`, `firstPicture`; `definePart` makes `texts` | **SPEC.** S01b, S02 |
| All scripts at most 15 kB | `doorClient` with altcha-lib is not in the script today; it adds about 2.4 kB gzip (measured) | S02 names the bytes |
| "refused by the check" for passwords and the like | No kind of question for them exists, so nothing but the words can ask for one | S02: a list of words in the part's own schema |

## Leads, binding, jobs

| The spec says | The code has | What the briefs do |
| --- | --- | --- |
| "The CRM template brings" the binding | A template holds configuration objects alone (`tools/seed/templates.mjs`); a setting lies in `module_settings` of a workspace or in a preset of a plan. Neither can come with a template | S03: the setting is there and null; null means found by the keys `lead`, `name`, `email`, `phone`, as the inbox and the schedule find theirs. The template brings it by its keys, for the workspaces of today too. templates/crm is not changed |
| `{ lead: { typeId, name, email, phone } }` | The person a lead is assigned to is a field, `assignee`, of the template's `lead`, no property of a record | S03: one more member, `assignee`, nullable |
| "Frozen clauses changed: none expected" | docs/contracts/permissions.md 6.1 names every file that may use the system policy, and packages/permissions/test/contract holds the list | **One is needed**: S03 adds `packages/server/src/sites/entries/records.ts`, with its line in docs/DECISIONS.md and its review; the store it gives has no `update` and no `remove` |
| A lead "with the same e-mail" | `ListQuery` has no `search`, and `indexed` does nothing for e-mail and phone: a filtered list reads every lead and is stopped after 2 s from 25,000 on. `tenant.search_index` holds both, and `afterSave` writes it in the record's own transaction | S03: the index names the ids, `getMany` gives the rows, every one is compared exactly; the look and the fixing are one change under the person's lock |
| "the same phone" | The record store keeps a number as it was typed, without blanks and signs: `+46…` and `0046…` are two texts. `normalizePhoneKey` gives nothing without a country code | S01a `phoneForms`: E.164 is written, both forms are looked for; without a country code the same digits are the same phone, and no country is guessed |
| Four columns of the entry's work not named | Needed: the command of the sending, the command of the lead's record, when it was told | S01a: `command_id`, `lead_command_id`, `told_at` |
| Job `sites.entry`, feature not said | A job whose feature is off is recorded as done without running; `ctx.commit` records the event as done, so a job killed after it never comes again | S03: feature `core`, account `records`; `ctx.commit` only for the change that ends the work. `sites.entries.resume` takes up what waited or gave up |
| A lead that a type refuses, or that cannot be found: not said | | The entry stays `received` with an `error_code`, is told to the admins and tried again; `failed` is only an end without a lead (`lead_gone`, `person_erased`, a closed booking), always `denied` and without a trace |
| A deleted or erased person's name, "nowhere" | The record store's own audit row, history and search index hold the fields of a lead | S05: message, answers and landing address nowhere; name, e-mail and phone only in the lead and those copies, which are T12I's |

## Gates and screens

| The spec says | Now | What the plan does |
| --- | --- | --- |
| S01 one step | The table touches packages/db and all that use it; the route a public door | Split into S01a and S01b. S03 stands before S02, so that page, form, entry and lead work after three steps |
| Kind "review" | ab.mjs has no such kind | S07 is `harden`, built on opus; its review is the one on Fable, which the track session sets just before the step |
| S04 on sonnet | | opus at high (plan review, finding 14) |
| "each builder report carries `Verify: exit 0`" | Order 1263; a line in a report proves nothing about the code | Package tests in the gate, in parts. S03, S06 and S08: the track session runs `verify-run.sh <step>` between build and gate, and the gate asks `verify-check.sh <step>`, which wants exit 0 on exactly the code that lies there. S03 has no package parts, for the whole run holds them |
| No screen (design part 45, section 16) | REQUIREMENTS section 23: screens are built with their feature; REQUIREMENTS 4.2: from blocks. The blocks for it are not there: main has names alone (`@erp/module-registry`, TBLK1), no view on the server (TBLK2), no button (TBLK3), no `list` with a source (TBLK5) | Rule R-A of part 60, section 11: registered, not coded. See below |

### The notices

| The spec says | The code has | What the briefs do |
| --- | --- | --- |
| The admins are told at most once a day with a number | The chain session (NOTES.md): with what was sent, readable. A notification's row holds ids and numbers alone; `bodyDetail` is asked only for a notification about a record the reader may read, is not told who reads, and goes into the instant e-mail (`notifications.deliver` hands `renderNotification` the tenant). The digest mails titles alone, a push has no text | S04: one more optional member of a kind, `openDetail`, asked only in `notifications.list`, for a reader with `customize`; render.ts and the two jobs stay |
| "the admins" | `tenantAdmins` are the holders of `manageMembers` | They get the number; the words are for those among them who have `customize` |
| One mark for "told" | | `told_at` belongs to `sites.entry_new` alone; the admins' notices are held by a `dedupeKey` with the UTC day, that of the day's limit by one of its own |
| Counted where staff look | `platform.usage_daily`, which `usage.daily` shows with every metric by its key; the fleet's alerts | S04: two figures, `site_entries_waiting` and `site_entries_stuck`, and the alert `site_entries_stuck`; no screen |

### The screen

Nothing of it is coded by hand, so there is no `NOT FROM BLOCKS` line. It is placed when TBLK5 is in main:

- **The page "Enquiries"**, a standard page `site_entries`: a `list` with `source` the view `sites.entries` (columns: when, page, kind, name, e-mail, phone, state, doubtful; filters: site, state, doubtful; sorted by when), row actions `sites.acceptEntry` and `sites.discardEntry` (`runOperation`, the second with its question), a tap opens a drawer.
- **The drawer**: `summary` with `source` the view `sites.entry` (kind `one`): the answers, the state, the lead with `openPage`.
- **At the lead**: a panel through `registerRecordPanel` with `blockPanel`, in the block `module_panels`: a `list` with `source` the view `sites.entriesOfRecord`, params `typeId` and `recordId`.
- **The setting** `sites.binding`: the settings registry, drawn by `/settings/modules/sites`, later by the block `settings`. No table and no form of its own.
- **Registered by S04**: the operations `sites.acceptEntry` and `sites.discardEntry`, when main is merged. The views can be registered only from TBLK2 on, because the check wants their procedures `views.sites.*`; they stand on `sites.entries.list`, `.get` and `.forRecord`.
- **Until then** a company reads and decides by the notice (with what was sent), the lead itself, the assistant and the procedures. The page is not needed to go live; it is owed with TBLK2, TBLK3 and TBLK5 (NOTES.md).

## Lines in files of other tracks

Agreed with TWS1. One line in a list, unless it says more.

| File | Whose | Step | What |
| --- | --- | --- | --- |
| packages/server/src/sites/register.ts | TWS1 | S01a, S05 | `onConsentBack('entries', …)`, `onSitePersonErased('entries', …)` |
| packages/server/src/sites/index.ts | TWS1 | S01a, S01b | the exports of entries/ |
| packages/config/src/site-limits.ts | TWS1 | S01a | `sites.entries_day`: key, default and member (three lines) |
| packages/server/src/sites/settings.ts | TWS1 | S03 | the setting in `defineModule(SITES_MODULE, […])` |
| packages/server/test/sites/{register,seams,store}.test.ts, apps/admin/test/{plans,tenant-plan}.test.tsx, packages/server/test/billing-stage/matrix.test.ts | TWS1 | S01a, S04, S05 | the expected lists |
| packages/api-contract/src/contract/sites.ts, packages/server/src/procedures/sites.ts | TWS1 | S04 | the member `entries` of the group |
| apps/site/server/routes/index.ts | TWS1 | S01b | the two routes |
| e2e/sites.spec.ts, e2e/db.ts (`removeSite`) | TWS1 | S01b, S06 | S01b: `sites.forms` among its `FEATURES`, for the example `consultancy` has a form then. S06, **more than a line**: the form in the test's document and its assertions; two tables more to clear, else the foreign key of `site_outcomes` refuses |
| packages/server/src/sites/serve.ts, packages/server/test/sites/order.test.ts | TWS1 | S01b | **the body of the refusal `site_presentation_only`**, by `Accept`, and a case for both |
| packages/server/src/notifications/kinds.ts, packages/server/src/procedures/notifications.ts, packages/server-admin/src/fleet/ | nobody's track | S04 | `openDetail`; one alert rule and its words |
| packages/server/src/sites/door/rules.ts, packages/server/test/sites/door/drivers.ts | TWS18 | S01b | the rule; **the driver, a function of its own** |
| packages/site/src/parts/index.ts, examples/samples.ts, client/modules.ts | TWS7 | S01b, S02 | the part, its sample, its module |
| packages/site/src/parts/legal/topics.ts, locales/{ar,en,sv}.json, examples/{craftsman,restaurant,consultancy}.ts | TWS7 | S01b, S02 | **more than a line**: a topic of the privacy text, the words, one section each |

## Answered by TWS1 (NOTES.md, 31 December 2026)

1. Every line above is agreed; e2e/sites.spec.ts keeps its one test and every assertion.
2. serve.ts may answer with a page: the body alone, by `Accept`; the place in the order, 403, `no-store` and the JSON stay.
3. Merge 13 of main is taken, merge 12 is not. S12 may repair anything in sites/; what it changes in `SiteRoute`, visitor.ts, outcomes.ts, erase.ts or register.ts is merged here before S03 or before S06, not in between.
