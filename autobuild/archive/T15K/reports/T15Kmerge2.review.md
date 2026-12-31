# T15K, review of merge 2 (5023a18ad, 7a3f355bd)

**Verdict: one change is needed before landing (finding 1, medium).** The textual merge is right: nothing either side
added or fixed is lost or doubled. Finding 1 is a semantic conflict git cannot see: main's new `audit.list` and audit
export show a reader without `customize` details of this track's rows that the track answers only with `customize`.
Findings 2 and 3 are low; finding 4 is a note.

**`docs/contracts/tenancy.md` at sha256 `e87bd4d1b7918a4c34b900ae96329962fb694a4c7807ab4e0da4ce08d27e3407` is approved.**

Reviewed by an agent that did not see the work.

## Findings

### 1. Medium: the workspace's audit log shows `customize`-only tax data to a reader without `customize`

`packages/server/src/procedures/audit.ts:87-102` (`MONEY_SHOWN`), used at `:229-236`.

- Main's rule (T12G merge review, `docs/DECISIONS.md:6259`, `docs/THREAT_MODEL.md:555`): `audit.list` and
  `GET /api/audit/export` need `manageMembers`, so a row about workspace settings shows a reader without `customize` only
  what every member reads elsewhere.
- This track adds two object kinds that are in none of main's lists, so their details pass whole:
  - `tax_registration` (`finance.tax.registration.create`, `.update`, `.remove`): entity, country, state, scheme, days,
    `vatNumberChanged`. `finance.tax.registrations.list` answers these only with `customize`.
  - `vat_check` (`finance.vat.asked`, `finance.vat.checked`): country, entity, status. The stored checks
    (`finance.vat.history`) are answered only with `customize`.
- Proven by calling `auditDetails` with `grants.customize: false` on one row of each kind: both details came back unchanged.
- Limits of the harm: no VAT number, name or address is in these rows; the reader needs `manageMembers`; row-level security
  still holds each reader to their own tenant; `audit.log` and `finance.tax` are both off unless granted. No data crosses tenants.

Fix, in the `MONEY_SHOWN` map after the `exchange_rate` entry:

```ts
  // `finance.tax.registrations.list` and `finance.vat.history` answer with `customize` alone, and
  // these rows hold no `changes`: nothing of them is shown without it.
  ['tax_registration', new Set()],
  ['vat_check', new Set()],
```

`shownChanges` then answers `{}` for both. Also:

- name the two kinds in the file comment (lines 14 to 16) and in the row at `docs/THREAT_MODEL.md:555`;
- add a case to `packages/server/test/procedures/audit.test.ts`, "audit.list: money settings only `customize` reads":
  with rows of both kinds (`seedRows` is enough), the auditor gets `{}` in the list and the export, the admin the whole detail.

This changes a permission rule, so CLAUDE.md asks for an independent review of the fix.

### 2. Low (optional): changes of tax settings are cut although every member may read them

Same map, entry `legal_entity`. `finance.tax.settings.set` and `money.pack.applied` write under the kind `legal_entity`. A
reader without `customize` sees `{ changes: {} }` for the first and `{}` for the second, although `finance.tax.settings.get`
and `money.packs.status` answer every member. It errs on the safe side, so it does not block.

Fix, if wanted: add `'offeredCodes'`, `'defaultSalesCode'`, `'defaultPurchaseCode'` and `'exemptionOptions'` to the
`legal_entity` set. Leave `knownCodes` out: no procedure answers it.

### 3. Low: a stale sentence about the appliers (from the track, not from the merge)

`docs/ARCHITECTURE.md:8793`, "**Appliers.**": "The list is empty today: part 15 adds `tax` (T15K), part 18 `chart` (T18L)."
The merged tree registers `tax` (`packages/server/src/packs/appliers.ts`).

Fix: "It holds `tax` (part 15, T15K); part 18 adds `chart` (T18L)."

### 4. Note: `node tools/checks/report.mjs` fails, and the cause is main's

It says `suite test:split result should be "pass" as in suites.json`. `docs/BUILD_REPORT.md` has two `test:split` rows (line 91
`fail`, line 93 `pass`) and two `kpi:ai` rows (92 and 169). Main's file has the same four rows at b97228fce, and `suites.json` is
main's. The check is not in `tools/checks/index.json`, so `pnpm check` does not run it. When the closing step writes its suite
readings, drop the older row of each pair. This track's own `kpi:ai` row was rightly dropped.

## What was checked

**1. Nothing lost or doubled**

- Every path of the four trees (base 869ea4c4d, 455381e6e, b97228fce, 5023a18ad) was compared by script. A file changed on one
  side only is that side's; the one exception is `autobuild/kpi.json`, main's on purpose.
- The files changed on both sides were compared line by line as multisets. The only differences are the resolved ones: the
  tenancy §1.4 line and its hash, the CONTRACT line, the feature-key title, the table counts, the last operand of two filters,
  the wrapped list of reads in the billing matrix, and the dropped `kpi:ai` row.
- 7a3f355bd differs from 5023a18ad only by the review of T15KS08, its hardening test and `state.json`, as e6785acc5 has them.
- Counts from the code: 57 restore, 44 keep (42 without the feed pair), 2 counter, 3 guard, 3 transient, 109 tables; they match
  the test. 74 feature keys, none twice, main's first and then `money.packs`, `finance.tax`; the contract test, both helper
  plans and the billing matrix agree.
- `client-role.extras.json`: 162 entries, none twice; main's `SELECT, INSERT` on the audit tables plus the track's four tables.

**2. What main now demands**

- `hosting.enter` (TS6A): the finance and packs code reaches the database only through the caller's `getTenantDb` handle, its
  `commitChange` and `platformApi`. Closures that `commitChange` may run a second time set their state again. The handlers pass
  unknown errors on, so main's new refusals keep their own answers.
- Reporting copy (TS9A): only the CSV export asks for it; no finance or packs read does.
- Generated tables and moves (TS10A): they concern record tables only; the four tables are ordinary ones.
- Standby (TS7A): the list comes from the catalog; the four tables have primary keys and are logged, so they are copied.
- Restore and export: all four are in `TENANT_TABLES`; the staff export reads the catalog.
- Data sources and quotas (T09F): `finance.vat.check` has its own daily cap and needs no `QUOTA_SITES` entry; `quota-sites` passes.
- Network allow-list (T12F): it is applied on the request path, before any handler.
- Audit (T12G): finding 1. Both log tables are covered: rows go through `commitChange`, and the VAT cap counts through
  `OUTBOX_SOURCE`.
- Stored AI conversations (T13D): no contact with this track.
- Migrations: 1420 and 1500 to 1502 clash with no number; the runner applies whatever is not recorded, so main's higher
  numbers being applied first does no harm.

**3. Contract**

- The merged tenancy.md is exactly main's text plus one inserted clause with the two exceptions (`country_pack_entities`
  without `DELETE`, `tax_vat_checks` with `SELECT, INSERT`). They match migrations 1420 and 1502. The other two tables have all
  four verbs, which is the clause's default. Main's audit, hosting and registry clauses are whole.
- The CONTRACT merge line names the right file, the right new hash and the hashes of both parents. In the frozen manifest only
  the tenancy.md entry differs from main. `frozen` passes: 53 files.

**4. Isolation and permissions**

- The four tables keep `tenant_fn.protect`, a primary key starting with `tenant_id`, and their revokes. Both sides' isolation
  and matrix cases and inputs are present. The only weakening found is finding 1.

**5. Documents**

- No conflict marker. No line of either side changed its section. No broken relative link in the changed documents.
  `starter.ts` and its test are gone and no code uses them; T14K's spec is in `autobuild/archive/T14K/`.

Static checks run alone, all exit 0: frozen, contract, log-tables, feature-keys, migrations, owner-docs, runbook,
settings-docs, markers, imports, db-access, quota-sites, public-api, record-tables, layout, literal-text, licences, claude-md,
env-example, notify-only, staff-jobs, egress-only.

## What was not checked

- No type check, no test suite, no database, no server, no `pnpm verify`, as asked. That both sides' code compiles together and
  the merged tests pass is for the runs beside this review.
- `pnpm test:split`, K1, K2 and the rehearsals (upgrade, tenant restore, standby) were not run on the merged tree.
- Main's own new code was read only where it meets this track.

## Second look: the repair of finding 1

**Verdict: approved. The repair closes finding 1; nothing blocks landing.** Three low notes on wording and one optional
test addition follow. Reviewed on the uncommitted diff of `packages/server/src/procedures/audit.ts`,
`packages/server/test/procedures/audit.test.ts` and `docs/THREAT_MODEL.md`, by an agent that did not see the work.

### Findings (all low, none blocks)

1. **A code comment says a little too much.** `audit.ts`, in `MONEY_SHOWN`: "No member of these is read without the grant".
   `finance.vat.check` needs no grant and answers country and status to any member who already knows the number. What needs
   `customize` is the registrations and the history of checks. Cutting the rows is still right. Fix:
   `// Shown to nobody without the grant: registrations and the history of checks need it, and the rows hold no `changes`.`
2. **"Nothing" means the detail.** Such a reader still sees that a row exists: its action, object kind, object id, actor, time
   and request id, and can filter by them. So they learn that a registration was made, changed or removed, by whom and when,
   and, from an `asked` row without its `checked` row, that a check got no stored answer. They do not learn the entity, country,
   scheme, days, number or result: the object ids are fresh `newId()` values, and no filter looks into the detail. This is the
   log's rule for every kind (an unreadable record also keeps its row with `{}`), so it is accepted. To be exact, in
   `docs/THREAT_MODEL.md` replace "shows that reader nothing (track T15K)" with "gives that reader `{}` (track T15K)", and in
   the file comment of `audit.ts` "without it they show nothing" with "without it their detail is `{}`".
3. **Two doc comments still say "money settings" only**: `shownChanges` and `auditDetails` in `audit.ts`. Fix: "money or tax
   settings".
4. **Optional test addition.** The test covers create, update, asked and checked, not `finance.tax.registration.remove`. It has
   the same kind and the same code path, so this is no gap in the repair. If wanted: call
   `finance.tax.registrations.remove` with `{ id: made.id }` after the VAT check and add its action to the expected list.

### What was checked

- **Every row the tracks write.** `packs/` and `finance/` hold seven `commitChange` calls: `money.pack.applied` and
  `finance.tax.settings.set` (kind `legal_entity`); `finance.tax.registration.create`, `.update`, `.remove` (kind
  `tax_registration`); `finance.vat.asked`, `finance.vat.checked` (kind `vat_check`). The two new map keys match the last two
  kinds exactly. The `tax` applier writes no audit row of its own. Neither kind has had another name in the history of `packages`.
- **`legal_entity` rows without `customize`.** `money.pack.applied` has no `changes`, so it gives `{}`. A settings row gives
  `{ changes: {} }`: none of its five members is in the shown set, and even their names are cut. Both show less than
  `money.packs.status` and `finance.tax.settings.get` answer every member (finding 2 above, still optional).
- **Both logs, list and export.** The reader joins v1 and v2 in one source and masking is by object kind after it, so the table
  makes no difference. `audit.list` and the export (CSV and JSON lines) both go through `auditItems`. No other code of the
  client app shows these rows; record history reads kind `record` only.
- **Staff view.** The staff `audit.list` shares only the page reader, not this masking; the change does not touch it. Its own
  cleaning hides country, region, scheme and days, and keeps ids and `status`.
- **A reader with `customize`** loses nothing: `auditDetails` returns the detail before it looks at the map.
- **The test fails without the fix.** By reading, not by running it that way: without the two entries `MONEY_SHOWN.get(kind)`
  is undefined, the detail is returned whole, and `toEqual({})` fails on all four rows; the export check would fail on `"DE"`.
  The test also proves that the auditor is refused by both tax procedures and that the admin gets all four rows with their detail.
- **Run once with the fix:** `packages/server/test/procedures/audit.test.ts`, 25 of 25 passed.

Not run: any other suite, a type check, `pnpm verify`.

## What became of the findings (orchestrator)

1: repaired, with the wording of the second look's notes 1 to 3. 2: left cut, recorded in `docs/DECISIONS.md`. 3: T15KS10
corrects the sentence, as its brief says. 4: main's own rows, T15KS10 corrects what `report.mjs` names. The second look's note 4 (no
case for `finance.tax.registration.remove`): not added, same kind and code path.
