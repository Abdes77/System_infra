# Review of TUI06S01b

One small problem found and fixed. No code change was needed.

## Found and changed

1. **Low, documentation.** The tenant table in `e2e/README.md` still said that `gallery` only has `calendar.view`. The step gives it eight more features, and later steps write their browser tests from that table. The row now names `GALLERY_FEATURES` in `tools/seed/gallery.mjs` and what it holds. No test: text only.

## Read and found right

- **Silent paths.** The installed `@orpc/client` 1.17.3 hands `path` to the link's `interceptors` as an array of names, so the comparison works outside the fake of the test too. The two paths are the only procedures with the quota `datasources.calls_month` (`packages/api-contract/src/quota.ts`). The error is thrown on in every case, other codes stay as they were, and `api` and the preview clients share the interceptor. The tests assert the same error object and the events.
- **Hook types.** `CsvImportJob` and `CsvImportJobs` match the brief. `notices` and `asOf` match the contract of `records.importCsv` and `records.exportCsv`, and the provider hands both answers on whole. All new members are optional.
- **`hasMoneyRates`.** It follows the feature, calls nothing, and is false without the member. `features` is among the dependencies of the runtime's memo, so a changed feature is seen.
- **Rate day.** It comes from the rate itself; the test uses a day that differs from the table's.
- **Text.** Present in both catalogs, under the key that `limitsTextKey` builds.
- **Seed.** One JSON value, bound once and used in both places; the merge keeps other overrides. The list is exactly the nine keys. The report's table of what each feature needs was compared with the import schedule, connector and money code for the main claims.
- **Dependency.** `package.json` and the lockfile agree.
- **Scope.** No frozen contract file, contract, migration, feature key or protected path changed. No file was copied, so no `THIRD_PARTY.md` row is due.

## Run in this review

- The plan's unit check: 23 files, 174 tests passed.
- `pnpm test:e2e` with `blocks-form`, `blocks-list`, `rtl`, `skeleton`: 13 passed.
- `node tools/verify.mjs --only typecheck`, `lint` and `check`: exit 0 each, after the README change.
- The plan's text, name, dependency, decision and `Verify:` line checks: passed.
- `pnpm seed` twice on `erp_dev`: one override row with the same nine keys both times.

Not run: a full `pnpm verify`, as the brief says for the reviewer. The builder's extra browser runs (calendar, board, actions, modal, sign-in, support, accessibility, device wipe) were not repeated.
