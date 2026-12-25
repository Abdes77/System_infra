# TADVS01B · [needs TADS] Check what was merged; the expected meters

- Mark: needs TADS. It does not start before TADS is in `origin/main` and `main` is merged into this branch (`C needs`).
- Requirements: Q41.2002, 2010, 2020, 2021. Print them:
  `node autobuild/steps/tadv-checks.mjs req Q41.2002 Q41.2010 Q41.2020 Q41.2021`

## Outcome

It is known, name by name, what TADS, TADH, TADY, TADI and T09A really gave, and every later brief that no longer fits is named
with its correction. The merge itself is shown to be whole. The expected meters of five tenants are worked out by hand from the
real tables.

## Read

- autobuild/steps/TADV-contract.md; autobuild/SPEC.md, "Where the track starts" (the table of names)
- autobuild/PLAN_REVIEW.md, "The wait after TADVS00": the checklist of the merge, which the track session worked through
- packages/server/src/advertising/{index,jobs,events}.ts, report/{report,figures}.ts; packages/api-contract/src/contract/advertising/
  and src/schemas/advertising.ts; packages/server/src/procedures/advertising/
- the migrations of `ads_accounts`, `ads_changes`, `ads_objects`, `ads_platforms`; tools/ads/platform-switch.mjs (its usage text
  and one command) and packages/server-admin/src/advertising/switch.ts (`platformSwitch`, where the commands are carried out)
- packages/permissions/test/matrix/part-41.test.ts; packages/server/test/isolation-inputs/ and isolation-jobs/ (names of the
  advertising files)
- autobuild/specs/part-41/NOTES.md section 8, what was added after 22 December 2026 for TADV
- the lists "Read", "Owns", "Interfaces" of autobuild/steps/TADVS{02B,05B,06,07,08,09C,09D,10A,10B}.md

## Owns

- docs/DECISIONS.md: the lines "TADV: names that differ from the spec", one per difference
- packages/server/test/advertising/reach/cases/meters.json, and its reader in cases.ts and cases.test.ts
- a shared list the merge broke, only to join both sides (`Merge notes:` of autobuild/reports/TADVS00.md); the `event` section of
  docs/WORKFLOWS.md where a payload differs
- packages/server/src/jobs/workflows-event-trigger.ts: the one line `account: 'drops'`, only when `packages/jobs/src/account.ts` is in
  `main`, with a test in packages/server/test/advertising/reach/ (new file): in a restricted account the event ends without a run
  and none starts after the account is open again

## Do not change

- Any brief or the plan (`Plan changes needed:`). Product code but for a broken shared list and the line above. The three case files
  of TADVS01A (they test what the job itself answers; that the runner may drop it before changes none of them).

## Interfaces and what is settled

- Check each of these and write found, differs or missing with file and line: `adsReport` (its input, its answer, `ReportRow` with
  `platform` in every view, the key and order of `by: 'ad'`); the limits of `advertising.results`; the seven senders' payloads
  member by member; the columns and states that say an account is `active` and managed or connected, a campaign is ours and
  active, a change was sent and ended `applied`, and in whose day; the row `all` and the rights of `ads_platforms`; the form of
  the switch tool's commands; the feature keys; how `advertising/jobs.ts` registers a schedule.
- **As read on 25 December 2026 on `origin/claude/final-build-tads-e` (7311b66a8), to be checked against `main`.**
  *Built there:* `ReportRow` with `platform` in every view, `key` and `currency` together name a row, the key of `by: 'ad'` is our id in
  `ads_objects` or `other:<platform>`; `adsReport(db, { from, to, by, now? })`, which refuses days older than 25 months
  (`DaysNotKeptError`, code `DAYS_NOT_KEPT`, `firstKept`) and throws `OutcomesUnreadableError`; `ads_platforms` in migration 4117 with seven
  rows (six platforms, Amazon among them, and `all`) and a trigger that moves `updated_at`; `ads_accounts.status` `requested`, `active`,
  `closed`, `lost_access`, `origin` `managed`, `connected` (4110); `ads_changes.state`, `first_sent_at` (never moved) and `sent_at`
  (4112); `ads_objects.kind` `campaign`, `ours`, `status` (4113); the tool `pnpm ads:switch -- <command> --staff <email> --reason <text>
  [--platform <p>|all] [--target dev|test|e2e]`, whose work `platformSwitch` in `packages/server-admin/src/advertising/switch.ts` does.
  *Planned, not built there; you check it:* `known` in every row and `customersKnown`, `total`, `figuresReadAt` in the answer (TADSS25a,
  07d); the contract in `contract/advertising/core.ts`, mounted by a line in `contract/index.ts`, and the handler in
  `procedures/advertising/core.ts` (TADSS25c); the grant `config.edit.workflows` and the feature `advertising.core` of
  `advertising.results`; `advertising/index.ts` (TADSS25c), `events.ts` (TADSS27), `jobs.ts`; the four events with the payloads of
  contract section 4, among them `advertising.started` with `only` null when all platforms are meant, and the values that `level`
  and `cause` of `advertising.stopped` really take, `unpaid` and `feature_off` among them.
- **The staff permission:** the command asks for an active staff user and no more. `advertising.read`, `advertising.manage` and
  `advertising.money` exist (`main`, 3901 and TADH); TADV adds none and needs none. A staff procedure for our two switches is TADO's
  (`setSwitch`, Q41.1924).
- For TADVS06: which exported function gives the rows `advertising.results` answers, with `known`, a **null** `feeMinor` where nobody knows the
  fee, and `customersKnown`. (On TADS's branch `adsReport` alone gave 0 there on 25 December 2026.) Name it in the brief of TADVS06.
- **The checklist of the merge, checked by you**, each with its command and result under `Merge:`. No `fc.assert(` that is not
  awaited or returned (`git grep -n -E '^\s*fc\.assert\(' -- '*.test.ts'`: none of ours) and no `URL.canParse` in a file of this
  track; `pnpm check:json-types` passes and the one `$2::jsonb` of tools/kpi/ads-reach-worker.ts stores an object, not a text;
  `FEATURES` and the exact list of contract.test.ts have `main`'s keys in `main`'s order and `advertising.workflows` after them;
  `packages/server/test/workflows/statement-count.ts` is gone and both users import `test/support/statements.ts`; K1 is green, so
  each table that names a tenant is in the fingerprint of packages/server/test/isolation/whole.ts (4190 and 4191 make no table);
  `frozen.mjs --reviewed` passes; no list of ours sorted by a time pages with a cursor of its own; no migration 4193 of another track (4192 is TADR's).
- The chain from the workflow engine into advertising that is known and harmless once TADY is there: `middleware/tenant-state.ts`
  → `billing/index.ts` → `billing/events.ts` → `advertising/funds/events.ts`. Check that it is so, and that no chain from
  `workflows/steps/**` or `connectors/call.ts` reaches a module that defines one of the writing functions TADVS05B names; the keys
  of TADH's five connector types (`google_ads`, `meta_ads`, …) and that each has no operations.
- T09A **is** in `main` (TADVS00): `accessContext`, `RequestContext.apiKey`, `ApiPrincipal.kind` and `roleId`, `role-access.ts`; the
  exact list of `public.test.ts` had ten procedures: say how many now. For TADI: `tenant.ads_lead_days` in `main` or not (the meter
  `advertising.leads`). For TADY: the two events of the funds. For chain F: `packages/jobs/src/account.ts` in `main` or not.
- `meters.json`: five tenants, each `{ about, rows (accounts, campaigns, changes with sent and ended times, in the words of the
  tables), now, expect: { day, metric, value }[] }`: none at all; managed and connected; a change sent at 23:59 UTC and applied
  the next day; one applied 13 days later and one 15 days later; paused, closed and foreign objects that count for nothing. The day
  of a change is that of `first_sent_at`, because `sent_at` moves with every new try and would move the change to another day: one
  change that was sent again a day later is among the rows.
- A name is missing and nothing does the same: `STATUS: BLOCKED` with the exact text. Never write a replacement.

## Done when

- the report has `Names:`, `Differs:`, `In main:` (TADI, TADY, TADH, the job form `account`), `Merge:` (each point of the checklist),
  `Plan changes needed:` with the brief and the corrected sentence, or none
- `pnpm kpi:k1 --gate` and `node tools/checks/frozen.mjs --reviewed` pass on the merged tree
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach packages/workflow
  packages/server/test/workflows packages/server/test/isolation/advertising-tadv.test.ts
  packages/server/test/isolation/jobs.test.ts` passes
- `pnpm db:migrate` passes after the merge
- `C needs`, `C scope`, the three `--only` phases pass; last `C save TADVS01B`; the report has `Verify: exit 0 in <s> s`

## Out of scope

- Code of the later steps.

## Review

By an agent that did not see the work, on Opus at high effort. It does not run `pnpm verify`; this replaces rule 4 of its rules
and point 4 of its prompt. Check ten names yourself, among them every one marked "differs"; work out two tenants of `meters.json`
again; read every line the step joined.
