# Review of TUI02S07b: Role editor: which records a role reaches, in words

Verify: GitHub

Reviewed: `git diff 8956eb8ce2 5c56ba661c`.

## The question of the links (three changed tests in `roles-editor.test.tsx`)

The brief asks for it; no protection was lost.

- "Records linked through a field" is now a choice of its own in one list, so another choice replaces it, as it replaces every other. The old behaviour (a condition or "own records" kept the links) belonged to a list that could not show links.
- A rule that holds a condition and links together, or a link with an `action`, is `kept` by the unchanged `reach.ts`: shown in words, and written again only after "Replace this rule". Editing the name, a grant, a field or another action leaves it deep equal (`kept-rules.test.tsx`, unchanged and protected, passes).
- Links alone go only when the admin picks another choice, and for a condition only once it is finished; until then the stored rule stays and publishing waits. The changed first test asserts this.
- The two other changed tests keep their point (own records stay on screen as a condition; no lines without their hold).

## Found and repaired

1. **Medium: the way back to a stored condition was lost.** With a stored condition, choosing "Records linked through a field" (or units with several unit fields) stores nothing yet. Choosing "Records that match a condition" again then opened an empty editor and held publishing, with the stored condition out of sight. It now shows the stored lines and holds nothing. `ReachPicker.tsx`, `choose`; test added.
2. **Medium: several links in a kept rule read as if all were needed.** One link is enough (permissions.md 3.2), so the rule reaches more than "And:" with a bare list said. Two or more links now stand under "Any of these:" (an existing text). Test added.
3. **Low: `allow: false` with links, without `access.rules`,** read "linked through Company" and "holds more than this page can show", although it allows nothing (permissions.md 1.3). It now reads "Not allowed". Test added.
4. **Low: "Keep the rule" lost the keyboard focus** when its button went. The focus now goes to "Replace this rule". Assertion added.
5. **Low, speed:** each changed rule gave every open condition editor of the role new name objects, which undid their `memo`. The wanted ids are now kept while they are equal (`RolesEditor.tsx`). No test: behaviour is the same.

## Looked at, left as it is

- The portal cases, the hold on publishing, a refused rule, and the choices without the key agree with the brief and with `config-edit-rules.ts`. Offering links and the portal record to a portal role with `portal` on and `access.rules` off is right: the server takes them there.
- "Has no unit field" stands once per record type instead of under each action: acceptable, and in `docs/DECISIONS.md`.
- The names of people are asked for once per opened role, not once per open builder as the brief says; units are asked for once. No wrong result.
- The extra note about a negated portal record (`roles.reach.portalNot`) goes by the stored rule, so it appears once the condition is finished; the condition editor's own note shows while typing.

No protected path and no frozen contract file was changed, by the build or by this review. No file was copied from elsewhere.

## Run after the repairs

- `pnpm test packages/builder`: 66 files, 2526 tests passed. `pnpm test packages/builder/test/roles-editor packages/i18n`: 341 passed.
- `pnpm test:e2e e2e/access-rules.spec.ts e2e/a11y/access.spec.ts e2e/builder-roles.spec.ts`: 7 passed.
- `node tools/verify.mjs --only typecheck`, `pnpm lint`, `pnpm check`: exit 0.
- Not run: `pnpm bundle:report` (the repairs are in the builder's own chunk and add no class); the full verify (GitHub).

## Full runs (written by the session)

Red before green: local 1: two tests of main's own files, which this track never changed. (a) `packages/ads-wire-google/test/media.test.ts`, "builds the largest image in under a second": stack overflow in the regular expression of the test helper `jsonBody`; the product code is not in the trace; repaired by cause in chain A's pull request 302. (b) `packages/server/test/intake/sources/monday-connector.test.ts`, "a hostile answer does not hold the thread": 5,250 ms against the limit of 5 s; 2,885 and 3,128 ms in the two whole runs before, 1.9 s alone. Both files passed alone three times of three. The other 147,432 tests passed.

The second local run of the same code (351a4a24c5) was stopped after 5,596 s because it was red as well: the images test (a) again, `tools/test/verify-no-browser.test.ts` over its 5 s limit, and four cases of `packages/server-admin/test/revenue/deletion.test.ts`. All of main's own files, unchanged here, and all green when run alone right after. Main's bundle 12 (pull request 304) repairs these three by cause. So this step is proven together with the merge of main that follows, on code that holds those repairs.
