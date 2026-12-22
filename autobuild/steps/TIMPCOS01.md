# TIMPCOS01 · What exists

## Outcome

A report that TIMPCOS02 to TIMPCOS05 can lean on without searching again. The track adds one function,
`setRecordOwner`, which gives a record another owner. This step names the code it shares, and says for every
place that reads an owner, an audit action or an empty `changes` what it will do when an owner changes. It
changes no code: only the report, and the track's heading in `docs/DECISIONS.md`.

## Read

- autobuild/SPEC.md (whole)
- docs/design/part-40-settings.md: P13 to P15 in section 2; 4.1; 4.2 (the first shape only); section 6,
  "Owner" and "What the independent reviewer examines"; 6a
- docs/design/part-40-settings-review.md, finding 1 and "Files that unmerged work changes too"
- packages/records/src/store/write.ts (whole); index.ts, access.ts, after-write.ts, commands.ts, rights.ts of
  the same folder; computed.ts lines 330 to 622 and `checkRules`; history.ts lines 45 to 120 and 340 to 432

## Owns

- autobuild/reports/TIMPCOS01.md
- docs/DECISIONS.md: at its end the heading `## Final build, track TIMPCO` and `- TIMPCOS01:` lines

## Do not change

- Everything else. No product code, test, contract or configuration.

## Interfaces

**Fixed lines.** The gate reads the lines named here. Each starts a line of the report, spelled exactly so, with its
content behind it on that same line (never as a heading with the text below). A list mark, `#` or backticks before it do no harm.
Every statement names file and line, read in this checkout.

- `Shared parts:` the functions and constants of `write.ts` the new file uses, and of other files of
  `store/`. Expected, to be confirmed or corrected: `locked` (find, lock, ask the rule; `write`),
  `expectedVersionIssues`, `storedOf`, `readAgain`, `idsOf`, `asJson` get the word `export`; `computeStored`,
  `changedComputed`, `computedSets`, `hasStored`, `hasRules`, `checkRules`, `txTime` (`computed.ts`),
  `afterSave`, `callerVersion`, `withCommand`, `holdsOn` are exported already. Say whether
  `update` can stay as it is, letter for letter, and how `applyDeleteRules` (`links.ts`, about line 320)
  writes changed `save` values with `computedSets`.
- `Two things createRecordStore does:` it applies `effectivePolicy` to `deps.policy` and forgets the kept
  totals (`totalsKeyPrefix`, `memory.forget`) after a write. A function outside the store must do both. Note
  that `mayWrite` in `rights.ts` does not apply `effectivePolicy`, so it is no pattern for this.
- `Readers of audit actions:` every place in `packages/*/src` and `tools` that reads `audit_log.action`, above
  all `AUDIT_ACTIONS` in `history.ts` (`backfillVersionsFromAudit`, `hasAuditAfter`), and what
  each does with `record.owner`. Say who runs the backfill, and whether a hand-over can be missing from
  `record_versions` because of it (the hand-over writes its own history row).
- `Readers of owner_id:` every place in `packages/*/src`, `apps` and `templates` that reads `owner_id`, `ownerId`
  or `OWN_RECORDS` of a record, whether it reads the stored row now or a copy, and what an owner change does
  there. Among them: the read and write conditions, `list`, `guard.ts`, `comments/recipients.ts`,
  `jobs/comments-notify.ts`, print, `packages/runtime` (offline overlay, data provider), the change feed, the
  search index, the record index, the totals memory.
- `Readers of empty changes:` who reads `changes` of a history or audit row and what `{}` does there:
  `changedSince` (a later `update` with an older version must still merge), `entryOf` (the entry is left out of
  the history a person sees), `workflows/triggers.ts` (`matchRecordEvent`).
- `Consumers of record.updated:` every `onEvent('record.*')` and `record.updated` consumer and what it does for a
  hand-over. State plainly whether a workflow with trigger `updated` and neither `fields` nor `when` starts
  (attack case 52 of the design, "an owner change starts no workflow", belongs to track TIMPCP; it reads this).
- `Actors:` every kind and its `userId` and `staffId`: a member; system; staff; a support session
  (`packages/server/src/middleware/session.ts` near line 94); a portal request, whose `userId` is the **portal user's** id and
  no member's (`packages/server/src/portal/rpc.ts:116`); a workflow run as a person (`workflows/principal.ts:88`) and as
  a role, with `userId` null (`:111`). Say for each what the guard "made it and owns it" gives.
- `Existing tests to follow:` for each test file of TIMPCOS02 and TIMPCOS03 the nearest existing one and the
  helpers to use (`insertRawRecord` with `ownerId` and `createdBy`, `createTestTenant`,
  `packages/permissions/test/contract/support.ts`, `recipientAccess`, `createWorld`,
  `packages/records/test/totals-memory.test.ts`).
- `Clause number:` the highest `**6.NN**` of records.md on `origin/main` and on every remote branch that changes the
  file. Known on 22 December 2026: `main` ends at 6.15, `origin/claude/final-build-t12d` has 6.16 (`allows`), so
  the new clause is 6.17. Run `git fetch origin` and look again.
- `Unmerged branches:` run `git fetch origin`, then list each remote branch that changes `store/write.ts`,
  `records/src/index.ts`, `records/src/contract.ts`, `docs/contracts/records.md` or `docs/contracts/permissions.md`
  against its merge base with `origin/main`. Known: T12D (`final-build-t12d`: records.md, permissions.md,
  contract.ts, index.ts), T14E (`final-build-c-t14e`: records.md, contract.ts), TINB2 (`final-build-tinb2`)
  and TS10A (`final-build-ts10a`) (records.md); none changes `write.ts`. TINB2 also changes the inside of
  `afterSave`. Say what a merge will need: lines are added, nothing is moved.
- `Existing code used:` for each thing the track needs, the code of this repository it uses
  (`autobuild/CHAIN_D.md`, difference 4). No package is needed.
- `Differences from the design:` every statement of the listed design sections that the code contradicts, or "none".

`docs/DECISIONS.md`: one `- TIMPCOS01:` line with the clause number and why, and one line for each choice the
later steps depend on. TIMPCOS02 to TIMPCOS06 add their lines under the same heading.

## Done when

- the report has every line above, each with file and line numbers
- `docs/DECISIONS.md` ends with the heading `## Final build, track TIMPCO` and its `- TIMPCOS01:` lines
- `git status --short` shows only the report and `docs/DECISIONS.md`

No `pnpm verify` is needed: the step changes no code.

## Out of scope

- Any code, test or clause. A defect found on the way is written into the report under `For the chain session:`.
