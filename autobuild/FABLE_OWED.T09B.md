# Fable reviews owed by track T09B

No agent runs on Fable (chain B rules, 17 December 2026; `autobuild/CHAIN.md`, "Fable reviews wait
for the owner"). Each item below ran on Opus at `high` by an agent that did not see the work; the
Fable look is owed. A second look reads the step's brief, the diff of its commits and its review
report, repairs what it finds with a test, and keeps `pnpm verify` green.

- plan review | completeness and architecture critic of the plan (spec: fable high) | `autobuild/archive/T09B/PLAN_REVIEW.md`
- T09BS02 | independent review of what a user is given (the keep rule of `resolveConfig` for views) and who may edit a view (the `views.core` feature rule of `builder.draftApply`) | commits: (filled at closing)
- T09BS04 | independent review of the keep rule and the view expansion end to end (every path by which a view reaches a user or a draft) | commits: (filled at closing)
