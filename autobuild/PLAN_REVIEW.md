# T19A plan: answers to the validator's warnings

- "no step of kind harden": the spec's step outline has none. The security pass is done step by
  step: T19AS02, T19AS06, T19AS08, T19AS09 and T19AS10 each get an independent review on opus at
  high (design section 5, "What the independent reviewer must examine"), and T19AS11 (integrate)
  closes what those reviews left open with tests.
- "the last step should be kind accept": the run's instructions put the acceptance run (T19AS12,
  kind accept) before the documents (T19AS13, kind docs), as `autobuild/CHAIN.md` rule 4 and the
  spec's outline order them; T19AS13 changes no code (all of `packages`, `apps`, `tools`,
  `templates` protected) and is reviewed.
