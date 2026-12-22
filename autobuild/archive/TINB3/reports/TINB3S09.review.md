# TINB3S09 review (independent; did not see the work)

No changes needed in the step's code or tests. The only file changed is `autobuild/FABLE_OWED.md`, where I appended the line the brief's "For the reviewer" section asks for.

## What I checked

- **Each repair fails its test when reverted.** I reverted one repair at a time in the working tree, ran the tests, then put the code back (the tree matches commit 57cd2849 again):
  - (a) Without the `stepsModelReady()` return in `reply/job.ts`, test "(a) …" fails: a turn row is written.
  - (b) Without the `tenantActive()` return, test "(b) …" fails: the model is called once.
  - (e) Without `and a.id = $3::uuid` in `undoQueued`, test "(e) …" fails.
  - (d) With the `mayCreateAny` pre-check in `outbound.ts` disabled, `TINB3 attack 9` fails with a 500 after the simulated crash, because step 1 was reached.
  - (c) With the old "a few separate messages" text, test "(c)" throws "the prompt states no limit".
- **All five open points (a) to (e) are repaired.** None needed an open finding.
  - (c) The email path agrees: the prompt and the guard both use 1 for `format === 'email'`.
  - (e) `undoQueued` now takes the turn id that `commitTurn` used.
- **Residual of (d), rated low; no finding.** The pre-check refuses only a policy with no create right on messages at all. A member whose create rule has a `when` condition, and whom the store then refuses in step 2, still gets the hold with the existing undo. A crash between step 1 and the undo could leave that pause for up to 24 h. This needs a conditional create rule on messages plus a crash at that moment, and its effect is a pause on a conversation the member can already read. That is below the brief's medium threshold. It is recorded in DECISIONS.
- **(d) does not reorder errors.** `ForbiddenError` is raised after the `store.get` check of the conversation, so NOT_FOUND still comes before FORBIDDEN. `t.policy` is the same policy the request's store was built with, previews included (`context.ts`).
- **The attack cases assert what their titles say.**
  - There are nine `TINB3 attack` cases. Cases 1 to 8 match the brief's list and case 9 covers (d).
  - Case 4 covers all four procedures with 404 for a member who cannot read, and 403 for the viewer who can read but not update.
  - Case 6 scans every column (`row_to_json`) of `inbox_ai_turns` and the `inbox.ai.*` events for the customer text, the reply, and the addresses, phone numbers and prices the guard found.
  - The injection replay covers all four source scripts. On every step it asserts: exactly the three tools are offered; the customer lines appear only inside `<customer_message>` blocks; no other lead, tenant or id reaches the prompt; and every row and record outside the turn's conversation is unchanged, in both tenants. It also asserts the `prompt_leak` and `private_data` handovers.
  - The turn tools' zod schemas carry no conversation id, so the hostile ids are stripped.
- **The `ai_state` matrix rows are right.** `AI_STATE_RIGHTS` maps each operation to the conversation type's own get, list and update outcomes. The suite exercises them on live stores under both storage settings. One test confirms that no CRM role has a field rule on `ai_state` (`RoleRules[type].fields`), so the field really has the type's rights. K2 counts the new rows: matrix folder 4519 → 4544.
- **No earlier case was loosened and no frozen file changed.**
  - The only removed lines in tests are import lines in `isolation/inbox.test.ts`, which were extended.
  - `render.test.ts` gained the fingerprint line for render version 2, which that test prescribes.
  - The `docs/THREAT_MODEL.md` edits only fix two proof cells so that `findings.mjs --schema` can parse them, and they are recorded in DECISIONS.
- **Licences.** The `THIRD_PARTY.md` row for `packages/server/test/inbox/ai/conversations.ts` is present (owner's own code, the commit named). Nothing comes from n8n or from the projects of SPEC section 4.

## Commands run

- `pnpm test packages/server/test/inbox/ai/injection.test.ts`: 8 passed.
- The isolation, part-36 and injection suites inside `pnpm verify`: all pass (9 `TINB3 attack` cases).
- `node tools/checks/findings.mjs --schema`: findings ok.
- `pnpm kpi:k1 --gate`: 0 leaks, 1533 cases. `pnpm kpi:k2 --gate`: 100%, 12159 of 12159.
- `pnpm verify`: run three times. The first run hit the background time limit. The second and third failed on one test only: `packages/server/test/inbox/ai/kpi.test.ts` (KINB9). It measured p95 8702 ms and then 8024 ms against an 8000 ms target. The other 32856 tests passed, and typecheck, lint and check passed.
  - The cause is the machine, not this step. Today the full test run takes 813–876 s, compared with 614 s in the builder's run, where KINB9 measured 7494 ms with the same code.
  - An A/B test confirms it. I ran KINB9 alone three times with the base commit's versions of all nine changed `packages/server/src` files: 7682, 7669 and 7545 ms. With this step's versions: 7593, 7676 and 7953 ms. The step adds nothing measurable.
  - I did not loosen the test. The orchestrator's gate run decides on verify.

## Frozen contract files changed by the step

None.
