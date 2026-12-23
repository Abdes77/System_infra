STATUS: DONE

# TADIS05a: origins, writing and reading the row

Verify: exit 0 (joined run of 05a, 06a, 07a, 10a, 05b, 10b, 11a, 12a)

New: `packages/server/src/origins/` (`store.ts`, `count.ts`, `read.ts`, `sources.ts`, `sources.json`, `address.ts`; 561 lines),
`packages/server/test/origins/` (`store`, `count`, `read`, `sources` tests and `support.ts`). Changed: the two catalogs, the
namespace list of `packages/i18n/test/i18n.test.ts`, `docs/DECISIONS.md` (lines at its end).

## Done when

`pnpm test packages/server/test/origins/store.test.ts packages/server/test/origins/count.test.ts
packages/server/test/origins/read.test.ts packages/server/test/origins/sources.test.ts`: `Test Files 4 passed (4)`,
`Tests 65 passed (65)`. `pnpm test packages/i18n`: `Tests 8 passed (8)`.

- `store.test.ts`: 20 calls at once with one key (one row) and with 20 keys (20 rows, one first); a repeat; the same key at
  another record; a second arrival; each consent; a key of 201 characters and 25 other malformed inputs refused by the name of the
  member; objects at the exact limit of their column; a tenant without template, feature or advertising. The second source is in
  `sources.test.ts`, from the call to the reading.
- `count.test.ts`: with and without a platform; the second row of the same platform and of another; one instant in Tokyo, New York
  and UTC; 20 calls at once count once, with one key and with 20; 20 records at once count 20; `moveCount` never below 0.
- `read.test.ts` on the CRM template with stores of real roles: a role without the type, a record of another tenant, a deleted
  record, an id of nobody, an unknown type and a malformed id give the same error, and no origin was read before the record; no
  answer holds a click id, lead id or account number (searched in the JSON).
- `node autobuild/steps/tadi-checks.mjs free`, `attacks TADIS05a`, `scope TADIS05a`: each `ok`. Cases run: landing-1 to
  landing-5, foreign-ids-5, leaks-4. None moved.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0.

The addition of the prompt (`origin.consent.changed`), in `store.test.ts` under "consent": a new row with `denied` sends one event
with exactly `{ typeId, recordId }`; `granted` and `unknown` send none; a repeat sends none; each `setOriginConsent` sends one, also
for a record without an origin; a rolled back transaction leaves neither row nor event, for both functions.

Rule 14: nothing searched for, the step is platform-specific. Used from the repository: `localDay` and `isTimeZone` (`@erp/money`),
`writeEvent` (`@erp/db`), the platform's `URL`; in the tests `leadTenant`, `ownRole`, `principalOf`, `inChange`, `asMigrator`,
`seedTenant`.

Provides:
- `origins/store.ts`: `writeOrigin(tx: TenantWriteTx, row: OriginRowInput): Promise<{ id: string; first: boolean; repeated: boolean }>`;
  `setOriginConsent(tx: TenantWriteTx, input: { typeId: string; recordId: string; consent: OriginConsent }): Promise<number>`;
  types `OriginRowInput` (with `timeZone: string | null`), `OriginConsent`; `isUuid(value: unknown): value is string`
- `origins/count.ts`: `moveCount(tx: TenantWriteTx, from: LeadCountKeys, to: LeadCountKeys): Promise<boolean>`;
  `countDay(at: string, timeZone: string | null): string`; `countLead(tx: TenantWriteTx, keys: LeadCountKeys): Promise<void>` (for
  `writeOrigin` only); `LeadCountKeys = { day; platform; accountId; campaignId; adGroupId; adId }`, null is kept as `''`
- `origins/read.ts`: `originOf(store: RecordStore, db: TenantDb, typeId: string, recordId: string): Promise<OriginView | null>`;
  `originsForResults(tx: TenantReadTx, typeId: string, recordId: string): Promise<OriginRow[]>`; types `OriginView`, `OriginRow`
- `origins/address.ts`: `landingText(url: string | null): string | null`, `referrerHost(url: string | null): string | null`
- `origins/sources.ts`: `originSource(key: string): OriginSource`, `addOriginSourceForTests(source: OriginSource): () => void`
- the event `origin.consent.changed { typeId, recordId }`
- `test/origins/support.ts`: `plainTenant`, `arrival`, `write`, `rowsOf`, `countsOf`, `consentEvents`, `everythingOf`

For TADIS05c: `writeOrigin` refuses what does not fit its column, it cuts nothing (`clickIds`, `utm` and `externalIds` are flat
objects of texts, 64 KiB each, without NUL or half characters), and refuses a time zone it cannot read. What comes from an address
is cut and cleaned above, and an unreadable zone given as null. After `moveCount` to another day the caller sets `counted_day`.

Deviations:
- Added by the track session: `packages/server/src/advertising/leads/binding.ts` and `packages/server/test/advertising/leads/support.ts`
  belong to TADIS07a and stand here byte for byte as its builder wrote them and its review approved them. The tests of this step use
  the helper, because the steps were built side by side; the plan has TADIS07a after this step, so its commit no longer adds them.
- No changed file outside "Owns". No list of event types exists in the repository, so `origin.consent.changed` was added to none.
- `originOf` also turns the store's own `NotFoundError` ("unknown record type") into the one without a text of its own; the pattern
  of `comments/store.ts` lets that text through.
- `packages/i18n/src/init.ts` lists the namespaces the browser loads. `origins` is not in it, like `knowledge`, because no screen
  shows it yet; the step that builds the screen adds it.

A command of extra tests (the attack-case files and the contract tests of `packages/db`) was killed with the shell, and the database
server was down afterwards. I started it again (`pg_ctlcluster 16 main start`; it is shared with the other builder, whose tests may
have failed at about 01:06) and ran the attack-case files, the origins and i18n tests again: 6 files, 80 tests passed. The contract
tests of `packages/db` were not run again; this step changes nothing there.

The repository's typecheck does not read `packages/server/test`; the test files of this step were checked once with a temporary
configuration (since removed): no error in them.

Skipped: none.
