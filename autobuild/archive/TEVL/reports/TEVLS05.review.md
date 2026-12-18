# TEVLS05 review

No changes needed.

What I checked (diff 267e26d..2bc4427, plus the whole track against `git merge-base origin/main HEAD` = 3f8d8be):

- **The step's repair (F-29).** `packages/ai-evals/src/redact.ts` (`hideSecrets`) and how `run/files.ts` and `report/write.ts` use it. The package no longer reads `process.env`. The caller names its secrets in `redact`, and values shaped like a key or token (`sk-`, `sk_/rk_ live/test`, `gh?_`, `Bearer`) are always hidden. Redaction now runs on raw strings before `JSON.stringify` (the old code matched JSON-escaped values afterwards), and it also covers the Markdown and HTML reports. The regexes cannot match inside words like `task-`, `risk-` or `desk-` because of the leading `\b`. Plain objects and arrays are copied, and the run in memory is not changed (a test asserts this). `checkTask` and `runDay` are shared by `writeRunFiles` and `writeReports` with the same messages, and `writeRunFiles` now refuses a date that does not exist (tested). Tests are honest: `files.test.ts` covers a named secret and a key-shaped one with nothing named. `report.test.ts` shows the leak is present in `renderReport` but missing from both written files. `imports.test.ts` `globalViolations` has a test that each forbidden pattern triggers it.
- **Model calls.** No own adapter. `ai` is imported for error classes only (`errors.ts:5`). The judge (`grade/judge.ts:432`) and the customer (`simulate/customer.ts:261`) use `output`. The only `JSON.parse` calls read files (`baseline.ts:161`, `files.ts`). The only loop in the runner is conversation replay (`runner.ts:305`) with no backoff. The TEVLS01b change to `packages/server/src/adapters/model.ts` only adds things: the mock's `tokens` is the same sum as before, and live `output`, `maxOutputTokens` and `signal` are passed only when given. Tests stub `fetch` and `ANTHROPIC_API_KEY` (`model.test.ts`, `judge.test.ts:410`).
- **Boundary.** Against the merge base the diff names only `packages/server/src/adapters/model.ts` and `test/ai/model.test.ts`, and nothing under db, permissions, records or apps. No `contact`, `company` or `deal`, no `child_process`, `http`, `net` or `fetch`, and no URL or `<script>` in `src`. `.dependency-cruiser.cjs:53,155` holds.
- **Licences.** All 36 files with a "Ported from" header have rows in `THIRD_PARTY.md` (lines 89-125) with commit 5e75fe3. The rule-14 decision is at `DECISIONS.md:2649`, and the "reuse existing" lines are there. `redact.ts` is new code and needs no row.
- **Duplicates.** I also compared `hideSecrets` with `scrubSecrets` (`packages/server/src/adapters/scrub.ts`) and `scrubMessage` (`packages/jobs`). They partly overlap, but this package may not import `@erp/server` or `@erp/jobs` (dependency-cruiser allows only `print/html`), so this is not a duplicate it could replace. The step's report already passes the `zonedInstant`/`fromLocal` duplicate to the chain session.
- **Outside the step's Owns.** The step edited `docs/THREAT_MODEL.md` in two proof cells (folder → its three test files; "(cases 1 to 11)" removed). I checked with a word diff that nothing else changed, and the three files exist. It is recorded in DECISIONS and in the report.
- **KE2 spot check, repeated.** I set `baseline.ts:261` to `> maxOverallDrop + 100`: `baseline.test.ts` gave 2 failed (including the CLI exit-1 test). I restored the file and `git diff` was empty. KE1 (`suite.test.ts`) asserts 20 rows, `errors` `[]` and elapsed ≤ limit.
- **Commands.**
  - `npx vitest run packages/ai-evals`: 186 passed.
  - `node tools/checks/findings.mjs --closed TEVLS05` and `--schema`: both exit 0.
  - `pnpm verify`: `verify: ok in 839.8 s`, exit 0.

No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step.
