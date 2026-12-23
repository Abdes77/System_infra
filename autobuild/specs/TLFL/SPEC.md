# Spec of track TLFL: the call list

Part 39 (lead finding, one order with advertising; `docs/REQUIREMENTS.md` sections 15 and 16). Read `CLAUDE.md`,
this spec and, of `docs/design/part-39.md`, only: 4.4, 4.6, 5, 6.2, 8 (row 3940), 9.4, 9.6, 9.7. Where this spec and section 9 of the design disagree,
section 9 wins. Branch `claude/final-build-tlfl`. Needs: TLFG, TLFW. Step ids `TLFLS01` and on.

Rules quoted from other documents, so that you need not open them:

- A step is built by one agent and reviewed by another that did not see the work. No test, check or limit is weakened.
- Per step: its own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The last step and the
  closing run the full `pnpm verify` and `pnpm test:e2e`, with the current `main` merged in.
- A step has at most about 770 lines of code and tests; a longer one is split, not cut.
- Tests use stand-ins only: no real mailbox, website, model, or account. Nobody is asked anything: take the default, write one
  line in `docs/DECISIONS.md` under "Final build, track TLFL".
- `pnpm check` refuses the words company, contact and deal in code and strings of `packages/*/src`: write `legal_person`,
  `approach`, `business`.
- Every track with a table, procedure or job adds its cases to K1, K2 and the job isolation suite (KLF11: 0 leaks) and proves them with
  `pnpm verify`. The staff permissions `advertising.read`, `.manage`, `.money` come from TADH, TADY and TADS: if one is not in `main`
  yet, add the same line with an idempotent grant. If `defineRules` of part 46 is in `main`, each new tenant procedure gets its row there.

## Where the track starts

- The CRM type `lead` has `name`, `email`, `phone`, `assignee` and no state; TINB4 plans a `status`. `task` has no link to a lead, so a call is a lead with a person assigned.
- Records are made by `createRecordStore(…).create(typeId, { values, commandId })`: the same `commandId` makes one record. Binding by keys: `binding/by-keys.ts`.
- `notify` tells members. `FinderChannelAdapter` and the money port exist, with stand-ins.

## Requirements

**Q39.901 The channel.** `channel: 'call'`. `ready`: `finder.calls` on, staff named callers (`tenant.setCallers`, members of the tenant), terms accepted that name lead finding (`termsAccepted`), at least one country approved for calls (`approvedCountries('call')`), mode not `suggest`. `capacity`: 10 a caller and working day (staff
setting `calls_per_day`, at most 40), less what has no outcome yet: nobody gets a pile.

**Q39.902 Giving.** One transaction claims (`checkApproach`, hold, `takeApproach` last); then the record, as the role `run_role_id`, with `commandId` = approach id: name, telephone number, website, why it fits (quotes), the
caller in turn; then `charge` and the event `finder.approached`. A crash between: the same record again, charged once (`knownInCrm` leaves out the record of this approach).

**Q39.903 Only proven companies**, only open and approved countries (Sweden, Finland, Norway, France; the United States are closed: design 6.2). The telephone number is the one on the website or in the catalogue.

**Q39.907 Approval by staff.** Mode `approve`: the entry stays `waiting`, no record is made; the adapter's `waiting` and `decide` as for letters (design 9.6); not answered in 7 days: `cancelled`.

**Q39.906 Asked again.** `finder.calls-check`, each hour of the working day, and before an outcome is stored, **under `advertising.core`** so that it runs when `finder.calls` is off: `checkApproach` for every entry without an outcome, with `knownInCrm(…, exceptRecord)` so that the entry does not find itself. An outcome `stop` is
stored whatever the check says. Stopped, closed or switched off meanwhile: the fixed text becomes "do not call", the entry is closed with its reason and leaves
the caller's list. An entry without an outcome after 14 days is closed the same way.

**Q39.904 Outcome.** `finder.calls.outcome`: `stop` calls `recordStop(keys, 'caller', user)`; `not_interested` ends it; `meeting` and `reached` count as answers. Only the caller or an admin; only records this channel made.

**Q39.905 What the caller reads.** The fixed text of `@erp/finder` in the record (it is part of what the lawyer approves): who you call for, where the number is from, that a "no" is entered as `stop`. No automatic dialling: the number is text.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Call entries made twice or charged twice, 1,000 killed runs | 0 | `node tools/kpi/finder-calls.mjs` |
| Entries the guard forbids | 0 of 10,000 | the same command |
| Open entries of a stopped business after the hourly check | 0 of 10,000 | the same command |

Seeds are fixed and printed; a failing case is kept by name; readings go to `docs/KPI_LOG.md`.

## What changes for people using the app

A named caller finds leads assigned to them. Nobody else sees a change.

## Frozen clauses changed

None.

## Out of scope

Dialling, recording, voices, text messages. Britain's and Ireland's registers.

## Decisions taken by default

1. Off until staff name callers: a customer that "only orders" may have nobody who calls (C22).
2. If TINB4's `status` exists, the outcome also sets it; it is not required.

## Screens for later

The caller's list with the outcome buttons.

## Step outline

"Sonnet medium" for a step that follows this spec inside one package with its tests named; "Opus high" across packages, on the
database, on concurrency, or after one failure. Reviews: Opus high. Fable: S07 once, before the merge: a new rule of who may do what (COORDINATION section 13, point 1).

| Step | Title | Kind | Produces, and what proves it | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFLS01 | Migration 3940, binding, bundle file | build | table; `templates/crm/finder/calls.json` | Sonnet medium | Opus high | Q39.902 |
| TLFLS02 | Channel, capacity, turns, `fate` | build | `calls/channel.ts`; `setCallers` exists from TLFS | Sonnet medium | Opus high | Q39.901 |
| TLFLS03 | Giving | build | `calls/give.ts`; killed at each boundary | Opus high | Opus high | Q39.902, Q39.903 |
| TLFLS04 | Outcome, and asking again | build | procedure, permission cases, stop; `calls/check.ts` | Opus high | Opus high | Q39.904, Q39.906 |
| TLFLS05 | What the record says | build | `calls/text.ts`, the texts of the kernel filled in | Sonnet medium | Opus high | Q39.905 |
| TLFLS06 | Measure | test | `tools/kpi/finder-calls.mjs` | Opus high | Opus high | KPIs |
| TLFLS07 | Independent review: who may enter an outcome, and for which record | harden | findings as named tests, repaired | Opus high | **Fable high** | all |
| TLFLS08 | Acceptance and documents | accept | full verify | Opus high | Opus high | all |
