VERDICT: APPROVED WITH FINDINGS

# TS10A, second merge of main (6befe96f): independent review of permissions and tenant isolation

## Second look (23 December 2026, commit 49942416a, TS10AS18)

Same reviewer, same rules: nothing in the repository changed, single test files only, no
`pnpm verify`. Read: `git show 49942416a` and `autobuild/reports/TS10AS18.md` (its claims were
tested, not taken). No MUST. Findings 1, 3, 4 and 5 are repaired. Finding 2 stays as main has it,
by decision of the chain session. One new SHOULD (N1). The frozen files
`docs/contracts/configuration.md` (819fb9a2…) and
`packages/config/test/contract/resolve-cases.json` (7dd62a8d…) are as at the first review.
`docs/contracts/tenancy.md` has changed since (ba5a9073…, equal to `tools/contract-frozen.json`):
one paragraph, §8.4, by TS10AS17 (211785d3b), whose record line names the other reviewer's
`autobuild/reports/TS10Adb.review.md`; it is not judged here and it does not touch what the first
review confirmed (both sides of the merge kept).

### Each finding

| Finding | State | How it was checked |
| --- | --- | --- |
| 1, print titles | Repaired: no print answer gives a title that `config.resolved` does not give the caller | The title probe again (below); `packages/server/test/print/template.test.ts`, `build.test.ts` and `packages/server/test/procedures/print.test.ts` pass |
| 2, `strictProblems` | Unchanged, by decision | See "What a member sees through `strictProblems`" |
| 3, `claimDue` of a scoped queue | Repaired | The jobs probe again: a queue opened for A, `claimDue({ tenantIds: [B] })` returns `[]`, B's pointer keeps `tries=0` |
| 4, an unknown claim shape | Repaired; a text-reading check, with the limit its report names | `scope-shape2.ts`: the two shapes of the first review throw `QueueScopeError`; no statement of pg-boss that is not a claim is refused |
| 5, assertions that prove nothing | Repaired for the two key assertions and the hand-written claim; the hashes are now described as what they are | The wrong copy "keys not read" fails 55 of the 112 cases of the two files, 7 of them in the API file (0 before) |

### 1. Print titles

Probe `/tmp/claude-0/s/820769409203/scratchpad/rev-permissions/zz-probe-permissions-title.test.ts`
(the three templates of the first review and two new ones), output `out-title2.json`:

```
limited: "print.templates answer (listTemplates)": [ '40: ""', '41: ""', '43: ""', '44: ""', '42: "Plain"' ]
         "answer names the hidden field": []
admin:   "print.templates answer (listTemplates)": [ '43: "Delivery note"', '44: "Packing list"',
           '42: "Plain"', '40: "Slip {= x_secret }"', '41: "Slip 0190f420-…0011"' ]
```

Is an empty title right for a caller who may print the template? It is safe, and the caller can
still print: the body is the stored one, hidden values are blank, strict mode is as before. It is
more than the rule needs, see N1.

Other ways the stored title, or a name made from it, could reach someone who may not read the
field: none found. `titleOfPage` is the only reader of a page title in `packages/server/src`
(`grep -rn "page\.title\|pickText(.*title" packages/server/src`: `print/template.ts:70` alone for
pages). It feeds `print.templates`, the `title` of `print.preview` and the `<title>` of its HTML,
`print.outputGet` and `print.outputList`, the stem of the download name, and the title inside a
document or a report file made by a job (the job builds as the person, `printAccess`, so its
`config.pages` are the person's cleaned pages). No title is stored: the output row, the audit
row, the event and the job input hold ids only, and the notifications `report.ready` and
`report.failed` use catalog texts. An e-mail's subject is the template's `subject` setting,
resolved through the person's store, never the page title. The setting `fileName` of
`print.document` is read by no code. Two things stay as they were, and are right: the body of a
template is the stored page, so static text an author typed into a block (a label, a report
block's own `title`) is printed as typed; and a file made before this commit keeps the title it
was built with inside its bytes (no such title exists in the repository, and the branch has not
shipped).

Who may see a title and now loses it:

- An admin (a role that reads every field): nobody. `H` is empty, the pages are not cleaned, all
  five titles of the probe are given.
- A page editor's or a publisher's preview: the title comes from the cleaned pages of the preview
  stack, so a draft title is shown as before unless the preview drops the page (§8.3), which is
  the same rule as for the published version.
- A copy of a configuration that `resolveConfig` did not return (the read-only stage view, a
  test's own): `pagesAsStored` falls back to its `pages`, so both sides read the same pages.
- An output made before the change: the list computes the title from the configuration of now,
  as before; only a caller for whom the page is dropped sees `''` where the stored title stood.
- A caller for whom the page is dropped for another reason than its title: yes, see N1.

### N1. SHOULD (new): a caller loses a title that names nothing hidden, when the page is dropped for its root

Where: `packages/server/src/print/template.ts:69` to `:71` (`titleOfPage` reads `config.pages`).
A page is dropped from `config.resolved` not only for its title: also when its root block names
a field of `H` where no array element can go, and a formula counts by key, also a key shared
with a field the caller may read (the fail-closed rule recorded at TS10AS15's review, with the
reason "only the browser's copy loses that part"). Since TS10AS18 that is no longer only the
browser's copy: the title of such a template is empty in every print answer, for a caller who
may read the title and every field the template means. Two such templates cannot be told apart
in `print.templates`. No leak; nothing is gained by anybody.

Proof: the probe above. The limited role reads the item's `x_name`; a type it may not read has a
field with the same key; templates 43 and 44 have the plain titles "Delivery note" and "Packing
list" and the root setting `fileName: { en: 'Note {= x_name }' }` (a setting of
`print.document`, `packages/print/src/blocks/settings/document.ts:34`). The limited caller gets
`'43: ""'` and `'44: ""'`; the admin gets both titles. The same holds for a report page whose
root is a report block naming a hidden field: its file has no title and the download is named
`document.pdf`. No template in the repository is in this case today, which is why it is a SHOULD.

Smallest repair: what the first review proposed. Keep for each result, beside the stored pages,
the title of each page cleaned with the caller's `H` alone (`prune` of `body.title`; empty when
it is `GONE`), and let `titleOfPage` read that. A title that names a hidden field stays empty; a
page dropped for its root keeps its harmless title. Test that should fail first, in
`packages/server/test/print/template.test.ts`: a template with a plain title whose root setting
holds a formula with a key shared with a field hidden from the viewer: `listTemplates(viewerConfig, …)`
gives the plain title; the cases of TS10AS18 (a title that names the field: `''`) keep passing.
If the stricter rule is wanted instead, the DECISIONS line of TS10AS18 should say that it also
empties titles for a key shared with a readable field.

### 3 and 4. The queue

Jobs probe (`zz-probe-permissions-jobs.test.ts`, output `out-jobs.json`), all results of the first
review unchanged, and now:

```
"8b queue scoped to A, claimDue({tenantIds:[B]}) returned": [],
"8c queue scoped to A, claimDue({tenantIds:[]})": 0,
"8c2 malformed claimDue": { "notuuid": "TypeError: claimDue: tenantIds are UUIDs", "string": "TypeError…", "nulls": "TypeError…" },
"8c3 due after the calls above": [ "A:tries=0", "B:tries=0" ],
"8c4 queue scoped to A, claimDue() returned": [ "A" ],
"8c5 queue scoped to A, claimDue({B in capitals, B})": 0,
"8c6 unscoped queue, claimDue({tenantIds:[B]}) returned": [ "B" ],
"9 other statements of a scoped queue": { "send": "ran", "fetch": "ran", "complete": "ran", "stats": "ran",
   "liveWorker": "ran", "failures.openCounts": "ran", "supervise": "ran" }
```

- A widening call is narrowed without an error (`narrowScope`: the call's tenants that the queue
  also has), as `supervise` and `fetch` already did. That is safe for every caller: the only
  callers of `claimDue` are `dispatchOnce` (drain, worker, the test harness), which treats the
  answer as the list it claimed; a narrowed call claims less, never more, and an unscoped queue
  (every production queue) claims exactly as before: `narrowScope(null, null)` is `null`, the
  statement gets the same two parameters. A malformed list is refused before the statement.
- Can `QueueScopeError` stop an unscoped production worker? No. `scopeClaimStatement` runs only
  inside `scopedExecutor`, which is made only for a queue opened with `tenantIds` or a `fetch`
  that names them; production opens no queue with them and passes none (first review, "Jobs").
- Can it stop a statement that is not a claim? Not one that exists:
  `pnpm exec tsx /tmp/claude-0/s/820769409203/scratchpad/rev-permissions/scope-shape2.ts` built 563
  statements from every other builder of pg-boss 12.41.0's `plans.js` (several argument sets,
  with and without the value `active` among the parameters): none refused, none changed. All 480
  variants of its claim (6 policies, 4 group limits, 2 batch sizes, 5 option sets, with and
  without SKIP LOCKED) are scoped inside `next`. On a real scoped queue send, fetch, complete,
  fail and retry, the dead letter, stats, supervise and this package's own statements ran (probe
  line 9, and the loops of `work`). This package's own `set state = $2` (`jobs.failures`) takes
  `open`, `retried` or `discarded`, never `active`.
- What the check still does not see, beyond the limit its report names (a claim through a
  database function): a state given as a parameter after a subquery that has its own `WHERE`,
  and a value put together in SQL (`'act' || 'ive'`, `lower($1)`); the probe shows three such
  shapes returned unchanged. pg-boss builds nothing like them, and the drain and worker cases of
  `tenant-scope.test.ts` would show an unscoped claim whatever its text. Not counted as a finding.

### 5. The assertions

The existing tests against wrong copies of `resolve.ts`, made again from the source of this commit
(`mut/resolve2.*.ts`), files `config-resolved-pages.test.ts` and `part-ts10a-pages.test.ts` (112
cases, all pass on the unchanged copy):

| Wrong rule | Failed now | Failed at the first review |
| --- | --- | --- |
| keys in formulas not read | 55 (7 in the API file) | 0 in the API file; the grid's key assertion was empty |
| preview: hidden taken from the draft stack only | 0 | 0 |
| preview: a draft type counts as new whatever the published stack knows | 0 | 0 |

The key assertions now fail on wrong code (`expected … not to match /\bamount\b/`, `not to
contain 'x_secret_price'`), and the admin's side must hold the formula. The two preview rules are
still caught only by `packages/config/test/resolve-preview.test.ts`, as the first review said;
that was not part of finding 5's repair and is no new finding. The claim cases of
`tenant-scope.test.ts` now take pg-boss's own statements. The comment of `access-rules.test.ts`
says what the hashes pin.

On the head: `packages/jobs/test/tenant-scope.test.ts`, `packages/server/test/print/template.test.ts`,
`packages/server/test/print/build.test.ts` and `packages/server/test/procedures/print.test.ts`:
4 files, 88 passed.

### What a member sees through `strictProblems` (for the line in FINDINGS)

Ids only. `print.preview` of a template whose root has `legal: true` answers `strictProblems`:
a sorted list of strings, each once, each the id of a field the template uses and the caller may
not read (hidden by a field rule, or of a record type the caller's policy does not let them
read), or the name of a system field of such a type (`createdAt`, `ownerId`) when the template
sorts or groups by it. "Uses" covers a printed field, a list column, a filter operand, a sort
key, a grouping, a measure, a field read by a formula, each step of a reference path and an
image field; a field reached through something that is no reference is listed too. The answer
holds no label, name or key of such a field, no record type, no value, and nothing per record:
the HTML beside it prints those fields empty (heading `''`, value blank), and the notice
`print:notice.hidden` gives a count. Who can get it: any member of a tenant with
`print.templates` whose roles reach the template's page, for a record of the template's type that
their own store returns; not only the author. So a member learns that fields with those ids
exist and that the template reads them, and nothing else. For a template that is not `legal` the
list is empty. (`packages/server/src/procedures/print.ts`, the `strictProblems` line of
`print.preview`; `UsedFields.hidden` in `packages/server/src/print/load.ts`; `hiddenFor` in
`packages/server/src/workflows/publish-check.ts`.)

### Probe files of the second look

Each probe file put next to the tests was deleted again; `git status` shows only the builder's
files (`packages/db/src/generated/apply.ts`, `packages/db/src/migrate.ts`, their tests,
`docs/DECISIONS.md`, `autobuild/state.json`), none of them touched by this review. The jobs
probe purged its two test tenants and dropped its scratch queue.

---

# First review (22 December 2026, head 416ce601), unchanged

VERDICT: APPROVED WITH FINDINGS

# TS10A, second merge of main (6befe96f): independent review of permissions and tenant isolation

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).
Head reviewed: 416ce601 on `claude/final-build-ts10a`, against main 6befe96f. Date: 22 December 2026.
Scope: the pages of `config.resolved` (TS10AS15), the preview rule of main's 08cd4e27 as merged,
`pagesAsStored` and its readers, the tenant scope of the job queue (TS10AS16). Not in scope, and
not read: `packages/db/src/generated`, migrations 3300 and 3301, and the content of tenancy.md
sections 3 and 8.4 (the other reviewer, `autobuild/reports/TS10Adb.review.md`).

No MUST was found: nothing I tried made `config.resolved` name a hidden field, gave a preview a
right the published roles do not give, or let a pass scoped to tenant A touch a job of tenant B.
Five SHOULDs follow. Nothing in the repository was changed; `pnpm verify` and the whole suite
were not run (single files only, as ordered).

## Frozen files

- `docs/contracts/configuration.md` (sha256 819fb9a2…, equal to `tools/contract-frozen.json`). Its
  difference from main is §5.9 (TS10AS15, reviewed there) and one new sentence in §8.3. The
  sentence is right and says what the code does (`hiddenInPreview`, `packages/config/src/resolve.ts`
  lines 700 to 712): `H` is every live field of the published stack or of the preview stack that
  the `recordTypes` of the answer do not list, by id and by its key in either stack, less the
  fields of a type only the draft has that the draft's rules show to the drawn roles. One
  difference of wording, on the safe side: the text says such a field and type "exist only in the
  preview stack"; the code asks that their ids are no live object of any kind in the published
  stack (probe 8 below: a draft type that takes the id of a published field does not count as new).
  Main's text of §8.3 is whole; nothing of it was lost in the merge. The change is right.
- `docs/contracts/tenancy.md` (sha256 e9e55655…, equal to the manifest). Confirmed only that the
  merged file kept both sides: what this track added over the merge base 6f44455e (two rows of
  section 3 and the paragraph 8.4, four lines) is exactly what the head adds over main, and
  nothing else differs from main (`git diff 6f44455e ade4f84dc` and `git diff 6befe96f 416ce601`
  of the file give the same four lines). The content of those lines was not judged here.
- `packages/config/test/contract/resolve-cases.json` (sha256 7dd62a8d…, equal to the manifest). Two
  expected results changed, each by one id. Both ids are hidden from the role the case resolves
  for: field …203 (`amount`) is `hidden` in the rules of the held role …503 (`viewer`) in the case
  "blocks, settings, events and conditions of a page are handed on exactly as stored", and field
  …212 (`secret`) is `hidden` for the held role …510 (`member`) in "the whole result of one small
  stack" (`node /tmp/claude-0/s/820769409203/scratchpad/rev-permissions/frozen-cases.mjs`). No
  layer, role or other expected member changed. The change is right.

## Findings

### 1. SHOULD: the print procedures answer the stored page title, also one §5.9 dropped the page for

Where: `packages/server/src/print/template.ts:81` (`listTemplates`, the answer of
`print.templates`), `packages/server/src/procedures/print.ts:133` (`titleOf`: the list of outputs
and the stem of the download name), `packages/server/src/print/build.ts:311` and `:519` (the
`title` of `print.preview` and of the built document and report file). All read `pagesAsStored`.

What: a page whose title names a hidden field (its id, or its key in a `{= }` segment) is dropped
from `config.resolved`, and the same title is then given to the same caller by `print.templates`.
The comment of `pagesAsStored` ("never sent to a browser") and the DECISIONS line of TS10AS15
("nothing of it is … in any answer") do not hold for the title. No template in the repository
has such a title and a title is never evaluated, so this is a gap in the new rule, not a known
leak of data: no value is shown.

Proof: a pure probe, one role that hides `x_secret`, three print templates
(`/tmp/claude-0/s/820769409203/scratchpad/rev-permissions/zz-probe-permissions-title.test.ts`,
run as `pnpm exec vitest run packages/server/test/print/zz-probe-permissions-title.test.ts`):

```
"config.resolved pages (titles)": [ { "en": "Plain" } ],
"config.resolved names the field": [],
"print.templates answer (listTemplates)": [
  { "pageId": "…0042", "title": "Plain" },
  { "pageId": "…0040", "title": "Slip {= x_secret }" },
  { "pageId": "…0041", "title": "Slip 0190f420-0000-7000-8000-000000000011" } ]
```

Smallest repair: keep, beside the stored pages, the title cleaned with the caller's `H` (one
`prune` of `body.title`; empty text when it is `GONE`) and let `listTemplates`, `titleOf` and the
two `title` lines of `build.ts` read that; the body of the template stays the stored one. Test
that should fail first: in `packages/server/test/print/template.test.ts`, a template whose title
is `Slip {= <key of a field hidden from the viewer> }`: `listTemplates(viewerConfig, …)` must not
hold the key; the admin's must.

### 2. SHOULD: `print.preview` answers the ids of hidden fields in `strictProblems` (on main already)

Where: `packages/server/src/procedures/print.ts:318`. Not changed by this merge and not by
TS10AS15; it is main's design (docs/design/part-10.md 2.15, "for the author") and the API contract
names it. It is listed because it is the one answer left in which a caller is told the id of a
field they may not read, which is what TS10AS15 removed from `config.resolved`. Any member who
reaches a `legal` template can call it, not only its author, and no client code reads the member
(`grep -rn strictProblems packages apps`: only the type in `packages/blocks/src/hooks.ts`).

Proof: the existing case passes on the head and asserts it:
`pnpm exec vitest run packages/server/test/procedures/print.test.ts -t "lists the hidden fields of a legal template"`
gives `1 passed`; its line 484 is `expect(limited.data.strictProblems).toEqual([AMOUNT])` for the
member whose role hides `AMOUNT`.

Smallest repair (an owner or chain decision, since it changes a documented answer): give the ids
only to a caller who holds a `config.*` grant (who may read the field definitions anyway,
configuration.md §5.10), else an empty list; the notice `print:notice.hidden` already carries the
count. Test that should fail first: the same case, with the limited member (no grant) expecting
`[]` and a builder expecting `[AMOUNT]`. If it stays as it is, a line in `autobuild/FINDINGS.md`
should say so.

### 3. SHOULD: a queue opened with `tenantIds` is not "scoped as a whole": `claimDue` ignores the scope

Where: `packages/db/src/queue.ts:1126` to `:1134`. The head comment (line 45) says a queue opened
with `tenantIds` is scoped as a whole; `claimDue` reads only the tenants of the call. `drainOnce`
and `startWorker` pass them on every call, so no pass of today is affected; another caller of a
scoped queue would claim (run_at + 60 s, tries + 1) the pointers of every tenant.

Proof: probe `/tmp/claude-0/s/820769409203/scratchpad/rev-permissions/zz-probe-permissions-jobs.test.ts`
(run next to the jobs tests, two test tenants of its own, a scratch queue; the call names B so that
no other test's pointer is touched):

```
"8 due before": [ "A:tries=0", "B:tries=0" ],
"8b queue scoped to A, claimDue({tenantIds:[B]}) returned": [ "B" ],
"8d due after": [ "A:tries=0", "B:tries=1" ]
```

Smallest repair: in `claimDue`, `narrowScope(scope, tenantScope(claimOptions.tenantIds, 'claimDue'))`
and pass the result (or null) to `CLAIM_DUE`. Test that should fail first, in
`packages/jobs/test/tenant-scope.test.ts`: a queue opened with `tenantIds: [a]`, then
`claimDue(500, { tenantIds: [b] })` returns nothing and B's row of `jobs.due` is unchanged.

### 4. SHOULD: `scopeClaimStatement` lets a claim it does not recognise run unscoped

Where: `packages/db/src/queue.ts:794` and `:810`. The comment (line 803) says "a changed pg-boss
never claims unscoped". That holds only while the statement still reads `UPDATE <table> j SET
state = 'active'`; any other shape is returned as it is, without an error.

Proof: `pnpm exec tsx /tmp/claude-0/s/820769409203/scratchpad/rev-permissions/scope-shape.ts`.
pg-boss 12.41.0's own `fetchNextJob` is scoped once, inside `next`, for all 36 combinations of
policy (6), group concurrency (none, 1, 2) and limit (1, 5). Then:

```
changed shape (UPDATE s.job AS j): returned UNCHANGED, no error -> would claim unscoped
changed shape (another column first): returned UNCHANGED, no error -> would claim unscoped
```

Today only the drain and worker cases of `tenant-scope.test.ts` would show such a change.
Smallest repair: in the scoped runner, throw `QueueScopeError` for any statement that is not
scoped and holds both `UPDATE` and `state = 'active'` (or: that returns job columns from an
`UPDATE` of the job table). Test that should fail first: the two shapes above expect
`QueueScopeError`; and a case that feeds pg-boss's own `fetchNextJob` text for each policy, so the
unit test no longer rests on a hand-written statement.

### 5. SHOULD: assertions that prove nothing

- `packages/server/test/isolation/config-resolved-pages.test.ts:290`:
  `expect(ours).not.toMatch(new RegExp('"<key>"'))`. The stored page of the file names fields by id
  only, so the keys `amount` and `industry` are in no page for anybody; the admin control (line
  296) checks the id only. It passes on any code. The file has no formula place at all: run
  against three wrong rules (below: hidden taken from the draft only, any draft type counted as
  new, keys not read) all its 10 cases pass. The pure tests catch those three.
- `packages/permissions/test/matrix/part-ts10a-pages.test.ts:382`: `expect(answer).not.toContain(key)`
  in the grid of 15 places. Those places name the field by id; the key is never in the stored page
  (the admin side, line 391, checks the id). The `toEqual` of line 384 is what proves the case. The
  review cases of the same file (line 499) do hold the key in a formula and are real.
- `packages/config/test/access-rules.test.ts:467` (`BEFORE`): 20 of 22 hashes were computed again by
  the code under test. For the pages they pin the result, they do not prove it.
- `packages/jobs/test/tenant-scope.test.ts:341` to `:371`: the three `scopeClaimStatement` cases use
  a hand-written statement; "leaves every other statement as it is" would also pass if a real
  claim were left as it is (finding 4).

Smallest repair: give the stored page of the API test a `print.value` with `formula: 'amount * 2'`
and a `print.text` with `{= industry }`, assert that the admin's answer holds both keys and the
limited member's neither; then the two `key` assertions mean something through the API too.

## The tests against wrong code

The existing tests were run against 16 changed copies of `packages/config/src/resolve.ts` kept
outside the repository (`/tmp/claude-0/s/820769409203/scratchpad/rev-permissions/mut/`), through a
probe file that replaced the module and imported `resolve-preview.test.ts`,
`part-ts10a-pages.test.ts` and `access-rules.test.ts` (267 cases; all pass on the unchanged copy).
Every wrong rule failed cases:

| Wrong rule | Failed |
| --- | --- |
| preview: hidden taken from the draft stack only | 1 |
| preview: hidden taken from the published stack only | 4 |
| preview: a draft type counts as new whatever the published stack knows | 2 |
| preview: a field with a published id shown under a new draft type | 1 |
| preview: what the draft's roles show counts | 5 |
| preview: pages not cleaned | 6 |
| ids read in lower case only | 3 |
| member names not read | 23 |
| only `settings` cleaned (not `on`, `visibleWhen`) | 26 |
| title, params and vars not cleaned | 4 |
| keys in formulas not read | 7 |
| ids found only as a whole string | 9 |
| an expression cut inside | 3 |
| the result holds the stored pages | 84 |
| `pagesAsStored` gives the cleaned pages | 4 |
| `copyStoredPages` does nothing (the cached copy) | 0 here; 5 in `packages/server/test/print/strict.test.ts` |

On the head as it is: `packages/jobs/test/tenant-scope.test.ts` and
`packages/server/test/contract/preview-rights.test.ts` 27 passed;
`packages/permissions/test/matrix/part-10b.test.ts` 353 passed;
`packages/server/test/isolation/config-resolved-pages.test.ts` with `print/strict.test.ts` 18 passed.

## Tried and not broken

Pages (`resolveConfig`, one role hiding one field and one closed type; probe
`zz-probe-permissions-pages.test.ts`, output `out-pages.json` in the scratch directory):

- A hidden id in capitals, inside a longer run of hex digits, inside a path, as a member name
  (also in capitals), in a nested array: removed.
- A hidden key in a `formula`, in a path of a formula (`SUM(link.x_secret)`), in a `{= }` segment,
  in the title: removed (the page dropped for the title).
- A `{= }` segment after an unclosed quote or brace: kept, and the print parser
  (`packages/print/src/blocks/settings/segments.ts`) reads the same text as plain text, so no
  formula runs. The two scanners are the same code.
- The formula language has no other way to name a field: names are lower case only, texts are
  `"…"` with `""`, no comment, no function takes a field name as text
  (`packages/formula/src/parse/lexer.ts`). Every formula of a block is a member `formula` or a
  `{= }` segment (`grep "x-widget': 'formula'"` and `ctx.formula(`: five settings, all so named).
- `visibleWhen`, a filter expression, a variable's `initial`, an action operand `{ field }`: the
  node, the element or the page goes. A member of `values` named by the hidden field goes and the
  action stays with the other values, as §5.9 says.
- A field of a type the role may not read; a computed field over a hidden input: removed.
- A slot named like an id is refused by the format (`SLOT_PATTERN`). A block node's own `id` or
  `type` is not read: a node whose `id` equals a hidden field's id stays. Ids come from `newId()`
  and no builder code makes a node id from a field id, so this is no finding; the last sentence of
  §5.9 ("no id of `H` … is in `pages`") is true of what §5.9 lists, not of a node's `id`.
- The 22 fixture stacks, every role set (147 results,
  `pnpm exec tsx …/rev-permissions/over-removal.ts`): no hidden id left in any page, no page
  dropped, and no mention of a readable field lost (question 4). A key shared with a readable field
  or a report measure still removes the formula in the browser's copy only; that is the recorded
  case (DECISIONS, TS10AS15 review).
- Other readers of stored pages: none besides the four that call `pagesAsStored` (template.ts,
  build.ts, procedures/print.ts, procedures/reports.ts). `pagesAsStored` is exported by
  `@erp/config/server` only, not by `@erp/config`. A copy of a result (`{ ...config }`, the
  read-only stage view) falls back to the cleaned pages. No other procedure returns page parts;
  the builder's procedures give the draft to holders of a `config.*` grant (§5.10).
- The cache: the kept copy is a frozen clone whose JSON holds the cleaned pages only; the stored
  pages hang off a WeakMap; the key is tenant, version, features and held roles, and `H` depends
  on nothing else.

Preview (`resolvePreview`, probe output `out-preview.json`):

- The draft's role shows the hidden field; the draft renames its key; drops it and makes it again
  under a new id in the same type; moves it to another published type; moves it to a type only the
  draft has; turns its id into a record type: named in no page, by id or by either key.
- A type the published role may not read, opened by the draft, with an old and a new field: none
  named. A computed field hidden by the effective policy that the draft makes plain: not named.
- A new draft field computed over the hidden field: drawn with id, key, name and type only.
- A preview as roles: fields hidden from the user or from the viewed roles as published: not named.
- A preview of a draft equal to the published version gives exactly `resolveConfig`'s result.
- The exception (fields of a type only the draft has): holds only when the type id and the field
  id are both no live object of the published stack, and only for fields the draft's own rules
  show to the drawn roles; such a type is in no `recordTypes`, so the block is drawn as one the
  user cannot read. Nothing published can be named through it. It is right.
- The record side: `loadAccess` (`packages/config/src/server/loader.ts`) differs from main by the
  one line of `keepResolved`; schema, policy, attributes, `recordTypes`, `roles` and `grants` come
  from the published stack as on main, a preview neither reads nor writes the cache, and
  `preview-rights.test.ts` passes. `config` and `drawn` hold the same cleaned pages.

Reports and print:

- `reports.export` and `reportPage` read the stored page, as print templates do. Every value comes
  through the person's own store and policy: a hidden measure is an empty column, a hidden
  `groupBy`, `thenBy`, sort or filter empties the block or is refused, the heading of a hidden
  field is `''` (`fieldHeading`, from the caller's `recordTypes`), a display condition is evaluated
  without a record. `part-10b.test.ts` (353 cases, values, totals and markers of hidden fields)
  passes on the head. The export is refused in a preview. See findings 1 and 2 for the title and
  `strictProblems`.

Jobs (`zz-probe-permissions-jobs.test.ts`, output `out-jobs.json`):

- A queue scoped to A, a fetch that names B: nothing (the two conditions are both in the claim);
  B's jobs stay `created`.
- `tenantIds: []` on the queue or on the call: nothing claimed, nothing expired. A value that is
  no array of UUIDs (a text, `null`, an array-like object, `%`, an id with SQL after it):
  `TypeError` from `openQueue`, `fetch` and `supervise`, before any statement. Duplicates and
  capitals: the same scope.
- `supervise` of a queue scoped to A with `{ tenantIds: [B] }` or `[]`: nothing; without options:
  A's expired job is retried, B's stays active; the worker's timer on a scoped queue the same.
- The loops of `work` on a scoped queue ran A's jobs only; A's final failures made dead-letter
  copies of A only, and the scoped fetch of `dead` took those only.
- The data cannot widen a scope: the claim compares `data->>'tenantId'`, which is the tenant
  `runJob` runs the job for; a job without it is never claimed by a scoped queue.
- Production: `drainOnce` and `startWorker` are called without `tenantIds` (`routes/cron.ts`,
  `server-admin/src/app.ts`, `apps/worker`, `apps/admin/server/worker.ts`); no request or data
  reaches the option. Without it `openQueue`, `fetch`, `supervise` and `consumeDead` do what main's
  do. Main's additions to `queue.ts` (`failures.openCounts`, `openCountsSince`) only count, and
  main's changes of `run.ts` stay inside the job's own tenant.

## Probe files

Every probe file put next to the tests (`zz-probe-permissions-*.test.ts` in `packages/config/test`,
`packages/jobs/test` and `packages/server/test/print`, one at a time) was deleted; `git status`
shows only this report and the other reviewer's. The jobs probe purged its two test tenants and
dropped its scratch queue. Sources and outputs of the probes are in
`/tmp/claude-0/s/820769409203/scratchpad/rev-permissions/`.
