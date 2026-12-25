No changes needed.

## What was checked

- **The clean-up** (e2e/a11y/client.spec.ts:123-133). It removes the company by its id and `expectedVersion`, on the page of the test and so as the same signed-in person, and checks the answer (200). The company is noted directly after `records.create` is checked, before anything else can fail. The variable is emptied before the call, so a failed clean-up is not tried again after a later test, and the other tests of the file ask nothing more of acme.
- **Failures.** The three logs of the builder's forced failures (`.tmp/tip14s05a-forced*.log`) were read, the tries were not repeated. They show what the report says: after a failed assertion and after a time-out the two tests that count ten companies pass; when the clean-up fails too, Playwright prints the failure of the test first and the 409 after it.
- **Honest tests.** The diff only adds lines: no assertion, scan or time limit changed, nothing is skipped or retried, and the temporary lines of the tries are gone.
- **What else stays behind.** `git diff 0f415bde3 HEAD -- e2e` touches client.spec.ts only. By reading: the other tests on acme save no records, `scanBoth` changes the language only in the page and sets it back, and `device.copy` is still switched off in `afterAll`.
- **Scope.** No frozen path and no frozen contract file changed; no file was copied, so `THIRD_PARTY.md` needs no row. The line in docs/DECISIONS.md is under the TIP14S04 section and is right.

## Commands run by the reviewer

- `pnpm test:e2e e2e/a11y/client.spec.ts e2e/skeleton.spec.ts e2e/smoke.spec.ts`: exit 0 in 135 s, 18 passed, with skeleton.spec.ts:81 and smoke.spec.ts:68 green after the panel test (`.tmp/tip14s05a-review-e2e.log`).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- No process of the stack, Vite, Playwright or Chromium was left.
- Not run: the full `pnpm verify` and the full browser suites. The brief leaves them to TIP14S05b.
