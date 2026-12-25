# TPO12 waits

Since 2026-12-25, 14:55 UTC. All 14 steps are built and reviewed; the run is archived (`autobuild/archive/TPO12/`).

- **Waits for:** TPO9 in `main`. It is part of pull request 250 (bundle E1 of chain E), the third in the lane at that time. Before it lands, a pull request of TPO12 would carry TPO9's commits.
- **Then:** `CHAIN.md`, step 6 b to e: merge `main` (`git merge -X no-renames`, take its `autobuild/archive/TPO9` whole), `pnpm verify`, `pnpm test:e2e`, the draft pull request, "ready". Delete this file.
