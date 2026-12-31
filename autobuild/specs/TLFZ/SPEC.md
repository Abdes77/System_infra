# Spec of track TLFZ: the whole: staff overview, from order to customer, scale

Part 39 (lead finding, one order with advertising; `docs/REQUIREMENTS.md` sections 15 and 16). Read `CLAUDE.md`,
this spec and, of `docs/design/part-39.md`, only: 2, 4, 9.7 (`overview`, `mailboxes.list`), 10, 14, 16. Where this spec and section 9 of the design disagree,
section 9 wins. Branch `claude/final-build-tlfz`. Needs: TLFN, TLFL, TLFP, TADP. Step ids `TLFZS01` and on.

Rules quoted from other documents, so that you need not open them:

- A step is built by one agent and reviewed by another that did not see the work. No test, check or limit is weakened.
- Per step: its own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The last step and the
  closing run the full `pnpm verify` and `pnpm test:e2e`, with the current `main` merged in.
- A step has at most about 770 lines of code and tests; a longer one is split, not cut.
- Tests use stand-ins only: no real mailbox, website, model, or account. Nobody is asked anything: take the default, write one
  line in `docs/DECISIONS.md` under "Final build, track TLFZ".
- `pnpm check` refuses the words company, contact and deal in code and strings of `packages/*/src`: write `legal_person`,
  `approach`, `business`.
- Every track with a table, procedure or job adds its cases to K1, K2 and the job isolation suite (KLF11: 0 leaks) and proves them with
  `pnpm verify`. The staff permissions `advertising.read`, `.manage`, `.money` come from TADH, TADY and TADS: if one is not in `main`
  yet, add the same line with an idempotent grant. If `defineRules` of part 46 is in `main`, each new tenant procedure gets its row there.

## Where the track starts

- Every other track but TLFV is in `main`. This one finds the seams.
- Measuring many tenants: `perf:fleet-seed --tenants N` with `kpi:fleet` (5,000 and 50,000 tenants), `kpi:jobs` (20 tenants, how long one waits behind another), `tools/kpi/lib.mjs` for readings.
- `packages/server-admin` and the other staff packages alone may read over tenants, through functions of `platform_api`, never with SQL that joins platform and tenant schemas.

## Requirements

**Q39.1201 Overview.** `admin.finder.overview`: per tenant state, share, approached, answered, paused mailboxes, open tasks, days that ended early and why; totals of a day written by each tenant's own day into `platform.finder_totals` (migration
3955; counts and money only, no business's name). `mailboxes.list`: returned and stopped shares.

**Q39.1202 From order to customer.** One test through all parts with the stand-ins: a budget is set and paid; share granted; advertising takes the rest on the simulated platform; plan; 200 prospects; letters at an invented mail server; answers, returns, stops, a won sale;
month end with a raise of the share (with TADP the watchdog pauses nothing); stop; refund. At the end every euro is in one place: advertising, lead finding, refund or fee.

**Q39.1203 Tenants without prepaid money**: with only connected advertising accounts, and with none at all: share 0 with `not_prepaid`, nothing is found, read or written, and the tenant is asked for nothing. The same with one managed and one connected account; and when a tenant connects an account of its own while lead finding runs, the share is lowered to what is used, within a day (the daily `finder.share`). (Paying for lead finding without
managed advertising alone is a later part.)

**Q39.1204 Scale.** KLF9 and KLF10, with the seconds that TLFW and TLFE measured for the AI; AI calls a second are a reading of their own, beside the provider's limit. If other tenants' jobs wait longer than the target of `kpi:jobs`, an own queue is added.

**Q39.1205 Switching off.** KLF12 over everything: tenant, channel, country, all; with work at every step.

**Q39.1206 Law list.** A page of `docs/` made from `LAW` for the lawyer: rows, sources, days, the ten questions of design 6.4, the letter in five languages, the stop page.

**Q39.1207 Owner's list and screens.** 39-1 to 39-8 in `docs/HUMAN_TODO.md`; design section 16 in `autobuild/UI_DEFERRED.md`; the runbook: a mailbox is blocked, a business complains, the catalogue is bad, everything must stop, `FINDER_KNOWN_SECRET` is lost or wrong.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KLF9 | 100 % of the days of 1,000 ordering tenants among 5,000 finish; the workers needed and the cron's largest number recorded | `node tools/kpi/finder-scale.mjs --only KLF9` |
| KLF10 | ≤ 1.05 × | `… --only KLF10` |
| KLF12 | ≤ 60 s | `node tools/kpi/finder-guard.mjs --only KLF12` |
| Money at the end of Q39.1202 not in exactly one place | 0 minor units, 200 seeds | `pnpm accept:run --only finder --strict` |

Seeds are fixed and printed; a failing case is kept by name; readings go to `docs/KPI_LOG.md`.

## What changes for people using the app

Staff have an overview. Tenants: nothing new.

## Frozen clauses changed

None.

## Out of scope

A real letter, mailbox or payment (39-6). New functions.

## Decisions taken by default

1. The totals are written per tenant and day, so the overview reads 5,000 small rows and no tenant table.
2. A missed KPI is reported with its reading, never hidden, and its cause gets a step before the acceptance.

## Screens for later

All of design section 16 stands in `UI_DEFERRED.md` after S08.

## Step outline

"Sonnet medium" for a step that follows this spec inside one package with its tests named; "Opus high" across packages, on the
database, on concurrency, or after one failure. Reviews: Opus high. No Fable step.

| Step | Title | Kind | Produces, and what proves it | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFZS01 | Overview: totals, procedures | build | migration 3955, two procedures | Sonnet medium | Opus high | Q39.1201 |
| TLFZS02 | From order to customer | test | `tools/accept/finder/*` and its entry `finder` in `tools/accept/suites.json` | Opus high | Opus high | Q39.1202 |
| TLFZS03 | Tenants without prepaid money, and with some | test | three more runs | Opus high | Opus high | Q39.1203 |
| TLFZS04 | Repair the seams | integrate | what the two steps before found | Opus high | Opus high | all |
| TLFZS05 | Scale | test | `tools/kpi/finder-scale.mjs` | Opus high | Opus high | Q39.1204 |
| TLFZS06 | Largest loss, twice | optimize | readings before and after in `docs/KPI_LOG.md` | Opus high | Opus high | Q39.1204 |
| TLFZS07 | Switching off everywhere | test | KLF12 | Opus high | Opus high | Q39.1205 |
| TLFZS08 | For the lawyer, the owner, the runbook | docs | the documents | Sonnet medium | Sonnet medium | Q39.1206, Q39.1207 |
| TLFZS09 | Acceptance: all KLF once more | accept | `autobuild/kpi.json`, `docs/BUILD_REPORT.md`; full verify and browser suite | Opus high | Opus high | all |
