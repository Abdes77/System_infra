# TWS5S11: review

Two gaps in the measurements, both fixed in the test files. No leak found, no product code changed.

## Found and changed

1. **Medium, `packages/server/test/knowledge/kws14.test.ts`: a hidden picture named by the profile as the logo was not measured.** The profile of the test held no `logoId`, and the hidden picture's id was in no list of forbidden texts, so an answer giving a hidden logo passed. Now both tenants' profiles name their hidden picture as logo, and its id may be in no answer. Proof: without the `logo_there` condition of `read.ts`, 15 of 51 cases fail.
2. **Low, `packages/server/test/knowledge/kws15.test.ts`: website, page and picture were asked for, but the tenant had none**, so "0 characters at `off`" said nothing about them. Now the tenant has a website, a read page and a picture with a text; they count at `off`. Where facts may leave, every public text, profile value and website text must be in the request (before: only the titles of the public facts).

## Checked

- The measurements measure. Each condition below was taken out of the product code for one run and put back (compared byte for byte with a copy; `git status` shows no product file). Failed cases, KWS14 of 51 and KWS15 of 24:

  | Taken out | KWS14 | KWS15 |
  | --- | --- | --- |
  | audience in `FACTS_SQL` (`read.ts`) | 26 | 11 |
  | archived facts (`read.ts`) | 37 | 12 |
  | hidden pictures (`read.ts`) | 15 | 0 |
  | hidden logo (`read.ts`) | 15 | 0 |
  | pages not read (`read.ts`) | 15 | 0 |
  | `off` treated as `public` (`may-leave.ts`) | 8 | 7 |
  | gate of the extraction always passes (`extract-gate.ts`) | 0 | 1 |
  | audience of the known facts (`extract.ts`) | 0 | 2 |

- The readers come from `KNOWLEDGE_READERS`; the table of what is allowed is the test's own and does not use `mayLeaveAt`.
- The runner: unknown id 2, broken measurement `null` and 1, missed target 1 only with `--gate`; a failed `beforeAll` is no reading.
- The builder's deviation is right: `askModel` does not read `modelHooks.languageModel`; its turn listener gets the whole input. Limit: a later call through `askText` would be seen by neither; the measured paths use none.
- No frozen contract file changed, nothing copied from elsewhere, no secret in the diff.

## Run after the changes

- `node tools/kpi/knowledge.mjs --only KWS14 --gate`: exit 0, value 0, 51 cases.
- `node tools/kpi/knowledge.mjs --only KWS15 --gate`: exit 0, value 0, 24 cases. (These two runs added two rows to `docs/KPI_LOG.md`.)
- `pnpm test tools/kpi/test/knowledge.test.ts`: 10 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The full `pnpm verify` was not run again, as `TWS5-common.md` says for a reviewer.
