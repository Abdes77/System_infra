# TIMPL1S04: Staff permission and procedures

## Outcome

Staff with `intake.profiles` can review offers and publish, replace, rename and retire profiles through `staff.intakeProfiles.*`. Nothing is published without every unfamiliar header confirmed, and no answer or audit row tells whose offer it was or what it said. All attack cases pass.

Track TIMPL1 builds the shelf of learned import profiles: a workspace offers how the columns of a file
map to fields, staff publish it as a profile that names no workspace, and any workspace may then read
it. The platform tables are shared between workspaces, so **nothing of one workspace's data may reach
another through them**. Nothing calls the functions until a later track (TIMPL). `docs/design/part-40-changes.md`
is "the design"; decisions L3 to L9 are its section 6.

## Read

- The design: L4 to L7, L9, "Staff side" of section 7. `docs/HOWTO.md`: "Add a staff permission".
- `packages/server-admin/src/procedures/setting-presets.ts` (pattern), `templates.ts` (`checkId`), `index.ts` (wiring), `packages/server-admin/src/audit.ts`, `config/template-store.ts` (`stateOf`: newest published version).
- `packages/api-contract-admin/src/meta.ts`, `roles.ts`; `packages/server-admin/test/intake-profiles/support.ts` (S02's helpers: use them).
- Never read these whole; search the anchor, read around it: `packages/api-contract-admin/src/contract.ts` (`const settingPresets`, `const staff = `); `packages/config/src/contract.ts` (`export interface FieldBody`); `docs/HOWTO.md` (`^## Add a staff permission`); `docs/design/part-40-changes.md` (`^\*\*L`, `Staff side`); the catalogs in `packages/i18n/locales` (`design.manage`).
- `packages/server/src/intake/learned/format.ts` (S01), `packages/server-admin/test/intake-profiles/attack.test.ts` (S02), migration `4030` (S03).

The race helper `meetAt` (`packages/server-admin/test/intake-profiles/support.ts`): read the note on it in `autobuild/reports/TIMPL1S02.review.md`.

## Build

1. **Permission.** `'intake.profiles'` in `STAFF_PERMISSIONS` (`roles.ts`); `STAFF_ROLES.support` unchanged, no migration (`owner` holds every name). Label and description in `packages/i18n/locales/en.json`, namespace `admin`, `permissions`, beside `design.manage`; then
   `pnpm i18n:test-language` writes `ar-XB.json`. These two are all the languages there are. Lists that pin the names and gain it: `packages/server-admin/test/coverage.test.ts` (the refused set), `packages/db/test/platform/staff-roles.test.ts` and `tools/seed/platform.test.ts` (`OWNER_BY_DEFINITION` in both; nothing else under `tools` changes).
2. **Contract.** `packages/api-contract-admin/src/intake-profiles.ts` (imports `adminProcedure` from `./meta.ts`, never from `contract.ts`); in `contract.ts` one import and one member `intakeProfiles,` in `const staff`. (The setting presets are written inside `contract.ts`; there is no file of theirs to copy.)
   **The inputs of `publish`, `reject`, `rename` and `retire` are `z.strictObject`**: the audit summarises the raw request and `REDACTED_INPUT` knows exact names only, so an unknown member would be kept word for word.
   Two pinned lists of procedures gain the eight: `packages/server-admin/test/gate/gate.test.ts` and `test/overrides/no-record-data.test.ts` (writes there with ids that do not exist).

| Procedure | Input | Answer |
| --- | --- | --- |
| `offers` | `{ state?, cursor? }` (default `offered`) | `{ rows, nextCursor }`, 50 a page, oldest first: id, state, offeredAt, reviewedAt, reason, profileId, template and tables (number), unfamiliar (number) |
| `offer` | `{ offerId }` | that row, `body` and `readable`, `unfamiliar` (the joined list), `hidden` (number), `profiles`: published ones that share a signature (id, name, version, body) |
| `publish` | `{ offerId, name, confirmHeaders, profileId?, replace? }` | `{ profileId, version }` |
| `reject` | `{ offerId, reason }` (the four codes) | `{}`; the offer's text is deleted |
| `list` | `{ state?, cursor? }` | `{ rows, nextCursor }`: id, name, version, state, publishedAt, updatedAt, tables |
| `get` | `{ profileId }` | that row, `signatures`, `body` |
| `rename` | `{ profileId, name }` (1 to 80) | `{ profileId, name }` |
| `retire` | `{ profileId }` | `{ profileId }`: no longer answered to anybody |

   The SQL function checks only size and shape, so the row's text is not trusted: `template`, `tables` and `body` come from `readLearnedBody` alone and are null when the text is gone or fails (`readable: false`); of `unfamiliar` only entries
   that pass `headerIssue` are shown, the others counted in `hidden`. No raw text of a row in any answer or error; one bad offer never breaks a page. Remembered withdrawals (no `offered_by`) are not listed.
   **A name** (`publish` of a new profile, `rename`; one shared check) goes to every workspace: trimmed, 1 to 80, no `\p{C}`, and refused with the code when `headerIssue` says `email`, `url` or `phone`. When joining without `replace`, `name` is ignored.
   No answer holds the tenant's id or name or `offered_by`, and none says how many workspaces are behind a profile.
3. **Handlers.** `packages/server-admin/src/procedures/intake-profiles.ts` with `authDb('admin')`; wired by one added block under `staff` in `procedures/index.ts`. An unknown id: `NOT_FOUND`; a malformed one: `VALIDATION`; a state that no longer fits: `CONFLICT` with a reason code.
4. **The check of a publish** is one pure exported function in its own file (`packages/server-admin/src/intake/publish-check.ts`): offer body, offer list, template document, `confirmHeaders` in; the parsed body or issues (path and code, never a text) out. In this order:
   `readLearnedBody`; the template by its key, newest **published** version, never a draft; every `typeKey`, `fieldKey`, `match.fieldKey` and `also` is a type of it and a live field of that type; the signatures of the row equal, as a set, those of the body's tables; every text of the offer's
   list passes `headerIssue`; `confirmHeaders` equals, as a set, the offer's list joined with `unfamiliarHeaders(body, words)`. `words` are the keys of types and fields and every language of their labels. One too few or too many refuses.
5. **The lock.** `publish`, `reject`, `rename` and `retire` each run in one transaction that calls `platform.intake_profiles_lock()` first and reads any state only after it, in a later statement. **`publish`**: the lock, then the offer `for update` (`offered`, else `CONFLICT`), the check, the write, the audit row.
   - Without `profileId`: a new profile (id from `newId()`), version 1, with the parsed body.
   - With `profileId`: the profile must be `published` and share a signature with the offer; the offer stands behind it. Only `replace: true` puts the offer's text and signatures into it, version + 1. Then the offers behind it whose body no longer equals the profile's stay `published`.
   - `replace` without `profileId`: `VALIDATION`.
   A retired profile keeps its text until its offer is withdrawn.
6. **Audit** (`audit.ts`): `staff.intakeProfiles.offers`, `.offer`, `.list`, `.get` in `READ_ONLY_PROCEDURES`; `'staff.intakeProfiles.publish': ['confirmHeaders']` in `REDACTED_INPUT`. Each change calls `context.audit.record(tx, { target, detail })` in its
   transaction, `target` `intakeOffer:<id>` or `intakeProfile:<id>`, `detail` ids, version, state and codes only.
7. **Tests** in `packages/server-admin/test/intake-profiles/`: `procedures.test.ts` (each procedure, paging, conflicts, one audit row per change, none for a refusal, replace and not replace, a body whose template has a newer draft;
   titles `case 38:` 3 or more: a name with a line break or `\u202e`, one that is an e-mail address, a web address or a phone number, one of blanks, by `publish` and by `rename`; `unreadable:` 1: an offer that fails the format among good ones in `offers` and `offer`) and
   `publish-check.test.ts` with two or more titles that start `KIMP54:`: the 5,000 bodies of `wrongBodies` with the seed of S01 through the pure check, and one body of every kind that the table can hold through `staff.intakeProfiles.publish` itself. Report `KIMP54 publish:` with both counts.

If an attack case of S02 is itself wrong, correct it without weakening it and list it under `Attack cases changed:`; else `none`.

## Do not change

- `packages/intake` (another track's unmerged work): no change and no stand-in of it. If something is
  missing or wrong there, report `STATUS: BLOCKED` with the exact name.
- Frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`). No frozen clause changes in
  this track; if one seems needed, stop and report `STATUS: BLOCKED`.
- The plan, the briefs, `autobuild/steps/` and every build tool.
- `packages/db/src`, the migrations, `packages/server/src`, `packages/server/test/intake`; `.dependency-cruiser.cjs`. If S03's function is wrong, say so and report `STATUS: BLOCKED`.
- No screen and no text for one (builder rule 16). The staff part is imported by staff packages only.

## Decisions to write

- Strict inputs for the four changing procedures, and why. An unreadable offer is shown as such, without its text. The check of a profile's name.
- 5,000 wrong bodies go through the check `publish` calls, and one of each kind through the procedure: 5,000 calls would cost the suite minutes.
- Joining a profile needs a shared signature; `list` takes a state and a cursor like `offers`; what `replace` does; the lock order.
- The familiar words of the template are every language of its labels, and its keys.

## Working on this machine

- `pg_ctlcluster 16 main start` first (safe to repeat).
- Your gate, printed: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPL1S04').checks)console.log(c.cmd||c)"`.
  First run `node autobuild/steps/timpl1-checks.mjs static` (typecheck, lint and check side by side) and your own test files. Never two test runs at once: they share one database.
- Then the full run, once, in the background (17 to 30 minutes):
  `mkdir -p .tmp/timpl1 && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpl1/TIMPL1S04.log 2>&1 &`, and wait with
  `timeout 240 sh -c 'until tail -n 1 .tmp/timpl1/TIMPL1S04.log | grep -q "^exit "; do sleep 5; done'`, repeated. Right after it ends, before any other verify command (it empties
  the folder): `cp .tmp/verify/vitest.json .tmp/timpl1/TIMPL1S04-verify.json`. The gate reads that copy **and** the log. Report line: `Verify: exit 0`, alone on its line; also `Verify time: <s> s`.
  **Any change of code after the run began needs a new full run**, a comment or a format too: the gate compares the files' times with it. The report and `docs/` may still change.
- A failing test outside your work: run its file alone. If it passes, run the full verify again and note it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never skip, retry, loosen or raise a limit.
- A report line this brief names is **one line that starts at column 0** with the given words and goes on after the colon: no list sign, no bold, no line break; for example `Attack cases changed: none`.
- Decisions: lines at the end of `docs/DECISIONS.md` under `## Final build, track TIMPL1` (make the heading if it is not there), each `- TIMPL1S04: ...`. Change no line of another track.
- No commit, no push. Under `autobuild/` write only your report.

## For the reviewer

- You changed no code: do **not** run the full verify; the builder's run stands. Run the step's own checks (the gate, printed as above) and say so.
- You changed code, or a test: run the full verify as above when you are done, keep its log and JSON under the same names (they replace the builder's), and write `Verify after the review: <result>, <s> s` in your report. The gate fails without it.
- Confirm that `git status --porcelain autobuild/steps autobuild/plan.json` prints nothing. List changed frozen files (none expected).

## Done when

- `pnpm test packages/server-admin packages/api-contract-admin` passes, cases 20, 24, 37 and the races included; the pinned lists and the catalog tests pass.
- Both `KIMP54:` titles pass and the counts are in the report.
- The dependency check passes unedited.
- The report has `Lock order:` and `Attack cases changed:`; the decisions are written; `Verify: exit 0`.
