No changes needed.

Verify: GitHub

Run 52748507493 (`ci`) is green on 81db1c8f51, the same code outside `autobuild/` as here: `node autobuild/steps/tui02-checks.mjs github TUI02S08a` says so (15 jobs) and asks for no "Red before green" line. Run here: `pnpm test packages/builder/test/roles-editor`, 14 files, 480 tests passed. No full verify, no browser run and no bundle build was made here; the browser cases were read, not run.

Checked, by reading the brief, 2b1bdfb15e, the parts of 982a4d0f1d that belong to this step, 52325dd14d and the code as it stands:

- **Widening unseen.** Opening a role sends nothing. A tag rule, a field choice and a named action each replace one member and keep the others. "Not allowed" for `export` is sent as `{ allow: false }`, and only "As reading" removes it. A looser tag rule is asked first, and a question made on an older body of the role is dropped. The copy takes every member that `roleBodySchema` knows and that governs access (audience, grants, rules, tag rules); with a key missing its button is off, by the same `accessTagUnits` and `accessRuleUnits` the server compares with.
- **`effective.ts` against the server.** Tags are expanded by `rolesOf` with the draft's schema; for a portal role `portalPolicy` runs before `effectivePolicy`, in the server's order. The tests compare with a policy made separately from `expandTagRules`.
- **Missing keys.** Tag rules become words without `access.tags`; a governed rule of a named action is locked without `access.rules`; a key that went off meanwhile is said in words without its key.
- **The 21st tag rule** is refused in words for the role and for the type; changing one of the 20 stays possible. The limit is `TAG_RULES_MAX`, the one the format checks.
- **Done when.** The combinations (81 cases), the unknown keys and 20 rules, the export switch through other edits, the copy with and without each key, and the browser cases each have a test with an assertion that would fail without the behaviour.
- **Files.** No frozen contract file changed, no copied file, no dependency.

Review items (low, not changed, because a change of code would void the proof):

- `TagRules.tsx`, `choose`: when the draft's schema cannot be read (`schemaOf` gives undefined), a looser tag rule is written without the question. No draft was found that causes it, since a formula that cannot be read does not. Refusing or asking in general words would be the safer way.
- `effective.ts`, `openedBy`: a record type the role may create or change but not read is left out, so no question names its fields when a tag rule goes. The role alone sees nothing more, but a member who reads the type through another role may be able to write such a field again.
- Already known and in the draft of TUI02S09, not repeated as findings: the names of people in a kept rule of a named action, and the portal note at an `allow: false` rule.
