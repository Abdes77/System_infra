# TS7DS04 review

Step: Documents of track TS7D (added lines only). Diff 4762de03..c914219c, compared line by line with
packages/regions/src/*.ts, scripts/keygen.ts, test/*.ts, design part 31 (2.21, 2.29, 5.2, section 8
"Signing keys"), autobuild/SPEC.md Q31.20 to Q31.25, docs/acceptance/suites.json, autobuild/kpi.json
and the KRG1 row of docs/KPI_LOG.md.

## Problems found and changed (wording only; every change is still an added line against the plan commit)

1. docs/THREAT_MODEL.md, row "Signature on every message" (minor, wrong statement): it said a missing
   signature gives `unknown_key` or `bad_signature`. In `verifyEnvelope`, a missing or unparsable header
   gives `malformed`, an unknown kid gives `unknown_key`, and a wrong signature (or a kid naming another
   key) gives `bad_signature`. Corrected to match src/sign.ts and test/sign.test.ts.
2. docs/THREAT_MODEL.md, row "Sender" (minor, incomplete): `wrong_sender` is checked only when
   `expectFrom` is passed, because the option is optional in `VerifyOptions`. Added that, with a pointer to
   the receiver duty.
3. docs/THREAT_MODEL.md, row "Size" (minor, imprecise): `sendEnvelope` reads up to 1 MiB plus one byte of
   an answer (`readLimited(…, MAX_ANSWER_BYTES)`), and a larger answer ends as `too_large`. It also throws
   `too_large` for an outgoing body over 1 MiB. Reworded to say so.
4. docs/BUILD_REPORT.md, row Q31.22 (minor, wrong reference): "the codes of design 5.2". The codes are in
   design 2.21, and 5.2 lists the cases. Now reads "the codes of design 2.21 and `wrong_sender`, every
   case of design 5.2 refused".

No behavioural change was made, so no test was added.

## Checked and correct

- ARCHITECTURE: the section 1 row, the section 2 code-block line and the section 2 bullet. The names
  match index.ts. Both server and server-admin may import the package (.dependency-cruiser.cjs lines 127
  and 140), `serverOnly` includes packages/regions, and src/send.ts is in tools/checks/egress-allow.json.
- HOWTO: the keygen output form and the default kid `key-<yyyymmdd>` match scripts/keygen.ts. The KEY_ID
  pattern, the variable names (design 2.29 and section 8), `REGION_PUBLIC_KEYS[from]` with `expectFrom`,
  the required sentence, and the `RegionKeyError` behaviour are all right. The four rotation lines are in
  order, and the 300 s skew is stated.
- THREAT_MODEL: 10 table rows, and every proof path exists. The receiver duties match the header comments
  of src/sign.ts and src/seen.ts. The residual risks are the ones the brief asks for, and the limits
  (300 s, 1 MiB, `maxBytes + 1`, 600 s) match the constants.
- BUILD_REPORT: the readings were copied exactly. KRG1 is 60 of 60 (KPI_LOG line 855). K1 is 0 leaks with
  1497 cases, and K2 is 12134 of 12134, both from kpi.json. test:e2e shows 184 passed, and the
  regions-messages row reads "pass" as in suites.json. The "Not verified" line is present.
- DECISIONS: one line at the end. No line of any document was removed or changed (`git diff --numstat`
  shows 0 removed). No frozen contract file was changed, and nothing was copied from a third party, so no
  THIRD_PARTY.md row is needed.

## Commands run after the fixes

- `node autobuild/steps/ts7d-checks.mjs docs` printed `docs: ok`.
- `node tools/checks/report.mjs` printed `report: ok` and exited 0.
- `node tools/checks/kpi-log.mjs KRG1` printed `kpi-log ok: row for KRG1` and exited 0.
- `pnpm verify` printed `verify: ok in 667.8 s` and exited 0. On the first run, one unrelated test failed
  once under full load: packages/server/test/connectors/call.test.ts, "takes an exclusive lock…", with a
  deadlock 40P01. It passed 3 of 3 times on its own, and the second full verify passed.
