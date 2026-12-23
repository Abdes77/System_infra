# Review of the plan of TUI06

23 December 2026. The spec was reviewed first by an agent that did not see it written (23 findings, all applied).
The plan (first 17 steps, now 21) was then read by three critics, each on opus at high, read-only. One round.

| Critic | Findings | Most important |
| --- | --- | --- |
| Completeness and architecture | 15 | the builder has no undo and cannot restore an own source; the pack state is `ready`; more sources of stop codes; what a failed conversion does |
| Step design | 15 | `created` and `updated` are known only at the end of an import; the cancel test raced with the worker; the browser budget added up to 123 of 120 s |
| Model, effort and cost | 15 | large steps split; Sonnet where the table says so; no full verify by reviewers; a rule for an ambiguous decimal sign |

All were applied but these, decided by the track session:

- The review of S07 (a running import kept in the browser's memory by tenant and user) stays on Opus: chain C runs no
  agent on Fable (CHAIN_C, difference 4). It gets its line in `autobuild/FABLE_OWED.md`.
- S10 stays on Opus: with the shared form rules moved out of `connections.tsx` it works across packages.
- `connectors.oauth` is not seeded: the return address is handled whatever the feature, so the browser test needs no feature.

Left on purpose: no step of kind "harden" (no server surface is added), documents after acceptance (as T12G).
