# TEVLS05 · Independent review of the whole track

## Outcome

An agent that saw none of the work reads the whole track's diff against `main` and repairs what
it finds, so `@erp/ai-evals` is checked by fresh eyes before the merge. You are that agent: you
start with this brief only. The owner's rule (15 to 17 December 2026): this review runs on Opus at
high, never on Fable. The track does not touch tenant isolation, sign-in or permissions; confirm that it does not.
Compare against the point the branch left `main` (other tracks merge into `main` meanwhile):
`B=$(git merge-base origin/main HEAD)`; `git diff $B --stat` may name under `packages/server` only
`src/adapters/model.ts` and `test/ai/model.test.ts` (TEVLS01b), and nothing under `packages/db`,
`packages/permissions`, `packages/records` or `apps/`.

Examine, in this order, and write one section per item in your report
`autobuild/reports/TEVLS05.md`, with these exact headings (the gate greps them):

1. `## Model calls`: the package has no model adapter of its own and calls no model except
   through a `ModelPort`; live, that port is the platform adapter `askModel`. Its TEVLS01b change is
   additive (`output` through `Output.object`, `maxOutputTokens`, `signal`, `object`/`usage`/`model`
   on the turn) and the read-only chat (`procedures/ai.ts`) behaves as before. No own retry or
   backoff loop around a model call: conversation replay in the runner is allowed (spec Q37.105;
   `docs/DECISIONS.md` line `TEVLS04: conversation replay …`), retries of single calls come only
   from the AI SDK. No hand-parsed structured answer (judge and customer use `output`), no provider
   package and no key or environment variable read in `packages/ai-evals/src`. No test makes a
   network call or uses a real `ANTHROPIC_API_KEY`.
2. `## Secrets in results`: `writeRunFiles`, the reports and error rows never contain a key, a
   header, a system prompt of the bot or an exception's request content (`failureMessage`); prove
   it with a test if one is missing.
3. `## Package boundary`: `src` imports only relative files, `ai` (error classes only), `zod`,
   `@erp/print/html`, `node:fs/promises`, `node:path` (what `test/imports.test.ts` allows);
   `.dependency-cruiser.cjs` lists the folder with allowed `print` subpath `html` only and in
   `serverOnly`; the two import fixtures fail for the right reason
   (`pnpm check:selftest`); no `child_process`, `http`, `net` or global `fetch` in `src`; the HTML
   report has no script and no external URL; no word `contact`, `company`, `deal` in `src`.
4. `## Licences and copied files`: every file ported from the owner's repository has its
   `THIRD_PARTY.md` row (source, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`, licence
   "owner's own code", changes); no file from a project of `docs/SPEC.md` section 4; the
   dependencies are `ai` and `zod` from the catalog (`pnpm check:licences`); the rule-14 decision
   and the "reuse existing … instead of port" lines are in `docs/DECISIONS.md`.
5. `## Duplicates of main`: first run `git log --oneline origin/main -- packages/server/test/ai-eval`
   to see whether T13C's evaluation runner reached `main` (chain B may have merged it); then check
   that nothing in the package re-implements what `main` has: `escapeHtml` of `@erp/print/html`, the
   AI SDK calls and the tool and message mapping of `packages/server/src/adapters/model.ts`, T13C's
   `packages/server/test/ai-eval/` if present, money, time-zone or id helpers, the job queue,
   observability. A duplicate is a MUST: replace it with the existing code where the package
   boundary allows, or say in the report why it cannot (the boundary forbids `@erp/server`).

Also check honest tests: KE1 (`test/suite.test.ts`: 20 scenarios, duration asserted, no error
row) and KE2 (`test/baseline.test.ts`: exit code 0 for an equal run, 1 beyond tolerance, through
the CLI too) assert what their titles say; spot-check one by breaking the line it guards (for
KE2: the tolerance comparison in `src/run/baseline.ts`), seeing the test fail, and restoring it.

Each defect: repair it with a test that fails without the repair. A defect you rate medium or
higher that you cannot repair here goes to `docs/security/findings.json` with `"step": "open"`, a
reason naming its `docs/HUMAN_TODO.md` item, the item itself, and `node tools/checks/findings.mjs
--report --write` (format: `docs/HOWTO.md` "Close a security finding"); one you repair is
recorded with `"step": "TEVLS05"` and `closedBy` naming the test file that contains its id, with
the same step in `docs/security/findings.lock.json`. Problems outside this track go in the report
under `For the chain session:` (not repaired, `autobuild/CHAIN.md` rule 7).

## Read

- `autobuild/SPEC.md`; `docs/design/part-37.md` M1, M4, M5; `autobuild/RULES.md` rules 14 and 15
- `B=$(git merge-base origin/main HEAD)`; `git diff $B --stat`, then `git diff $B -- packages/ai-evals packages/server/src/adapters/model.ts packages/server/test/ai tools .dependency-cruiser.cjs package.json THIRD_PARTY.md docs/DECISIONS.md`
- `docs/HOWTO.md` "Close a security finding" (only if you record a finding)
- Do not read `autobuild/reports/**` before you have formed your own findings.

## Owns

- Repairs in `packages/ai-evals/**` and in the TEVLS01b additions of `packages/server/src/adapters/model.ts`; `docs/security/findings.json`, `findings.lock.json`,
  `docs/HUMAN_TODO.md` (open findings only), `docs/BUILD_REPORT.md` security line (written by
  `findings.mjs --report --write` only); `THIRD_PARTY.md` and `docs/DECISIONS.md` (missing lines only)

## Do not change

- `tools/checks/**`, `.dependency-cruiser.cjs` (a gap there is a finding for the chain session),
  frozen contract files, `e2e/**`, `vitest.config.ts`, `CLAUDE.md`.

## Done when

Run the narrow tests while repairing; run `pnpm verify` once, last (it runs `pnpm check` and `pnpm test`).

- `pnpm verify` exits 0
- `node tools/checks/findings.mjs --closed TEVLS05` and `node tools/checks/findings.mjs --schema` exit 0
- the report has the five sections above, each with what was examined (file and line) and the verdict

## Out of scope

- New features, refactors for taste, the documents (TEVLS07).
