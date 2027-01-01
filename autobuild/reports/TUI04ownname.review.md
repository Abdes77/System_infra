# Independent review: a member's own name, asked once (TUI04, for bundle 24)

1 January 2027, a Claude session (Fable) that did not see the work, over `c80a55e6a6..d38ce3eff4`, by reading only. Verdict: **sound, no blocker**. Who may call, "only while empty" in the write, the refusals of a name, the audit row, the wall of the personal layer, both migrations and the two contract edits (`docs/contracts/tenancy.md` 1.3, one line in `packages/db/test/contract/client-role.allow.json`) hold; no test was weakened.

| Finding | Severity | What was done |
| --- | --- | --- |
| "Later" means "not again here", and the line did not say so | medium | the help text says it |
| between the question who is signed in and the save somebody else could sign in in another tab | low | both calls carry the id of the person asked; the server refuses another one |
| the text said the name is written last; the audit row comes after it | low | the two sentences are corrected |
| this file did not exist yet | low | written |
| a new server on a database without migration 5941 asks nobody and logs a line at each `me.get` of a member without a name | low | kept: a release migrates first |

Cases it found without a test, added: "Later" in another workspace, a read that fails, a workspace that takes no changes, another person in the other tab. Left as unit cases: an API key and a visitor of the portal. Not run by the reader: any suite.

The same reader read the repairs (`fe905e4c98`): still sound, every repair holds, no test weakened. Still without a test: the line's part of the app that fails to load (the page is then drawn without the line). Its one further remark, the line staying with the first person's text for a second person, does not arise: `AppRuntime` around it is keyed by the user.
