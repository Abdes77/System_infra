# TIMPVJS05 · review

No changes needed.

No code file, test or document was changed by this review. No frozen contract file was changed by the step (`packages/api-contract/test/contract.test.ts` is a shared list, not under `test/contract/**`), and the step changed no path of the "not allowed" list.

## One finding outside the step (low, not changed)

**Cleaning a large answer holds the one thread.** `callConnector` cleans the refresh token of an OAuth connector out of the output text by text (`cleanJson` in `packages/server/src/connectors/call.ts`), and builds its search anew for every text and key. Its own comment on `cleanData` names this cost; the output of `read` does not go that faster way. Jobber is the first connector with a sign-in that gives thousands of texts in one answer, up to 4 MiB. Measured through `callConnector` on this machine, whole call, with made-up rows and the kit's tokens of 35 characters:

| Answer | Time |
| --- | --- |
| 20 quotes with 20 lines, 93 kB (the source's page size) | 82 to 93 ms |
| 50 clients, 20 custom values each, 95 kB (the source's page size) | 107 to 125 ms |
| 100 quotes with 20 lines, 465 kB | 472 to 535 ms |
| one row with 100,000 empty texts, 300 kB | 1.6 s |
| one row with 1,000,000 empty texts, 3 MB | 16.5 s |

The last two are not an answer Jobber gives by our documents; they need a faulty or hostile answer. The connector's own `read` took 1 to 3 ms in the first three, so nothing in the connector helps, and `call.ts` is frozen here. For TIMPVJS08, "Shared code", and for TIMPVG, which owns the cleaning: clean the output with `cleanData`, which joins the texts first.

## Checked without a finding

- **Brief against code:** the entry, the five operations, their inputs and outputs, the policy, the version, the body of exactly `query` and `variables`, the order of the error codes, `too_large`, `waitMs` by the requested cost, `old`, `gone`, `empty`, the sums, the nested lists of `quote_lines` and `client_notes`, the test of a connection.
- **The aliases (`quote_lines: quotes(...)`), a deviation:** kept. `read` is not told what was asked, and the brief wants missing lines to be `bad_answer`. They are in the report and in DECISIONS. TIMPVJS09 has to see that Jobber takes them.
- **Sign-in against `connectors/oauth`:** no dialect entry, so PKCE S256 is sent; no `scope` is sent; client in the form body; no redirect at the token address; the refresh goes under the lease; a removed connection makes no revoke call.
- **Who can call:** data sources and scheduled imports are refused (no `rows`); the calendar, Calendly and inbox callers are bound to their own connectors; the source runner is the wanted caller. A workflow step can call it: the known gap until TIMPVH, named in the report and in DECISIONS.
- **Throwaway tests, deleted:** 200,000 random inputs of `import_page` (29,567 taken: each gave a text of the fixed set, with `updated_since`, `newest_first`, `ids_only` and `cursor` never dropped; every other one gave `ConnectorInputError`); 100,000 answers of the made-up Jobber with one member removed or replaced (never a throw, never something beside an error, never a page without a safe sum).
- **Do the tests notice a fault:** 16 single faults put into the connector one at a time (among them limits, rounding, order of codes, the nested check, a wrong state of users, a wrong object of definitions, the version, the test of the connection). The connector's tests failed for all 16. The first run of this was killed from outside and left one fault, another version, in `packages/server/src/connectors/types/jobber.ts`; it was put back, and `git diff HEAD -- packages` was empty before the commands below.
- **The repair of the fake,** the added lines of the shared lists, and `ar-XB.json`, which is what `pnpm i18n:test-language` writes.

## Commands, on the unchanged code

- `node tools/db/ensure.mjs`: `db ok`
- `node autobuild/steps/timpvj-checks.mjs` with `tests TIMPVJS05`, `types TIMPVJS05`, `lists`: `ok` each
- `pnpm test packages/server/test/connectors packages/server/test/intake/sources packages/api-contract packages/config packages/i18n`: 107 files, 3,530 tests passed
- `node tools/verify.mjs` with `--only typecheck` (all from the cache), `--only lint`, `--only check`: exit 0 each

Not run: the full `pnpm verify` (the run of TIMPVJS07b covers this step, as the brief says) and the builder's package run, whose figures I did not check again. Nothing was checked against Jobber.
