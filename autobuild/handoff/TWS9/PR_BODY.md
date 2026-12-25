**What it adds.** A tenant connects its own Stripe account and takes payments from its own customers: connecting and disconnecting, a pay address on the tenant's host, Stripe's events, a job that asks again about lost ones, refunds, disputes, and accepting a sum that differs. The platform takes no fee and stores no card data.

**What changes for people using the app.** Nothing yet. `payments.tenant` is off, no module takes a payment, and no payment can start until TWS1 provides the lookup of a site's address. No screens are in it.

**It carries TWS18's steps up to S10 and lands after TWS18.** The branch holds TWS18's history up to 6c3259f7: the door of the public sites (`packages/server/src/sites/door`), the pictures code, its pins and migration 4578. TWS18 has rebuilt that door since, so this pull request lands after TWS18, and the merge at the head takes the door of `main` whole.

**Readings** (25 December 2026, with `main` f4948a84c). `pnpm verify` exit 0 (112,224 passed); `pnpm test:e2e` 209 passed; K1 0 leaks in 3,924 cases, missed on time (273 s of 240), complete run passed; K2 24,131 of 24,131; KWS20 (1,000 payment histories with killed processes) no wrong result; K3 to K7 met.

**Not met or not verified.** Nothing ran against a real Stripe account. A refund asked for before a workspace is closed is never sent today (finding TWS9-F1; follow-up planned). A first refund made in Stripe's dashboard, or a dispute, on a payment older than three days stays unknown if it came while the workspace was closed. Until TWS9-F1, payment events of a workspace that is not active are ignored; a late payment, a dispute or a returned refund of a closed company is then seen only by the next look, and looks run again only once the workspace is open. KWS20 is not in the acceptance run yet.

**What the owner must do before switching it on.** `docs/HUMAN_TODO.md`, 12.TWS9-1: switch on Stripe Connect, add the webhook, set the two variables, have the live check run; and close or delete no workspace with payments until the follow-up of TWS9-F1 is in.

**Deploy.** No variable needed to start, no start-up check. Additive migrations: platform 4530 and 4578 (4578 comes with TWS18), tenant 4531 to 4533.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01LiNex29E9YYkSwm26X4Rtu
