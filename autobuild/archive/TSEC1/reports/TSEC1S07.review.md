# TSEC1S07 review

No changes needed.

Checked:
- Every added sentence against the code it names: rules 1 and 2a to 2j match the header and the
  checks of `packages/db/test/security/definer-rules.ts`; 23 platform and 2 tenant functions and
  their paths (`pg_catalog, platform, pg_temp` / `pg_catalog, pg_temp`) match
  `autobuild/reports/TSEC1S04.md` and the tenant `0090` file (policy text casts to
  `pg_catalog.uuid`); the `withTempObjects` lock, 30 s and `55P03` match `packages/db/src/testing.ts`;
  `0095_revoke_temp_from_public.sql` exists in both databases; F-18 exists in
  `docs/security/findings.json`; `docs/HUMAN_TODO.md` item 3.1 holds the TSEC1 `REVOKE` line;
  the runbook section "Come back at another host from the nightly copy" exists;
  `platform.usage_daily` has columns `tenant_id`, `day`, `value`.
- Reviewer's recipe: the HOWTO example, with `tsec1_doc` for `platform_api`, created in `erp_test`
  as superuser; `pnpm test packages/db/test/security/definer-functions.test.ts` passed (3 tests).
  Sanity check: the same example without `pg_temp` made the test fail with a rule 1 finding for
  `tsec1_doc.example_usage_total`. Schema dropped (confirmed absent).
- THREAT_MODEL row: boundary text, no `|` inside cells, proof paths in the order of the brief.
- `git diff --numstat HEAD -- docs`: no removed line (step lines are additions only; the sentence
  under "Narrow functions" was added as new lines, noted as a deviation). Only owned docs changed;
  no frozen contract file changed. No copied code (text only), so `THIRD_PARTY.md` is not affected.
- `node tools/checks/findings.mjs --schema`: ok; `node tools/checks/runbook.mjs`: ok;
  `pnpm verify`: exit 0, `verify: ok`.
