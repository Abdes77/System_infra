# Review: preview repair for main (22 December 2026)

**Approved for main.** The repair closes the escalation for `x-config-preview` `1` and `live` and for previews as roles, and the revision on top (a new field is drawn empty) does not open it again. The record store still sees nothing of the draft. I made one small change to what is drawn.

This is the one review of the whole repair. The repair was reviewed first without the revision; what comes from that review is marked "first review" and was not all run again. The second review is of the revision, with a new look at the whole.

Changed frozen files, both reviewed and approved:

- `docs/contracts/configuration.md` (§5.8, §8.3 and the §5, §8.3 entry of Deviations)
- `packages/server/test/contract/preview-rights.test.ts` (new)

## What the revision changed

- `config.resolved` of a preview also gives the fields only the draft has, on published types the previewer sees, read-only and marked `unpublished`. The server keeps them in `drawn`, beside `config`; `config.resolved` is its only reader.
- The browser's runtime leaves these fields out of `records.list`, `totals`, `exportCsv`, `create` and `update`, and asks as if they were empty.

## Found and changed (second review)

1. **Low: a hidden published field made again.** A tenant's own field hidden from the previewer, removed in the draft and added again under another id with the same key, was drawn as a new field. It gave no value, and its name was already readable with `builder.draftGet`. Such a field is now left out (`withDraftFields`, `packages/config/src/resolve.ts`). A case was added to `packages/config/test/resolve-preview.test.ts`; §8.3, the DECISIONS line, the CONTRACT hash and the manifest are corrected. The check goes by key within one type: a new field with another key, or on another type, is still drawn as new.

## Found and changed (first review)

1. Low, missing test: added `packages/server/test/permissions/preview-draft-schema.test.ts` (a draft change of a published field or type has no effect on reads or writes).
2. Low, lost control: case 6 of `packages/server/test/workflows/permissions.test.ts` shows again that the preview is in effect.
3. Trivial: untrue comments corrected, `docs/THREAT_MODEL.md` names the new test.

## Checked

**1. The store sees nothing of the draft.** Schema, policy, attributes and version come from the published version (read in the code). The frozen test covers list, get, totals, history, CSV export and `live` saves, also for a field added again under the id of a removed field that held a value. The first review compared about 120 kinds of read, and writes with `live`, with the answers without the header, for drafts that change defaults, number patterns, formulas, types, options and rules; it did not try a changed table column. I did not run a CSV import of a new field to its end: my call was malformed.

**2. What `config.resolved` tells.**
- Only a holder of `config.publish` gets marked fields. A `pages` preview gets none.
- A field the draft's rules hide from the drawn roles is not given, nor is any id that is live in the published version (hidden, or moved to another type), nor a field of a type the previewer may not see.
- Names, options and target types of new fields can already be read through `builder.draftGet` with any builder grant.

**3. The browser.** A temporary test (removed) ran the real client wrapper against the real store for text, date, choice, money, number and reference fields: filters, sort, totals, grouping, export and an update all answered 200 with the right result. Forms show a new field as empty text without an input; boards and calendars do not let a card be moved by it. The preview has its own query client and no device copy or offline queue, so the marker reaches neither.

**4. Without the header.** `drawn` is absent, no field is marked, and the runtime uses the very API client it is given.

**5. The frozen test is honest.** With the three source files of 691aa9ae, 20 of 20 cases fail; restored, 20 pass. Giving the store the draft's schema fails 10. Drawing published ids as new fails the new "draws the fields" case on both storages. The changed assertion compares `recordTypes` without the marked fields; with that next case it is as strong as before. If the marked fields are put in the server's own `config`, the frozen test stays green, but `resolve-preview.test.ts` and `loader.test.ts` fail. The contract, DECISIONS, HUMAN_TODO, THREAT_MODEL and ARCHITECTURE sentences match the code, apart from the first point below.

## Left as it was, all low

- A chart or total grouped by a new field: on a type without records it shows one empty group instead of none, and above 10,000 records its count stops at 10,000. §8.3 says "as if empty on every record", which is not exact here.
- In `live`, a button that sets only a new field reports success, stores no value and raises the record's version. Nobody can type into such a field.
- Print pages, e-mails and reports the server makes leave a new field out.
- First review, older than this change: `comments.create` works in a read-only preview, on records the person may read.

## Commands of the second review (`PGPORT=5433`), after my last code change

| Command | Result |
|---|---|
| vitest: config, runtime, blocks, builder and api-contract tests; server contract, permissions, config, builder, records, two workflow files and `cross-cutting` | 203 files, 3,395 tests passed |
| vitest: `packages/server/test/isolation/print.test.ts` alone | 17 passed |
| `pnpm typecheck`, `pnpm lint`, `pnpm check`, `node tools/checks/frozen.mjs --reviewed` | exit 0 |
| `pnpm test:e2e`: all `builder-*`, `a11y/role-apps`, all `blocks-*`, crm, navigation, skeleton, modal, live-data, home, rtl | 61 passed |

`pnpm verify` was not run, as told. The first review reported that it ran `pnpm check` twice without the port prefix, which created and dropped an empty scratch database on port 5432.
