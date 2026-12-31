# Spec of track TLFG: the approach guard in the database: approvals, stops, switches

Part 39 (lead finding, one order with advertising; `docs/REQUIREMENTS.md` sections 15 and 16). Read `CLAUDE.md`,
this spec and, of `docs/design/part-39.md`, only: 3, 4.4 (Same business), 5, 6.3, 6.4, 8 (rows 3901, 3905, 3906), 9.4, 9.7 (open pages, staff rows of TLFG), 15. Where this spec and section 9 of the design disagree,
section 9 wins. Branch `claude/final-build-tlfg`. Needs: TLFK, TLFC. Step ids `TLFGS01` and on.

Rules quoted from other documents, so that you need not open them:

- A step is built by one agent and reviewed by another that did not see the work. No test, check or limit is weakened.
- Per step: its own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The last step and the
  closing run the full `pnpm verify` and `pnpm test:e2e`, with the current `main` merged in.
- A step has at most about 770 lines of code and tests; a longer one is split, not cut.
- Tests use stand-ins only: no real mailbox, website, model, or account. Nobody is asked anything: take the default, write one
  line in `docs/DECISIONS.md` under "Final build, track TLFG".
- `pnpm check` refuses the words company, contact and deal in code and strings of `packages/*/src`: write `legal_person`,
  `approach`, `business`.
- Every track with a table, procedure or job adds its cases to K1, K2 and the job isolation suite (KLF11: 0 leaks) and proves them with
  `pnpm verify`. The staff permissions `advertising.read`, `.manage`, `.money` come from TADH, TADY and TADS: if one is not in `main`
  yet, add the same line with an idempotent grant. If `defineRules` of part 46 is in `main`, each new tenant procedure gets its row there.

## Where the track starts

- `@erp/finder` gives `mayApproach`, `keysOf`, `LAW`.
- No do-not-contact list over channels, no unsubscribe link and no limit per person exist in the repository. `tenant.email_suppressions` stops **all**
  mail to an address, also invoices: a stop is not written there.
- Open routes: a `RouteModule { name, stage: 'open', mount(app) }` in `packages/server/src/routes/`, a line in `routes/index.ts`, an entry in
  `OPEN_ROUTE_LIMITS` (`middleware/route-limiter.ts`) and in the exact list of `test/request-path/route-limiter.test.ts`. A `POST` without `Origin`
  passes the origin check, which a mail program's one-click stop needs.
- TLFS comes after this track and makes the prospects and approaches. This track reads no table of it: everything comes in as arguments (design 9.4).
- Platform tables that hold a `tenant_id` are
  listed by hand: recipe "Add a table that names a tenant outside schema tenant" in `docs/HOWTO.md`.

## Requirements

**Q39.301 Tables.** Migrations 3905 and 3906 as in the design. `finder_known.last_holder` is an HMAC of the tenant's id, so the table names no tenant.

**Q39.312 A lawyer's approval comes first.** `finder_approvals`, one row per country and channel. `finder_approved(country, channel, rule_hash)` is the first question of `checkApproach` (`not_approved`) and is asked in the claim. No row, a withdrawn one or
another hash: closed, **in every environment**; there is no variable and no test mode that opens it (tests write a row). `admin.finder.approvals.set { country, channel, document }` stores the present `ruleHash`, person and time; `.withdraw`; both
with `advertising.manage`, staff audit and `finder_changes`. The list shows which approvals a release has voided, and a voided one raises a staff alarm; the guard closes at once, the share follows after 7 days (`approval_voided` in `not_ready`). `approvedCountries(channel)` for `ready()`.

**Q39.302 Keys.** `keyHashes(keys)` is an HMAC with `FINDER_KNOWN_SECRET`, a variable of its own that is never changed: a stop holds for ever, and a rotated key
would forget it. Missing or shorter than 32 bytes: the module is `not_available`, never another key in its place. It goes into `.env.example`. At the first use the HMAC of a fixed word
is stored in `finder_secret`; a secret that gives another value makes the module `not_available` and raises an alarm. The runbook says how it is kept: a copy apart from the database copies.

**Q39.303 The claim in the database.** `finder_claim(key_hashes, holder, days)`: inserts missing rows in key order, locks all, then reads, then decides, then writes all or none. Any key stopped → `stopped`;
any key quiet, or with `last_at` younger than `days` by **another** holder → `recent`; else `ok`. `finder_ask` answers the same without writing. 32 at once: exactly one `ok`, also when the sets only
overlap (`{d, p1}`, `{d, p2}`), and a loser leaves nothing behind; a stop committed in between is seen.

**Q39.304 `checkApproach` and `takeApproach`** (design 9.4). `checkApproach` reads, in the order of design section 5: approval; switches; stopped; `mayApproach`; `dead` (an address with `dead_at`); `known` (refused as `known_old` when asked more than ten minutes ago);
this tenant's `finder_approach_keys` for **any** key in 12 months, the same approach excepted; `finder_ask`. For letter number 2 the last two are left out, `known` is not. `takeApproach` sets the approach
`taken`, writes one row per key and calls `finder_claim` as the last statement; the platform tables may be in another database and commit by themselves. The same approach may take again: a test
refuses a letter for the moment (4xx), and the next try goes out.

**Q39.305 Stop by link.** `stopLink(tx, { prospectId, keys })` makes 32 random bytes, stores the hash with all key hashes, returns `https://<platformAppHost()>/api/finder/stop/<token>`
(`packages/server/src/domain.ts`). `GET` shows the page and changes nothing. `POST` (the button, or `List-Unsubscribe=One-Click`) calls `finder_link_stop`: stop and mark in one transaction; the page says thanks only from its
answer, also the second time. Unknown: a neutral page, the same time. **The link outlives the tenant**: `deleteTenant` empties tenant and prospect in this table and keeps the rest; the page then shows a
general text and the stop works.

**Q39.306 The page** (design 6.3): who wrote (the tenant's name and address), which data we have, from where and when, why we may, the rights, how to
complain, the button. The texts are those of `@erp/finder`. The facts come through `registerStopFacts` (TLFS gives them; a stand-in here). Plain HTML from the server in the recipient's language, no script, `noindex`, no third party.

**Q39.307 Stops from elsewhere.** `recordStop(keys, how, by)` with `how` in `link`, `answer`, `tenant`, `caller`, `staff`, `site`; `by` is stored as an HMAC (`stop_by`). `site` is only for a phrase of the list, never for what a model said. `quietBusiness(keys, until)` after any answer.
`deadAddress(key)` after a permanent return. `admin.finder.stops.add` takes an address, a domain or a number and stops every key it gives.
**A business that asks to be removed gets both**: `stops.add` here, and `finder.removals.add` of TLFC (`packages/server-admin/src/finder/removals.ts`), which only takes it out of the catalogue and stops no letter to a prospect found before. The answer of `stops.add` and `docs/RUNBOOK.md` say so.

**Q39.308 A stop is for ever and for all.** No procedure removes one. A stop also ends waiting letters of all tenants: the send claim asks `finder_known` again.

**Q39.309 Switches.** `finder_switches`, `finder_off(keys)`; `admin.finder.switches.list`, `.set { key, off, reason }`. They can only close: the law table decides
what is open. `law.list` shows each row with its sources.

**Q39.310 The only way out.** A check `tools/checks/finder-guard.mjs` in `pnpm check`: `finder/letters/send.ts` is imported only by
`finder/letters/claim.ts`, which must call `checkApproach` and `takeApproach`, and so must `finder/calls/give.ts`; nothing else under `finder/` may import the
mail adapter or make a CRM record. With its own self-test, on examples, because the files come later.

**Q39.311 What a tenant can learn.** `stopped`, `recent` and `known` reach no tenant procedure and no tenant event.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KLF2 | 0 of 100,000 cases, 32 at once | `node tools/kpi/finder-guard.mjs --only KLF2` |
| KLF4 | ≤ 5 s from click until no letter can be claimed; 0 after | `… --only KLF4` |
| KLF12, guard half | the next claim after a switch refuses | `… --only KLF12` |
| KLF11 | 0 | `pnpm verify` |

Seeds are fixed and printed; a failing case is kept by name; readings go to `docs/KPI_LOG.md`.

## What changes for people using the app

A public page answers at `/api/finder/stop/…`. Nothing links to it yet.

## Frozen clauses changed

The list of open routes grows by one. Recorded in `docs/DECISIONS.md` and reviewed. No other clause.

## Out of scope

Sending; reading answers; the list for erasing a person (T12I).

## Decisions taken by default

1. One stop holds for every tenant. The law asks it for the sender; we send for many, and the business does not care which of them it was.
2. The whole domain is stopped, not one address: the stop comes from the business.
3. 14 days between two tenants, 12 months for the same tenant: `finder_claim` takes the days as a constant of the code, not a setting.
4. A hash of a domain can be guessed by who holds the secret. The table is therefore personal data and named in the public notice.

## Screens for later

The stop page exists from this track on. For staff: approvals, switches, the law table, stops.

## Step outline

"Sonnet medium" for a step that follows this spec inside one package with its tests named; "Opus high" across packages, on the
database, on concurrency, or after one failure. Reviews: Opus high. Fable: S12 once, before the merge: a table over tenants and a page without sign-in (COORDINATION section 13, point 1).

| Step | Title | Kind | Produces, and what proves it | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFGS01 | Attack cases first | test | `test/finder/guard/attacks.cases.ts`: links, claims, timing, staff | Opus high | Opus high | Q39.303 to Q39.311 |
| TLFGS02 | Migrations 3905, 3906, lists, grants, restore classes | build | tables and functions; tenant rows | Opus high | Opus high | Q39.301 |
| TLFGS03 | Keys and their secret | build | `guard/keys.ts`; missing secret stops | Opus high | Opus high | Q39.302 |
| TLFGS04 | The claim in SQL | build | 32 at once, 10,000 rounds, overlapping sets, a stop in between | Opus high | Opus high | Q39.303 |
| TLFGS05 | `checkApproach`, `takeApproach` | build | `guard/claim.ts`; every no in order | Opus high | Opus high | Q39.304 |
| TLFGS06 | Link and stop | build | `guard/stop.ts`, `routes/finder-stop.ts` | Opus high | Opus high | Q39.305, Q39.308 |
| TLFGS07 | The page | build | five languages; no script; axe without findings | Sonnet medium | Opus high | Q39.306 |
| TLFGS08 | Approvals and the secret's probe | build | procedures; a changed row, text or secret closes | Opus high | Opus high | Q39.302, Q39.312 |
| TLFGS09 | Switches, law list, stops by staff | build | staff procedures with permission cases, audit, `finder_changes` | Sonnet medium | Opus high | Q39.307, Q39.309 |
| TLFGS10 | The check `finder-guard` | build | check with self-test | Sonnet medium | Opus high | Q39.310 |
| TLFGS11 | Measures KLF2, KLF4, KLF12 | test | `tools/kpi/finder-guard.mjs` | Opus high | Opus high | KPIs |
| TLFGS12 | Independent review: isolation, open page | harden | findings as named tests, repaired | Opus high | **Fable high** | all |
| TLFGS13 | Acceptance and documents | accept | full verify; `docs/HOWTO.md`: how to open a country | Opus high | Opus high | all |
