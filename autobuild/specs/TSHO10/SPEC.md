# Spec of track TSHO10: the chat knows the stock, chats are deleted, and figures per unit and search

Part 56 (`docs/design/part-56.md`; read D2, D9, sections 3, 4.3, 5 and 13).  Needs: TSHO1 (`showroomList`, `showroomUnit`, the parts, the pages *Showroom* and `/settings/showroom`), TWS13 (`sites.figures`, the page of a site's figures), TWS17 (part `chat`, 4575 `tenant.site_chats`, `POST /_s/chat`). Migrations 5663 to 5665. Feature keys `showroom.chat`, `showroom.figures`. Branch `claude/final-build-tsho10`.

Rules that bind every step: `CLAUDE.md`; sections 10, 13 and 14 of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`; one full `pnpm verify` in S13. Texts come from the catalog in every language file, neutral words only. Screens are part of the track. Nothing may stop a hosted app from starting when a variable is missing. **An account that does not pay** (`restricted`, `shut`): a job writes, sends and ends nothing and takes it up when the account is open again (`account: 'waits'`, TBUY6, Q49.99; whichever of it, TSAL0 and this track comes first makes it); only a job that writes down what has already happened outside, or stands among the exceptions, is `'records'`: the table in design section 5 classes each job.

## Where the track starts

- `packages/server/src/inbox/ai/tools/providers.ts`: `TurnToolProvider`, `TURN_TOOL_PROVIDERS` (one: `scheduleTools`), `ProvidedTurn`. The turn does **not** say which channel or page it is, and a provider **cannot** tell the guard which amounts are allowed.
- `reply/generate.ts` (`decideTurn`) calls `guardReply`; `guard/guard.ts`: `allowedAmounts` allows every amount the business side wrote **earlier in the conversation**, so yesterday's price passes today; `statedAmounts` and `guard/money.ts` read `$`, `€`, `£` and codes with English grouping only: "149 900 kr" and "149.900 €" are missed or misread.
- A website message: `inbox/widget/service.ts` → `stageInbound` (`inbox/stage.ts`, writes the text to `tenant.inbox_messages`) → `inbox/ingest.ts` (records of lead, conversation, message, previews). **Every website chat has a lead from its first message.**
- Nothing deletes a chat today. `store.remove` only marks a record; `record_versions` and the audit log keep the text, and the app's role may not change them. T12I (erasure of one person) is not built.
- `packages/country-packs` has no patterns of identity numbers.
- `pnpm ai:eval` knows the tasks of `AI_TASKS` (`packages/server/src/ai/tasks.ts`), none of the inbox.

## Reuse

All of the above; the module settings registry (`settings-module/modules.ts`); the robots TWS13 leaves out. No open source package.

## Requirements

**The chat knows the stock**
- **Q56.1001 The turn says more.** `ProvidedTurn` gets three additive members: `channelKind`; `site: { siteId, itemSlug: string | null } | null` (from `tenant.site_chats`); and `answered`, where a tool puts what it said: `{ amounts: Money[], numbers: number[], addresses: string[] }`. `decideTurn` hands `answered` to `guardReply` always.
- **Q56.1002 The provider** `showroom` (`inbox/ai/tools/showroom.ts`) when `showroom.chat` is on and the site has a part `stock`; in both modes, since it only reads. `POST /_s/chat` takes the additive field `item` (the last piece of the page's address); 5665 adds `item_slug` to 4575. A slug that is not public is stored as null.
- **Q56.1003 `find_units`** `{ filters?: { name, values }[] (at most 6), sort?, subject }` → at most 5 units `{ slug, title, facts (the card's), price, reserved, address }`, `total`, and the no-hit advice. Names are those of TSHO1's addresses (`q`, `maker`, `price_to`, `f_<key>` …), read by `readFilters`; what that would drop is `rejected` with the names that work. Answered by `showroomList` alone.
- **Q56.1004 `unit_details`** `{ slug? , subject }` (none: the unit of the page) → the facts, equipment, price, price before when there is one, reserved or not, address; `{ status: 'gone' }` for every other slug, whatever the reason. Answered by `showroomUnit` alone. An answer is at most 6,000 characters, its texts marked as data; at most 4 calls a turn.
- **Q56.1005 Prices of this turn only.** In a turn that has the provider: an amount in the reply passes only when it is in `answered`, in the settings, in the facts read in this turn, or in a message a **member** wrote. One from the AI's earlier replies no longer passes. A monthly cost never does.
- **Q56.1006 Numbers of any country.** `guard/amounts.ts` reads grouping by blank, narrow blank, point, comma and apostrophe, a decimal sign of either kind, the signs and words of every currency of the platform before and after, and "k" and "thousand" in the languages of the catalog. What cannot be read for certain is not allowed. In a turn with the provider a bare number of four or more digits passes only when it is in `answered.numbers`, the visitor's own words, the settings or the facts. All turns use it; the existing guard tests stay as they are.
- **Q56.1007 Addresses.** A reply may link exactly to the addresses in `answered.addresses`, whatever `allowedLinkDomains` holds, and to no other address of the site.
- **Q56.1008 A refused reply** becomes the existing handover. The prompt says only that the tools exist and that a chat reserves nothing.
- **Q56.1009** "You are talking to an AI" stays the setting there is. When it is off, the settings section says so.

**Identity numbers**
- **Q56.1010 Patterns are data.** The country pack's schema gets the additive member `identityNumbers`: at most 6 of `{ key, pattern, check: 'none' | 'luhn' | 'mod11' | 'mod97', date?: 'yymmdd' | 'yyyymmdd' }`, each with its source; `pattern` is of a small set (digits, letters, counts, separators), read by our own matcher in one pass, never a regular expression from data. A country without an official description found in S02 is left out.
- **Q56.1011 Masked before it is stored.** `maskIdentityNumbers(text, countries)` (pure, `packages/country-packs/src/identity.ts`) puts `•` for each digit and letter. It runs in `widget/service.ts` before `stageInbound`, on the text, the name and the file names: no table, preview, notification, log or model ever has the number. Patterns with a check run from all packs, those without only from the company's own country. No key switches it off. The page says that a number was hidden; the prompt says not to ask for it.
- **Q56.1012 Not too much.** Of 500 ordinary messages with phone numbers, prices, days and identifiers of units at most 5 are changed. Files are not read.

**Chats are deleted**
- **Q56.1013 The setting** `inbox.siteChatDays`, module settings, 7 to 365, default 90. It works while `showroom.chat` is on. The first deletion is at least 30 days after the key was switched on; the admins get a notice on the first day.
- **Q56.1014 Which chats go**: conversations of the channel kind `widget` whose last message is older than the setting, unless one of these is true: a member wrote in it; it waits for a member; a member pressed *Keep this conversation*; its lead has an identity of a channel that proves its keys (`leadPeople` of `inbox/lead-scope.ts`); a record other than conversations and messages points to the lead or the conversation.
- **Q56.1015 Really gone.** 5664 `tenant_fn.erase_site_chat(p_tenant_id, p_conversation_id, p_days)`, `SECURITY DEFINER`, fixed `search_path`, the only way: it asks channel, age (never under 7 days) and the reasons of Q56.1014 again **inside the database** and does nothing when one holds. In one transaction it deletes the records of conversation and messages, their `record_versions`, links and index rows, the rows of `inbox_messages`, `inbox_message_parts`, `inbox_threads`, `inbox_widget_sessions`, `inbox_ai_turns` and `site_chats`, empties `changes` in the audit rows of these records (the row, its time and actor stay), frees the files, and writes one audit row with ids and counts. A lead that has nothing else and that no member ever changed goes the same way, with its identities and keys. When T12I is in `main`, each emptied audit row also gets its line in `tenant.audit_redactions`, so that the chain still verifies. Audit months that are already archived keep their text until they expire.
- **Q56.1016 The job** `inbox.site_chats.expire` (feature `core`, daily, 200 a run, continued with `again`), safe to kill anywhere. The old token of a deleted chat answers as an expired one.

**Figures**
- **Q56.1017 The tables** 5663 as in the design: `showroom_days` (day, unit, `views`, `views_embedded`, `pictures`, `favourites`, `enquiries`), `showroom_searches` (day, site, `filters` in their fixed form, `searches`, `without_hit`), `showroom_chat_days` (day, `subject`, `answered`, `handed_over`). Restore kind `keep`; deleted after 25 months.
- **Q56.1018 Views.** After an answer 200 of a unit's page was sent, `apps/site` adds one in memory: not for a known robot, a page fetched ahead (`Sec-Purpose`), a preview, or `HEAD`. It is written every 10 seconds or 500 rows in one statement per company; a stopped process loses at most that, and the screen says "about". No request waits for it; a failed write changes no page.
- **Q56.1025 In another website** (TSHO9). A page of a unit sent inside a frame counts in `views_embedded`, never in `views`; the figures show it as a column of its own, "in another website". `countUnitView({ unitId, place: 'site' | 'frame' })` in `counting.ts` is called by the frame's route too, a line added by whichever track merges second. Under a frame nothing else is counted: no pictures, hearts or searches. The same setting (Q56.1021) holds.
- **Q56.1019 Pictures opened and hearts pressed** come by `POST /_s/seen { slug, what }` without cookie or identifier, only from such a press, at most 60 a minute per address held in memory alone. Enquiries are counted in the change that stores an entry whose `reference` is a unit (TSHO1, Q56.118). `registerFigureSource({ key, count })` lets TSHO5 add orders.
- **Q56.1020 Searches** count page 1 of an address with at least one filter. `q` is kept only when each word is a maker or model known to the company; else it is "other words". Price and usage go into steps. At most 500 different ones per site and day; the rest is "other".
- **Q56.1021 Off until a lawyer has confirmed it** (12.TSHO-1): views, pictures and hearts are counted only when the setting `showroom.countViews` is on. It is off, no company can change it (`tenantEditable: false`), and its default changes after the lawyer's answer. Searches, enquiries and the chat's subjects count while `showroom.figures` is on.
- **Q56.1022 Subjects of the chat**: a closed list `price`, `available`, `equipment`, `condition`, `payment`, `part_payment`, `visit`, `delivery`, `other`. The tools ask the model for `subject`; a turn without them counts as `visit` when it used the calendar, else `other`. Counted in the change that ends the turn.
- **Q56.1023 `showroom.figures`** `{ from, to (at most 400 days), siteId? }` (read): per unit views, those in another website, pictures, favourites, enquiries, orders when a source is there, and days for sale (from `for_sale_since`); the 50 most frequent searches and the 50 without a hit; subjects. Only units the caller may read, re-checked with the caller's own store; no sum tells of the rest. Never added to TWS13's visits. The unit list of TSHO1 gets views, enquiries and days of the last 30 days.
- **Q56.1024 Screens**: every state, 360 points, both directions, WCAG 2.2 AA; no line in `autobuild/UI_DEFERRED.md`. *Empty* says since when it counts.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KSHO15 60 questions about the stock, in 3 languages: right; a unit or price that is not in the tools' answer; identity numbers of 200 messages stored or sent | at least 95 %; 0; 0 | `pnpm ai:eval --task inbox.stock` (live and with the stand-in), `node tools/kpi/showroom.mjs --only KSHO15 --gate` |
| 1,000 amounts written in the ways of all currencies: read wrongly and let pass | 0 | `pnpm test packages/server/test/inbox/ai/amounts.test.ts` |
| 300 chats of every kind, kills at each point: one kept that must go; one gone that must stay; its text found in any table afterwards | 0; 0; 0 | `pnpm test packages/server/test/inbox/site-chat-expiry.test.ts` |
| A unit's page with counting on beside off, p95 | at most 1.05 times | `pnpm test apps/site` |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `kpi:k2`, `kpi:k4` |

## What changes for people using the app

Identity numbers in website chats are hidden for all. The rest waits for its keys.

## Independent review

S12, on **Opus at high effort** (design section 5): what the model can learn beyond a visitor (case 12 by chat), the price guard, masking, counts that tell of a person. `erase_site_chat` is read line by line by **Fable at high effort** in S06, because it crosses the rule that history is never deleted.

## Frozen clauses changed

`docs/contracts/tenancy.md`: append-only gets one more exception (5664), with a record line in `docs/DECISIONS.md`; `docs/contracts/records.md` 6.13: a history can be gone with its record. `docs/THREAT_MODEL.md`: the tools, `/_s/seen`.

## Owns, and shared files

Owns `inbox/ai/tools/showroom.ts`, `inbox/ai/guard/amounts.ts`, `inbox/retention/**`, `packages/server/src/showroom/figures/**`, `packages/country-packs/src/identity.ts`, `apps/site/server/{counting.ts,routes/seen.ts}`, 5663 to 5665. Shared: `providers.ts`, `generate.ts`, `guard.ts`, `widget/service.ts`, `sites/chat.ts` (TWS17), the packs' files, and one line each in the files of design section 11.

## Browser time

At most 60 seconds: figures 16, settings section 8, a chat that finds a unit (stand-in) 18.

## Out of scope

Retention of e-mail and other channels; erasing one person (T12I); booking or reserving by chat.

## Decisions taken by default

- An amount a member wrote stays allowed: it is the company's word.
- Views in a frame count, apart (TSHO9 left it to this track).

## Screens

| Screen | Procedures | Step | Test |
| --- | --- | --- | --- |
| 10 Figures of the website (`BlockOverview`), block `showroom_figures` | `showroom.figures` | S10 | `e2e/showroom-figures.spec.ts` |
| 1 Showroom: columns views, enquiries, days | `showroom.units.list` | S10 | component tests |
| 2 Settings: showroom: days a chat is kept, the AI line; *Keep this conversation* in the inbox | `showroom.settings.get`, `.set`; `inbox.siteChats.keep` | S10 | component tests |

## Step outline

Order: S01; then side by side S02, S03 to S05, S06 with S07, and S08 with S09; S10; S11 to S13 last.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSHO10S01 | Tables, keys, settings | build | 5663, 5665, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q56.1013, Q56.1017, Q56.1021 |
| TSHO10S02 | Identity numbers hidden | build | `identityNumbers`, `maskIdentityNumbers`, the widget. `pnpm test packages/country-packs`, `mask.test.ts` | opus, high | opus, high | Q56.1010 to Q56.1012 |
| TSHO10S03 | The turn and the price guard | build | `ProvidedTurn`, `amounts.ts`, addresses. `amounts.test.ts`, the guard's suites | opus, high | opus, high | Q56.1001, Q56.1005 to Q56.1007 |
| TSHO10S04 | The two tools | build | The provider, `item` in `/_s/chat`. `showroom-tools.test.ts` | opus, high | opus, high | Q56.1002 to Q56.1004, Q56.1008 |
| TSHO10S05 | The evaluation | build | The name `inbox.stock` for `ai:eval`, 60 cases in `cases/inbox-stock/`, report in `docs/ai-eval/`, KSHO15 | opus, high | opus, high | Q56.1003 to Q56.1008 |
| TSHO10S06 | The deletion in the database | build | 5664, each reason, each table, a text search over all. `erase-site-chat.test.ts` | opus, high | **fable, high** | Q56.1014, Q56.1015 |
| TSHO10S07 | The job | build | `inbox.site_chats.expire`, notice, *Keep*, kills, restore. `site-chat-expiry.test.ts` | opus, high | opus, high | Q56.1013, Q56.1014, Q56.1016 |
| TSHO10S08 | Counting on the website | build | Memory, writer, robots, frames, `/_s/seen`, searches. `pnpm test apps/site` | opus, high | opus, high | Q56.1018 to Q56.1021, Q56.1025 |
| TSHO10S09 | Figures and subjects | build | `showroom.figures`, subjects, `registerFigureSource`. `figures.test.ts` | opus, high | opus, high | Q56.1019, Q56.1022, Q56.1023 |
| TSHO10S10 | Screens | build | The three screens. Component tests, `e2e/showroom-figures.spec.ts`, `showroom-chat.spec.ts` | opus, high | opus, high | Q56.1009, Q56.1023, Q56.1024 |
| TSHO10S11 | Attack and failure cases | test | Case 12 by chat; orders to the model in a unit's text; a price changed in mid-chat; another company's token and slug; floods of views and searches; all KPIs | opus, high | opus, high | all |
| TSHO10S12 | Independent review | review | Findings repaired with a case each. `node tools/checks/findings.mjs --closed TSHO10S12` | opus, high | opus, high | all |
| TSHO10S13 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,showroom --strict`; `docs/HOWTO.md` (a tool with amounts; identity numbers), `docs/RUNBOOK.md` (chats are not deleted), `docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md` | sonnet, medium | sonnet, medium | all |
