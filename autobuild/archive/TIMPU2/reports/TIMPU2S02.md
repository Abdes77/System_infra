STATUS: BLOCKED

Written by the orchestrator from the builder's own finding (the builder worked in a worktree of its own).

The brief fixes the opening system text byte for byte, and that text holds the word "company". The check
`no-crm-code` refuses the word in a string under `packages/*/src`. The two cannot both hold: keeping the bytes in
`request.ts` fails `pnpm check`, and moving them into a data file only hides them from the check.

What is wrong is the brief, one word: "a person, a company, a booking" must read "a person, a firm, a booking".
Everything else of the step is built and passes its tests.
