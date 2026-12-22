# Spec of track TLFN: what it brought, and the monthly share

Part 39 (lead finding, one order with advertising; `docs/REQUIREMENTS.md` sections 15 and 16). Read `CLAUDE.md`,
this spec and, of `docs/design/part-39.md`, only: 4.2 (last part), 4.6, 4.7, 5, 8 (rows 3945), 9.7, 10 (end), 15. Where this spec and section 9 of the design disagree,
section 9 wins. Branch `claude/final-build-tlfn`. Needs: TLFE, TLFM, TADI. Step ids `TLFNS01` and on.

Rules quoted from other documents, so that you need not open them:

- A step is built by one agent and reviewed by another that did not see the work. No test, check or limit is weakened.
- Per step: its own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The last step and the
  closing run the full `pnpm verify` and `pnpm test:e2e`, with the current `main` merged in.
- A step has at most about 770 lines of code and tests; a longer one is split, not cut.
- Tests use stand-ins only: no real mailbox, website, model, or account. Nobody is asked anything: take the default, write one
  line in `docs/DECISIONS.md` under "Final build, track TLFN".
- `pnpm check` refuses the words company, contact and deal in code and strings of `packages/*/src`: write `legal_person`,
  `approach`, `business`.
- Every track with a table, procedure or job adds its cases to K1, K2 and the job isolation suite (KLF11: 0 leaks) and proves them with
  `pnpm verify`. The staff permissions `advertising.read`, `.manage`, `.money` come from TADH, TADY and TADS: if one is not in `main`
  yet, add the same line with an idempotent grant. If `defineRules` of part 46 is in `main`, each new tenant procedure gets its row there.

## Where the track starts

- The inbox (in `main`) turns an answer into a conversation and a `lead`: events `inbox.message.stored { conversationId, messageId, direction, author }`, `inbox.identity.opted_out { conversationId, identityId }`.
  For an answer to our letter `inbox_threads.external_thread_id` is `mid:<our Message-ID>`, or the ids stand in the message's `In-Reply-To` and `References`.
- Every letter's `Message-ID` is in `finder_letters` with an index.
- TADI (part 41, spec Q41.1605 to Q41.1608): `recordOrigin(tx, { typeId, recordId, source, sourceKey, at, landedAt, landingUrl, referrer, country, consent })` in
  `packages/server/src/origins/record.ts`; sources are entries in `origins/sources.json` with a catalog text; a repeat writes nothing; a record can have several origins, one is the first.
  TADC (results) defines when a lead is won, and sends only origins with a click id, so never ours.
- `splitBudget(items, totalMinor, params)` in `@erp/ads-signals`: items with free ids, `dailyMinor`, `minMinor`, `maxMinor`, `locked`, `clicks`, `leads`, `customers`, `spendMinor`.

## Requirements

**Q39.1001 Linking.** `finder.link` on `inbox.message.stored` (inbound), **under the feature key `inbox.core`**, and daily from a stored place (`finder_link_place`), so that nothing is missed while `finder.core` was off: finds the letter by thread key or header ids, **only of the same mailbox and
tenant**. Found: prospect `answered`, the lead's id after the record store let the role read it. An answer from another address of the same business links too.

**Q39.1002 What it means** (design 4.7). An answer ends our letters, whatever it says. **First** `quietBusiness`, in the transaction that links, so that nobody writes while it is judged. Then two readers of the new text without the quoted lines, wherever it stands
(`newTextOf`): `answerMeans` (phrases, five languages), and the AI task `finder.answer` (one question: does the writer not want to be written to? with a quote; no tool; the text as data), whose yes counts when `quoteIsOnPage` finds the quote. **Either one** → `recordStop(keys, 'answer', null)`, result `refused`. The task is counted
as `answer` and never held back by money; it reads at most 4,000 characters and judges at most three messages of a prospect a day. Above that the business stays quiet and the admins are asked to read. An answer not judged yet is a row in `finder_answers` (`waiting`), so a second message with a "no" is judged too. When the AI is not there it is tried for three days; then the tenant's admins are asked to read it and press `finder.answers.stop` if it
is a "no" (staff do not see answers). Anything else → `quietBusiness(keys, 12 months)`, result `lead`. It does not
wait for `inbox.identity.opted_out`: that knows only English words that are the whole message, and may come before the linking. If the event comes, it adds a stop.

**Q39.1009 The tenant says it.** `finder.answers.stop { recordId }`: for a lead whose origin is `lead_finding`, readable by the caller: `recordStop(keys, 'tenant', user)`. Each is a line in the tenant's `finder_journal`; more than 20 presses in 7 days raise a staff task (counted there: `finder_known` names no tenant). A test for a lead of another origin and of another tenant. `finder.stops.add { value }`, for a business that said it by telephone: the value's keys are compared **only with this tenant's `finder_approach_keys`**; found: **all keys of that approach** are stopped, not only the value typed in, and the
reminder is cancelled; not found: nothing; the answer is `{ ok: true }` both times and takes the same time.

**Q39.1003 Origin.** An entry `lead_finding` in `origins/sources.json`. `recordOrigin` with `sourceKey` = prospect id, `at` = when the answer came (for a call: when it was reached), `landedAt`, `landingUrl` and `referrer` null, `country` of the prospect, `consent: 'unknown'`. A lead the inbox made needs only this call; a lead of the call list
is made first with its `commandId`. A lead that had an
origin before keeps it as its first. The event `finder.answered` goes out in the same transaction.

**Q39.1004 Qualified and won.** `qualified` when TINB4's `status` says so, if it exists; `customer` by the same rule TADC uses (bound sales type, field `stage`, option `won`, reached through the lead), with its value.
Read once a day by record history.

**Q39.1005 Results.** `finder.results` (design 9.7). No price per lead under 5 leads: shown as "too few". Money is what was charged, before fee, with the fee beside it as part 41 does.

**Q39.1006 The share by results.** The outer split of design 4.2; TADP's `split_accounts` stays inside what is left. It writes `finder_settings.measured_share_bp`, which `shareOf` takes in place of the 40 and 20 %. Monthly, after 28 days: two items for `splitBudget`, `advertising` and `finder`; `spendMinor` = the allotted money, `clicks` = the same in whole **euro** (so that the damping does not depend
on the currency). `leads` and `customers`: for `finder` from `finder_results` (no refusals); for `advertising` from `adsReport`, only when it says `leadsFrom: 'crm'`. **No figure of any platform.** Fewer than 10 leads on either side: no move. At most a fifth moves; capacity limits it. Ships off:
`share_by_results` in `finder_defaults` **and** part 41's `meta_data_rule`, both after HUMAN_TODO 41-6.

**Q39.1007 Monthly summary** to the tenant's admins, one text with advertising's when TADS sends one.

**Q39.1008 Retention** of results 25 months; they go when their record is erased.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KLF15 | 0 of 500 stored stop answers missed (100 in each of five languages, with signature and quoted letter, polite, angry, short, long, written above, below and between the quoted lines); of 500 others, the share wrongly taken as a stop is recorded | `node tools/kpi/finder-results.mjs --only KLF15` |
| KLF8 | p95 ≤ 5 min from arrival to lead with origin | `node tools/kpi/finder-results.mjs --only KLF8` |
| Answers linked to the wrong prospect, tenant or mailbox, with forged headers | 0 of 10,000 | `… --only link` |
| Results counted twice or lost, killed and repeated | 0 of 10,000 | `… --only counts` |

Seeds are fixed and printed; a failing case is kept by name; readings go to `docs/KPI_LOG.md`.

## What changes for people using the app

Leads found this way show where they came from. `finder.results` answers.

## Frozen clauses changed

None.

## Out of scope

Judging an answer (TINB4). Sending results to platforms (TADC).

## Decisions taken by default

1. The tenant sees answers, refusals, leads and qualified leads apart.
2. If TADI is late, the origin is written later for all linked prospects by one job.

## Screens for later

Tenant: "found for you" with the figures, beside advertising.

## Step outline

"Sonnet medium" for a step that follows this spec inside one package with its tests named; "Opus high" across packages, on the
database, on concurrency, or after one failure. Reviews: Opus high. Fable twice: S04, because a tenant's stop holds for all tenants (COORDINATION section 13, point 1), and S08, because it moves the split of money (point 2).

| Step | Title | Kind | Produces, and what proves it | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFNS01 | Cases: answers of all kinds, forged ones, other address, other mailbox | test | `test/finder/results/answers.cases.ts` | Opus high | Opus high | Q39.1001 |
| TLFNS02 | Migration 3945; origin | build | table; `results/origin.ts` | Opus high | Opus high | Q39.1003 |
| TLFNS03 | Linking | build | `results/link.ts`, daily search | Opus high | Opus high | Q39.1001 |
| TLFNS04 | An answer ends our letters; phrases; the tenant says stop | build | `results/end.ts`, `finder.answers.stop`, `finder.stops.add`; at the same second as a second letter | Opus high | **Fable high** | Q39.1002, Q39.1009 |
| TLFNS05 | The task `finder.answer`, and 1,000 stored answers | design | prompt, cases (injection, canary, quality) | Opus high | Opus high | Q39.1002 |
| TLFNS06 | Qualified and won | build | `results/won.ts` | Opus high | Opus high | Q39.1004 |
| TLFNS07 | `finder.results`, summary | build | procedure, text | Sonnet medium | Opus high | Q39.1005, Q39.1007 |
| TLFNS08 | The share by results | build | `results/share.ts`; a test that no platform figure can come in | Opus high | **Fable high** | Q39.1006 |
| TLFNS09 | Retention, erasure | build | `results/purge.ts` | Sonnet medium | Opus high | Q39.1008 |
| TLFNS10 | Measures | test | `tools/kpi/finder-results.mjs` | Opus high | Opus high | KPIs |
| TLFNS11 | Acceptance and documents | accept | full verify | Opus high | Opus high | all |
