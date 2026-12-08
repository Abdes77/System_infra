# Spec of track T07C: comments, mentions and the timeline

Part 7 of `docs/plan/BUILD_ORDER.md`, second half of work group F3 of `docs/plan/ROADMAP.md`.
The design is `docs/design/part-07.md` (sections 3.2, 4.5, 5, 10.2); it holds the exact names
and this spec points at them. Step ids are `T07CS01` to `T07CS11`. Migrations of this track:
tenant `0720`, `0721`; no platform migration, no online step. Branch `claude/final-build-t07c`.
Needs: T07A (`notify`, `recipientAccess`, the people lookup) and T03 (`store.history`,
`useRecordHistory`, `commandId`) merged.

Words: a *comment* is a person's text about one record; a *reply* is a comment under another.
A *mention* is a person named in a comment with `@`. The *timeline* is the list of everything
about one record by time: comments, field changes, other entries. An *activity entry* is a line
another part writes into the timeline ("the approval was decided").

## Where the track starts

- T07A: `notify`, `commitNotify`, `defineNotificationKind`, `recipientAccess`, `people.list`,
  `usePeople`, `usePeopleNames`, the inbox.
- T03: every record write adds a `record_versions` row; `records.history` and the hook
  `useRecordHistory` return the changes a reader may see; block `recordHistory` shows them.
- No comment table or procedure exists. `BlockRuntime` takes optional members for new abilities.

## Requirements

- **Q7.41 Tables.** `tenant.comments` and `tenant.activity` as design 3.2, protected, with
  Drizzle descriptions, row factories and `client-role.extras.json` lines; `tenant.activity` is
  insert-and-read only for the client role.
- **Q7.42 Comment store.** `listTimeline`, `createComment`, `editComment`, `deleteComment` and
  `parseMentions` (design 4.5). A mention token is `@[<user id>]`; at most 20 per comment;
  tokens that name no member are kept as text and not stored in `mentions`. A reply's parent is
  a comment of the same record that has no parent. Deleting empties `body` and `mentions`.
- **Q7.43 Activity entries.** `defineActivityKind` and `logActivity` (design 4.5); `data` holds
  identifiers and counts only and at most 2,000 bytes; an unregistered kind throws.
- **Q7.44 Procedures.** `comments.list`, `create`, `edit`, `remove` as design 4.5, feature
  `records.comments`. Each answers only when `ctx.store.get(typeId, recordId)` answers;
  otherwise `NOT_FOUND`. `edit` is for the author only; `remove` for the author or the grant
  `customize`. `create` with a repeated `commandId` returns the first result (T03's
  `claimCommand`). Writes go through `commitChange` with the audit actions and events of the
  design.
- **Q7.45 One list, newest first.** `comments.list` returns comments and activity entries in
  one statement with keyset paging on `(at, id)`; a deleted comment that has replies appears as
  `deleted: true` without body; one without replies does not appear.
- **Q7.46 Mention and reply notifications.** Job `comments.notify` (design 4.5) notifies the
  mentioned people, the parent's author and the record's owner, never the author, each at most
  once per comment, and only people for whom the record is readable. Kinds `comment.mention`,
  `comment.reply`, `comment.on_owned` with the defaults of the design and catalog texts.
- **Q7.47 Hook.** `BlockRuntime.timeline` and the wrapper `useTimeline`; the runtime provides
  it from `comments.*`, refetches with the 30-second poll, applies a posted comment at once and
  rolls it back on refusal. The frozen hooks test is untouched.
- **Q7.48 Block `timeline`.** Settings as design 4.5; registered in `standard.ts`; with
  `changes` it merges `useRecordHistory` by the rule of the design (never shows an entry older
  than the newest "oldest loaded" time of a feed that has more); it renders nothing without the
  feature; `print()` prints the loaded entries; `docs/BLOCKS.md` describes it.
- **Q7.49 Composer.** A text area; `@` opens a people combobox (`usePeople`) that follows the
  combobox pattern of the search box; a chosen person is stored as a token and shown as a name;
  reply, edit and delete of own comments; texts from the catalog; logical directions only.
- **Q7.50 Browser proof.** `e2e/timeline.spec.ts` (post, reply, mention reaches the other
  person's inbox, edit, delete, changes appear between comments, a person without the right to
  read the record gets no notification) and `e2e/a11y/timeline.spec.ts` pass.
- **Q7.51 Isolation and permissions hold.** The seven attack cases of design section 5 (T07C)
  and the job case are in the isolation suite; `packages/permissions/test/matrix/part-07c.test.ts`
  has at least 40 cases in both storage settings and K2 counts them.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks, with two tables, four procedures, one job | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with `part-07c.test.ts` | `pnpm kpi:k2 --gate` |
| K4 upgrade | passes with `0720`, `0721` | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| KC1 `comments.list` first page, 5,000 comments on one record, p95 | at most 50 ms | `pnpm test packages/server/test/comments/kpi.test.ts` |

## What changes for people using the app

With `records.comments` on and a `timeline` block on a page: people who may open a record can
comment on it, reply, mention colleagues with `@`, edit and delete their own comments, and see
comments and field changes in one list. A mentioned person is notified if they may open the
record. Nothing changes for a tenant without the feature key.

## Frozen clauses changed

None. Comments are not record data of the store; records.md and permissions.md are not edited.
If a frozen test fails, the step stops and reports.

## Out of scope

Attachments in comments. Reactions. Rich text. Comments by email reply. Following a record
without commenting. Entries written by workflows, approvals or logged calls (parts 8 and 10 call
`logActivity`). Searching comments.

## Decisions taken by default

- Commenting needs only the right to read the record.
- The body is plain text with mention tokens; line breaks are kept; addresses starting with
  `https://` are shown as links; no HTML and no Markdown.
- One level of replies.
- Field changes are not copied: the block reads them from T03's history and merges in the
  browser (design 2.2).
- `tenant.activity` has no writer in this part; the function and the table exist for parts 8
  and 10 (design 3.2).
- If `tools/kpi/k2.mjs` does not read `packages/permissions/test/matrix/*.test.ts` when
  T07CS09 starts, the step adds that glob.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T07CS01 | Tables | build | Tenant migrations `0720`, `0721`; Drizzle descriptions; row factories; `client-role.extras.json` lines; `packages/db/test/comments-tables.test.ts`. Proven by `pnpm db:migrate`, the test, `pnpm kpi:k1 --gate` | opus, medium | fable, high (isolation) | Q7.41 |
| T07CS02 | Comment store and activity entries | build | `packages/server/src/comments/{store,mentions}.ts`, `packages/server/src/activity/log.ts`; feature key `records.comments`; `packages/server/test/comments/{store,mentions,activity}.test.ts`. Proven by the tests | opus, high | opus, medium | Q7.42, Q7.43, Q7.45 |
| T07CS03 | Procedures | build | Contract `comments.ts`, handlers, isolation inputs; `packages/server/test/procedures/comments.test.ts`; K1 cases 1, 2, 3, 5, 7. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | fable, high (permissions) | Q7.44 |
| T07CS04 | Notifications for comments | build | `packages/server/src/jobs/comments-notify.ts`; the three kinds in `notifications/kinds.ts`; catalog texts; `packages/server/test/comments/notify.test.ts`; K1 cases 4 and 6. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | fable, high (permissions) | Q7.46 |
| T07CS05 | Hook and runtime | build | `BlockRuntime.timeline`, `useTimeline`; runtime wiring; `packages/runtime/test/timeline.test.tsx`. Proven by the test, `pnpm test:contract` | opus, medium | opus, medium | Q7.47 |
| T07CS06 | Block `timeline` | build | `packages/blocks/src/blocks/timeline/{index,settings,model,Component}.tsx`; the merge with `useRecordHistory` in `model.ts`; registration; `docs/BLOCKS.md`; `packages/blocks/test/timeline.test.tsx` (the merge rule, paging of both feeds, print). Proven by the test | opus, high | opus, medium | Q7.48 |
| T07CS07 | Composer with mentions | build | `packages/blocks/src/blocks/timeline/Composer.tsx`; reply, edit, delete; catalog keys; tests. Proven by `pnpm verify` | sonnet, high | opus, medium | Q7.49 |
| T07CS08 | Browser suites | test | `e2e/timeline.spec.ts`, `e2e/a11y/timeline.spec.ts`; `minPassed` raised. Proven by `pnpm test:e2e` | opus, medium | opus, medium | Q7.50 |
| T07CS09 | Hardening | harden | `packages/permissions/test/matrix/part-07c.test.ts`; any attack case not yet present; `effect` on the four procedures; `packages/server/test/comments/kpi.test.ts`; repairs. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, the kpi test | opus, high | fable, high (isolation) | Q7.51 |
| T07CS10 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; `node tools/accept/run.mjs --floor`; the kpi test; the latest run of GitHub job `e2e` read | opus, medium | opus, medium | all |
| T07CS11 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (comments, activity entries, the timeline's two feeds), `docs/HOWTO.md` ("How to write an entry into the timeline"), `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md`, `docs/DATA_MODEL.md` names. Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order and dependencies: T07CS01, T07CS02, T07CS03 in that order. T07CS04 after T07CS03.
T07CS05 after T07CS03; T07CS06 after T07CS05; T07CS07 after T07CS06. T07CS04 and T07CS05 to
T07CS07 touch different packages and may run at the same time. T07CS08 after T07CS04 and
T07CS07. T07CS09, T07CS10, T07CS11 last, in that order.
