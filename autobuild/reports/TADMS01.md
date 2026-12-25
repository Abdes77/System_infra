STATUS: BLOCKED

Written by the orchestrator; no agent was started and nothing was built. The step was issued before the plan of 25 December 2026 was in, which puts the free steps first. It needs TADS, which is not in `origin/main`. Its first check says:

    - packages/server/src/advertising/limits/guard-input.ts is not in origin/main: TADS is not merged, or it uses another name (TADMS01)
    - packages/server/src/advertising/limits/guard-input.ts is not in this checkout: merge origin/main first
    - packages/server/src/advertising/wire.ts with WireManager is not in origin/main: TADS is not merged, or it uses another name (TADMS01)
    - packages/server/src/advertising/wire.ts is not in this checkout: merge origin/main first

It is issued again, unchanged, when TADS is in `main`.
