VERDICT: PASS

Independent review of merge 074060125a (main 13d894911d into TINB4 ffe2278ad3, base 3e7bada168). Read only: no test,
build or database command was run. The findings below were written before any report, FINDINGS.md or handoff was opened;
what changed after that stands under "After reading the merge report".

The merge itself decided nothing wrong and lost nothing. The findings are gaps between the two sides; none is a fault of a
conflict resolution, and R1 exists on the track alone. R1 has to be repaired before `inbox.ai.leads` is given to anyone.

## Findings

### R1. MEDIUM (read): the text of an assessment's reasons and field rights

- Where: `packages/server/src/inbox/leads/assess/criteria.ts:160-173` (`budget`), text `lead.assess.budgetBelowMinimum` of
  `packages/server/src/inbox/locales/en.json:102`, written to the lead by `packages/server/src/inbox/leads/write.ts:319`.
- Area: text of an assessment and field rights; only with `inbox.ai.leads` on, which is off until it is granted. (Shortened by the
  orchestrator: the repository is public. The repair is outcome 5 of TINB4S08j.)
- Repair: a reason without values of other fields or of the settings, with a case in `packages/server/test/inbox/leads/rules.test.ts`. Three
  tests pin the text of today and change with it (`leads.test.ts:228`, `rules.test.ts:211`, `decision-maker.test.ts:299`). Track TEVL2 builds
  on `assessLead`: tell it.

### R2. LOW (read): a copy of a screen shows a fact nobody confirmed without its mark

- Where: `packages/server/src/share/page.ts` and `share/copy.ts` (main) against `inbox/leads/unconfirmed.ts` (track);
  `docs/ARCHITECTURE.md:7270` ("No contact detail", the list "Outside these").
- What: only `inbox.leads.assessment.get` answers `unconfirmed`. A list, a detail, a shared link and the PDF copy show a
  phone number, address or name from an unproven email like any other value. No right is passed, and a CSV export did so
  before; new is a paper that goes to somebody who cannot open the lead. The architecture names only a company's own
  workflow as the way out.
- Repair: name lists, exports, shared links and copies in that sentence, and give the step that builds the mark on the
  screens (TUI17's slot) the copy too: a line on the paper when a lead field on it is marked.

### R3. LOW (read): figures and the count baseline are those of one side

- `autobuild/kpi.json`: K1 and K2 are main's (157 tables, 353 procedures); the merged tree has 160 tenant tables and nine
  procedures more. Measure again, do not edit by hand.
- `tools/test/count-baseline.json` is main's: three titles changed by this merge (`contract.test.ts` "has core, builder…";
  `tenant-tables.test.ts` "keeps the change log…" and "has 67 restore…") would be read as lost by `count.mjs --compare`. They
  are renamed, not lost: `--moves` at the closing.

## Tests to run

Before them, once, on a free machine: `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test`.

1. `pnpm test packages/db/test packages/config/test packages/api-contract/test packages/i18n/test packages/records/test/owner packages/records/test/history`
2. `pnpm test packages/server/test/assistant packages/server/test/notifications packages/server/test/jobs packages/server/test/limits packages/server/test/billing-stage packages/server/test/export packages/server/test/csv`
3. `pnpm test packages/server/test/inbox packages/server/test/schedule packages/server/test/procedures packages/server/test/regions`
4. `pnpm test packages/server/test/isolation packages/server/test/share packages/server/test/shell packages/permissions/test`
5. `pnpm test packages/server-admin/test/restore packages/server-admin/test/lifecycle packages/server-admin/test/export-delete tools/seed tools/checks/test tools/test/vitest-projects.test.ts`
6. `pnpm kpi:k1 --gate`, then `pnpm kpi:k2 --gate`: the world of the isolation suite is a union nobody has run, and K1 stood
   near the 240 s of its suite before main's cases came.
7. `node tools/checks/frozen.mjs --reviewed` (the merge is committed now).

A case to write, in `packages/server/test/share/shared-get.test.ts` (no test of the sharing track shares a list of leads):

- A workspace of the CRM template with `assistant.share`, `assistant.screens`, `records.csv` and `inbox.ai.leads`; one lead with
  `phone`, `budget`, `score` and `reasons` filled. The admin shares, through `screens.share`, a `list` of leads with these
  columns and `name`, once without a filter and once with one on `urgency` (a choice: the share keeps it).
- A member whose role reads leads with `budget`, `score` and `urgency` `hidden` opens both with `screens.sharedGet`: the one with
  the filter is gone and counted in `removed`; the other names none of the hidden fields. A member who sees them all gets both.
- A member without the read right on leads gets `screen: null`. A member of another workspace gets `NOT_FOUND`.
- `makeScreenCopy` for the member with the hidden fields: neither value is in the document. After R1 is repaired also: the
  amount of the budget is nowhere in it, `reasons` included.

## What is right

- **The merge is the union.** For all files both sides changed, the change of each side was compared with what the merge shows
  against the other side: they differ only in the files with a conflict, in the counts, and in the one new line of
  DECISIONS.md. No file is in the merge that neither side had, but its own report.
- **Isolation.** The track's three tables are created with `tenant_id` first and `tenant_fn.protect`; they stand in
  `TENANT_TABLES`, in the export columns, in the client role's list and in the row factories, beside main's two. Kinds: 67
  `restore`, 75 `keep`, 9 `transient`, 7 `guard`, 2 `counter`, counted. A share cannot name one of these tables: a screen holds
  record types and fields only.
- **Lead fields in main's shares.** `trimScreen` cuts with the viewer's configuration, policy and store; the copy is read
  through `exportAccess` of the sender. The new fields are ordinary fields of the lead type, so hidden ones go like any other. A
  link opens only for a signed-in member of the workspace. The record store and the permission code are unchanged by main.
- **Assistant.** `inbox.leads.merge` and `inbox.leads.suggestions.accept` are `never`; `run.ts:80` offers no such rule and main
  did not change that file. The screens hold eight kinds of block that act on nothing. `suggestion` stands beside main's `share`,
  `block` and `screen`; its two names are read as the caller, and one that is missing hides the card.
- **Tests.** Every changed expectation is base plus both sides. No list, limit or check became looser. Main's new sharing of
  workers was applied, in a copy of the tree, to all 62 test files the track added or changed: each that changes module state is
  isolated or starts fresh, and the two shared ones that set a hook put it back.
- **Jobs.** `inbox.leads.assess` `drops`, `inbox.leads.merge` `records`; neither is in main's closed list `settles`. The track names
  none of the functions that `region-sweeps` forbids.
- **Lists.** 110 feature keys, the same order in `feature-keys.ts` and `features.ts`, `inbox.ai.leads` last and off. No tenant
  migration number twice; 3630 to 3638, 3734 and 4640 only add (3630 widens one check). The two platform files 0646 are main's own.
  No key of a catalog lost, none twice, both languages have the same keys. No line of DECISIONS.md lost; the 98 questions of
  OPEN_QUESTIONS.md add up from its own list.

## Not checked

- Nothing was run: no typecheck, test, check or database command by me.
- The track's own code (merging, qualification, replies) and main's sharing, regions and deletion were read only where they meet.
- The client's screens, the e2e suites, the standby and deploy tools of main.
- The long documents beyond the comparison of their lines.

## After reading the merge report

- Its counts, conflicts and shared-worker result agree with mine. Its point 3 (no case shares a list of leads) is the case above.
- It says typecheck, lint and check ended with 0; I take that as told, not seen.
- R1 and R2 are not in FINDINGS.md. TINB4S08j covers `unconfirmed` of the assessment, not the text of `reasons`.
