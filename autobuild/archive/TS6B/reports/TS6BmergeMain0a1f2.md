# TS6B: merge of main 0a1f28e748 (bundle 16: TPO11, repairs 24)

- One conflict, docs/DECISIONS.md: both sides, main's lines first. No migration, no frozen contract, no change of tools/accept/suites.json.
- What main brought in product code: the new package packages/posts-wire-linkedin (wire formats; opens no database, nothing calls it yet), an export of packages/linkedin-restli, and the stand-in mail provider's send time (packages/server/src/adapters/email-provider.ts). Searched for tenant connections, lists of databases, the queue and schedules: none. So there was nothing to repair and no separate review was made.
- `pnpm install --frozen-lockfile`, `pnpm db:migrate`, `pnpm typecheck`, `pnpm lint`, `pnpm check`, `node tools/checks/frozen.mjs --reviewed`: exit 0. No test was run here; GitHub's run in TS6BS15 covers the joined tree.
