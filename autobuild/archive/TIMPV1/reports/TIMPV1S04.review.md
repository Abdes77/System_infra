# TIMPV1S04: review

Two problems found and repaired, both in `packages/server/src/intake/sources/run.ts`. No case or test was loosened. No frozen contract file changed in the step or here.

No new full `pnpm verify`: by the gate note, a change only under `intake/sources` needs the step's tests and the three `--only` phases. The copy in `.tmp/timpv1-verify-TIMPV1S04.json` is the builder's fourth run, from before these two repairs.

## Found and changed

| # | How serious | Problem | Change | Test (fails on the old code) |
| --- | --- | --- | --- | --- |
| 1 | Medium | A short fault of our own database could end a customer's read. `isOurFault` took every `ERR_` code for a fault of the answer. A TLS alert while the driver connects is thrown as a plain `Error` with `ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR` (tried with `postgres` 4.2.0 against a local server that sends the alert). The runner made that `bad_answer`, which stops the read; the brief asks for `unavailable`, which waits | Codes that start with `ERR_SSL_`, `ERR_TLS_`, `ERR_SOCKET_` or `ERR_STREAM_` are ours; every other `ERR_` code stays `bad_answer`. A decision line | "V2: a fault of our own database inside callConnector is unavailable" has this error too; a new row "an error with a code of Node" holds the other side |
| 2 | Low | Two timeouts in a row halved the size saved in the state, not the size asked for. With 500 saved and a source that now allows 8, the next page was asked for with 8 again | The size asked for is halved | "two timeouts halve the size that was asked for, not a larger saved one" |

## Seen and not changed

- `openSource` does not check that the source's operations are named `import_*`. `defineIntakeSource` does, so a registered source is safe, but an unregistered source object could name another operation. Only the kit passes such objects today. For TIMPV1S08, which hunts for ways out of the read operations.
- An operation that throws an error with a `code` of its own while reading an answer (zlib's `Z_DATA_ERROR`, for example) counts as our fault: the read waits, for a day at most, and then stops. The builder's report says so too. `readAnswer` catches such errors, so this needs an operation that does not use it.
- A `too_large` between two timeouts does not end their count, so the size may be halved once too early. Harmless.

## Checked without a finding

- **Which connection is reached:** the connection is read through the tenant's `db`; status, connector and all features are checked at the opening, and again by `callConnector` at every call. The result shows no `ctx`, and a forged or copied one is refused. `ctx` takes only listed operations, at most `maxCalls`, and nothing after the question. The source's input cannot replace the connection id or the call source.
- **The table of codes, V1 and V5**, against `call.ts` and `oauth/refresh.ts`. The check constraint in migration 3723 already allows `import`.
- **`readPage` and `askSource`:** each limit, cleaning before measuring, the cursor compared after cleaning.
- **`readSlice`:** the time rule, one refresh before the first page, waits, refusals, limits, the state moving only after `onPage`, and reads that never end.
- **Logs:** only the source's key, the place and the class of the error.
- **Kit changes:** only a comment in `kit.test.ts`. `kit.ts`, `breakers.ts`, `fakes/sample.ts` and `cases.ts` are as the review of S03 left them.
- **`call.ts`** differs from `main` by the one word; `registry.ts` and the check are unchanged.

## What was run, after the last change to code and decisions

- All eleven commands of the step's plan entry, the three `--only` phases among them: exit 0 each. `kit.test.ts` and `run.test.ts`: 250 tests pass, 0 fail, 0 skipped (`run.test.ts` now has 131, not 129).
- `packages/server/test/intake/sources`: 6 files, 398 tests pass.
- Figures of the sample: 18 rows, 8 pages, 16 stops, 627 requests, 3 planted; `missing`, `repeated`, `badRequests`, `badBuilds`, `found` 0.
- Both repairs: with the old `run.ts` in place, exactly the two tests named in the table failed. The row "an error with a code of Node" passes on the old code as well; it guards the limit of repair 1.
