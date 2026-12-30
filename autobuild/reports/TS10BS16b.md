STATUS: DONE

# TS10BS16b: an import and an AI reply that meet a moving type repeat nothing and cost nothing

`autobuild/archive/TS10A` and `autobuild/archive/TS10S` exist. Migrations 3300, 3301 and 3310 are unchanged.

## Built

- `records.importCsv`: when the type starts to move after a row of the call was written, at the row's
  first write or when it is written again after a publish, the answer is 200. Every row from the
  refused one on (blank rows not counted) is in `failed` and named `record_type_moving`, also when
  the list of 100 errors was already full. Before the first write it stays 503.
- `inbox.reply`: before the claim it asks `isMoving` of the message and conversation types; if one is
  moving it answers `again` after 60 s, with no lease, presence, model call or write. It uses the one
  `inboxRecords` load, moved up.
- `isMoving` exported from `@erp/records`; the sentence `records.list.csv.issue.record_type_moving`
  (en, ar-XB); the two contract comments, the sentence in `docs/API.md`, two lines in `docs/DECISIONS.md`.

The handoff patch supplied the docs, contract comments, reply job, test support and `callers.test.ts`.
`csv.ts` was written on the merged loop, and two test cases were added (a move met while a row is
written again after a publish; a full error list before the stop).

## Done when

- `pnpm test packages/server/test/records-moving packages/server/test/csv packages/server/test/inbox`:
  `Test Files 81 passed (81)`, `Tests 1079 passed (1079)`. The four required titles are in
  `records-moving/callers.test.ts`; the existing cases are unchanged.
- `node tools/verify.mjs --only typecheck`: exit 0 (`57 successful, 57 total`).
- `node tools/verify.mjs --only lint`: exit 0.
- `node tools/verify.mjs --only check`: exit 0 (`check ok: ... selftest`).
- `node autobuild/steps/ts10b-suites.mjs TS10BS16b`: exit 0, `green in 3103 s`, folders api-contract,
  i18n, records, server: `Test Files 1283 passed | 33 skipped`, `Tests 35216 passed | 71 skipped`
  (this step added no skip). Proof in `.tmp/ts10b-suites/TS10BS16b.json`. No code changed after it.

Package search: none, platform-specific.

Deviations: none. A handover without a model call (the reply limit) also waits for the move, since it
writes to the same conversation (in `docs/DECISIONS.md`).

Skipped: none.
