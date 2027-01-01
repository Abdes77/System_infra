# TOF1S07b · Amounts that hold for one company, and the exact number of records

Depends on: TOF1S07a. Requirement Q42.108 (amounts); KOF1, KOF2.

## Outcome

An offer can say that its amounts are limits and not only counted: with `limits.enforce_quotas` 1 this company is told when an amount is used up, while everyone else stays in the mode of the installation. Near a small limit on records the number is that of the moment, for every way a record is made. An offer with the values of a small first plan works in daily use from the first minute.

## How this step is worked

- **A command the permission check refuses stays refused.** It is not tried in another form or by another tool; the report names it. Source files are changed with Edit and Write, never by a script that writes source text.
- **The repository is public:** no secret, no person's address, and nowhere (code, tests, comments, report, commit message) an account of how a limit could be passed. Say what the function does and what a customer gains.
- **No offer is special:** no branch, name or number in code comes from the trial or the free version. Tests make their own offers.
- **Only the stand-in for Stripe.** Nothing is bought, no key is asked for.
- **Long commands run detached**, one after another, output in `.tmp/`, and are not looked at every few minutes. Neither the builder nor the reviewer runs a whole `pnpm verify`. The gate runs all tests of `packages/{server,server-admin,api-contract,db}` in six parts (`autobuild/steps/tof1-gate.mjs`), about 65 minutes, so you do not run them all. Your own runs are `pnpm test packages/server/test/limits/ packages/server/test/offers/ packages/server/test/workflows/ packages/server/test/portal/ packages/records/ packages/config/test/fair-use.test.ts packages/config/test/limits.test.ts tools/checks/ tools/kpi/test/ apps/admin/`.
- **They/them** for people. The checks in `autobuild/plan.json` stay as they are; no limit is raised, no test weakened. Where a test of today must change because the behaviour asked for here differs, the report names the test and the sentence of the specification.

## Read

- `docs/design/part-42.md` 4.2, 4.4, 7 (the KPI table); `docs/design/part-06.md` 2.12, 4.2
- `packages/server/src/limits/quota.ts:240-330`, `limits/mode.ts`; `packages/config/src/fair-use.ts`; `packages/server/src/procedures/limits.ts:70-115`; `apps/admin/src/routes/plans/limit-names.ts:75-110`
- the sites, all of them: `middleware/gate.ts:80-103`, `api-keys/stage.ts:265-275`, `procedures/csv.ts:650-660`, `import-schedules/fire.ts:236-243`, `workflows/steps/createRecord.ts:94-106`, `portal/data.ts:100-113`, `ai/actions.ts:500-507`; `imports/start.ts:80-100` (it asks nothing itself: its callers do, with the number it answers)
- `packages/records/src/store/{totals,counts,guard}.ts` (a capped count exists; `liveCountOf` reads a number up to ten minutes old); `packages/server/src/usage-sweep.ts:40-90` (what counts as a record)
- `tools/checks/quota-sites.mjs` and its fixtures; `docs/HOWTO.md:345-360`; `tools/kpi/limits.mjs:1-60`, `tools/kpi/limits-child.ts`, `tools/kpi/lib.mjs`

## Owns

- `packages/config/src/fair-use.ts`; `packages/server/src/limits/quota.ts` and the seven sites; `packages/records/src/store/` (one new function and its export), its test
- `packages/server/src/inbox/records.ts`, `schedule/records.ts` and their creates (`inbox/ingest.ts`, `inbox/outbound.ts`, `schedule/book.ts`, `schedule/calendly-events.ts`)
- `packages/server/src/procedures/limits.ts` (what the customer's usage page says), `apps/admin/src/routes/plans/limit-names.ts`, `packages/i18n/locales/en.json` (one label), then `pnpm i18n:test-language`
- `tools/checks/quota-count.mjs` (new) with fixtures and its line in `tools/checks/index.json`; `tools/kpi/plans.mjs`, `tools/kpi/plans-child.ts` (new)
- `packages/server/test/limits/{enforce-quotas,exact-count}.test.ts`, `packages/server/test/offers/small-plan.test.ts` (new); lines at the end of `docs/DECISIONS.md`; `docs/HOWTO.md` (one line where a quota site is described); `docs/contracts/records.md` and its record by `pnpm contract:record` only if a frozen clause lists what `@erp/records` gives

## Do not change

- `limitsMode`, `limits/rate.ts`, `limits/front-door.ts`, `procedures/csv.ts` `inlineLimit`: rates, the cap on database work and the size of a direct import stay in the mode of the installation. `tools/verify.mjs`, other checks, other KPIs. `package.json`: the KPI is run by its file.

## Interfaces

- **`limitsEnforceQuotas: { key: 'limits.enforce_quotas', default: null }`** in `FAIR_USE`, a switch like `limits.enforce`: 1 is on, everything else off. Read in one place, `reached()` of `limits/quota.ts`: with 1 it answers the refusal whatever the mode. That one place also serves the ceilings (`ceilingRefusal`: portal users, public links) and every quota of today (tokens, storage, webhooks, connections, voice), as the design says. `limits.status` tells the customer of amounts that hold as it does in the mode `enforce`.
- **`QuotaContext.count?: (atMost: number) => Promise<number>`:** asked only for `records.count`, only when the refusal would count (mode `enforce` or the switch) and the limit is at most 5,000. `quotaRefusal` then uses that number instead of the measured one, asked with limit plus one. A larger limit, and the mode `observe`, cost nothing new. A failed count is a failed request, never an answer.
- **`countLiveUpTo(tx or store deps, atMost)`** in `@erp/records`: the live records over the record types the company's published configuration has, as the nightly measure counts them (`usage-sweep.ts`), never more than `atMost` read. It takes no access rule and answers one number; `@erp/records/system` stays with its frozen importers.
- **Every site passes it**, the two system stores ask `records.count` before each create, and an import asks with its number of rows. A site that repeats an earlier command (`workflows/steps/createRecord.ts`, the assistant's proposal) keeps its rule: what was made already is not refused.
- **`tools/checks/quota-count.mjs`** fails on a call of `quotaRefusal` or `checkQuota` in `packages/server/src` that passes no `count` and whose key is `'records.count'`, a constant that is it (`RECORDS_COUNT.key`), or not known from the source: a variable, `meta.quota`. `<CONSTANT>.key` of another quota that `defineQuota` makes passes, as do the calls of today for storage, API calls, webhooks, voice and data sources. It also fails on a create in the two system stores' folders that does not ask. It reads source only and is quick.
- **At one moment:** the test states how exact the number is while many requests run together, and holds it; KOF2 writes the reading. If a lock per company makes it exact and costs nothing measurable, take it; the report then gives both readings.
- **`node tools/kpi/plans.mjs [--only KOF1,KOF2] [--gate]`** writes like the other KPIs (`autobuild/kpi.json`, `docs/KPI_LOG.md`), in a database of its own that it drops. KOF1: p95 of `records.list` with and without kinds, interleaved, at most 1 ms more; the read of the kinds at 5,000 companies at most 2 ms. KOF2: p95 of the count at 5,000 records at most 5 ms; 50 creates at once at 499 of 500 within the stated bound.

## Done when

- `enforce-quotas.test.ts`: with the switch every quota and ceiling of today refuses for this company while the installation observes; its request rate and the cap on database work are as in `observe`; without the switch nothing differs
- `exact-count.test.ts`: at a limit of 500 the 501st record is refused one by one, by a direct import, a started and a planned import, a workflow, an API key, the portal, the assistant, inbound mail and a booking, each by its own title; after one deletion one more fits, at once
- at a limit above 5,000 and in `observe` no count is asked (a test counts the statements)
- `small-plan.test.ts`, a running trial with values of the test's own (2 users, 500 records, two kinds, no outgoing mail, no tokens, a plan with three features): the third user is refused; the first use works: inviting the second user, a contact, a task, a comment, a saved view, an export; every procedure of the AI is not found
- after the payment event the plan's own numbers hold at the next request
- the new check passes on the code of today without an exception, its fixtures cover each red and each green form, and `node tools/checks/selftest.mjs` passes
- KOF1 and KOF2 were run once with `--gate`, alone on the machine: lines `KOF1: exit 0, <reading>` and `KOF2: exit 0, <reading>`
- every short command of this step in `autobuild/plan.json` exits 0; the report `autobuild/reports/TOF1S07b.md` holds `Whole run: owed until TOF1S08b`, `Deploy:` and `## Closing block`

## For the reviewer

You did not see the work. Search for creates, not for quota calls: does every one ask? Is the number the measure's number (deleted, hidden, archived, lines of documents)? What does the count cost when many ask at once, and does it hold a connection longer? Does an existing company on `limits.enforce` notice a difference it was not told of?

## Out of scope

- New limits, prices per amount, the values of the free version (S08b), the page of staff (S08a).
