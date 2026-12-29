STATUS: DONE

Verify: exit 0 in 2033 s

(One full `pnpm verify`, in the background to its end: `Test Files 1794 passed | 27 skipped`, `Tests 72491 passed | 50 skipped`. I added no skip. Before it, `pnpm check` alone failed once at `no-eval`: the formatter had broken the `import()` of `api-limits.test.ts` over two lines. I rewrote that line, not the check.)

## Done when

- **Silent paths.** `pnpm test packages/blocks/test/money packages/runtime/test/money packages/runtime/test/data apps/client/test/api-limits.test.ts tools/seed`: `Test Files 23 passed (23)`, `Tests 174 passed (174)`. In `api-limits.test.ts`, `dataSources.rows` and `importSchedules.preview` with `QUOTA_EXCEEDED` raise no event and reject with the same error, through `api` and through the preview clients. `records.create`, `importSchedules.create`, `dataSources.rows.more`, an unknown path, an empty path and no path at all raise it. The two paths still raise the events of other codes (`UNAUTHENTICATED` and `TENANT_READ_ONLY` tested).
- **`hasMoneyRates`.** `packages/runtime/test/money/queries.test.tsx`: true with `money.currencies`, false without it (also with `money.entities` alone), with no call of `money.context` or `money.rates.table`. `packages/blocks/test/money/hook.test.tsx`: a runtime without the member gives false, and `useMoney` is not called.
- **Mapped rate.** It has its own `day`. The test now uses a rate day that differs from the table's, so a mix-up would show.
- **`notices` and `asOf`** already passed through the provider; no change was needed. The new `packages/runtime/test/data/csv.test.tsx` holds it, and that `jobs` is still absent.
- **Seed.** `pnpm test tools/seed`: `Test Files 7 passed (7)`, `Tests 31 passed (31)`, with the exact list. `pnpm seed` run twice on `erp_dev` (after `pnpm db:migrate`, its tables were missing): one row for `gallery`, the same nine keys both times, each once; second run "0 items made".
- **Standing browser tests.** `pnpm test:e2e` with `blocks-form`, `blocks-list`, `rtl`, `skeleton`, and also the other specs on `gallery` (`blocks-calendar`, `blocks-board`, `blocks-actions`, `modal`, `signin`, `support`): `44 passed (1.9m)`. Also `e2e/a11y/calendar`, `e2e/a11y/role-apps`, `e2e/device/wipe`: `15 passed (4.4m)`. After these runs only a comment in `tools/seed/gallery.mjs` and the import line of `api-limits.test.ts` changed.
- **Plan's checks.** Typecheck, lint and check passed inside the full verify; the text is in `en` and `ar-XB`; the four names are in `hooks.ts`; `@erp/money` is in `apps/client/package.json` and the lockfile; five `- TUI06S01b:` lines are in `docs/DECISIONS.md`.

## The seeded features and what each needs beside it

The registry (`packages/config/src/features.ts`) records no dependency between keys. This was read from the contract and the server code.

| Feature | Needs beside it |
| --- | --- |
| `calendar.view` | nothing |
| `money.entities` | nothing (`money.context` is `core`) |
| `money.currencies` | nothing to run. The base is the default legal entity's currency (`USD` without one), and entities are made with `money.entities` |
| `money.packs` | a legal entity to apply a pack to, so `money.entities` |
| `datasources.core` | the feature of the connection's connector (`connectors.http`), else `connector_off`; `connectors.core` to make and list connections |
| `imports.scheduled` | `records.csv` (a definition and every firing check it, else `feature_off`), the connector's feature, and `connectors.core` to list connections |
| `connectors.core` | a connector's own feature to have something to connect (`connectors.http`) |
| `connectors.http` | `connectors.core` for the connections page |
| `records.csv` | nothing; the plan `standard` already has it, so `gallery` had it before |

All of them are in the list, so no key was added. `connectors.oauth` is left out.

## For later steps

- `hasMoneyRates()` says only that the workspace has the feature. It does not say that a default entity or a rate exists.
- For the two silent paths nobody else shows the refusal: the block and the schedule editor must show `limits:quota.datasources.calls_month` themselves (`limitsTextKey` in `apps/client/src/api.ts` gives the key). No screen calls either path yet.

Deviations:
- `packages/runtime/test/data/csv.test.tsx` is a new file outside "Owns": no runtime test covered CSV.
- The seed passes its one JSON constant as a bound parameter (`$2::text::jsonb`) used twice, not as text inside the statement.

Existing code searched (rule 14): nothing generic was written. `hasMoneyRates` follows `hasPeople`; the key check of the seed test uses `isFeatureKey`; `CURRENCIES_FEATURE` was reused. No package added from outside, no file copied.

Skipped: none.
