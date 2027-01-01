# Keeper repairs 14: the form of the e-mail step's setting

`email-form.patch` adds the setting "Also send to unconfirmed addresses" to the form of the `email` step
and its words to the run history. The editor is not in `main` (track TUI04), so it could not go with the
repair. Apply it with `git apply` once both are in one tree: it was made against
`claude/final-build-tui04-f` at f1a7d77d6 with the step's schema of keeper repairs 14, where
`steps-messages.test.tsx`, `workflow-runs.test.tsx` and the tests of `@erp/workflow` pass.

NOT FROM BLOCKS: the form of a workflow step: it is a part of TUI04's editor, which is no page of blocks.
