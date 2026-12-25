# Tests that fail with split databases on main, without this track

Seen in an unfinished `pnpm test:split` on main b069e2035 (24 December 2026, stopped by a time limit
after 70 minutes), so the list can be incomplete. Read from the code, each assumes one database
(autobuild/FINDINGS.md 192 and 204 record the first five). Not listed, because nothing excuses
them: two cases that missed their time (export-delete, KINB9) and three that were red only because
`erp_test` had not been migrated before the run (migrate.test.ts, k1.test.ts). A name is added
only when the same test is shown red on main. The last one was run red on main 495fd1887 on
25 December 2026: it looks for functions of the tenant schemas in the platform database.

- packages/server/test/health/ready-route.test.ts > gatherReadinessFacts with seams > a queue whose reads never answer is closed at its deadline
- packages/server/test/health/ready-route.test.ts > gatherReadinessFacts with seams > lag is the oldest wait of the client queues and the due pointers; dead jobs are the last hour outside staff
- packages/server/test/health/ready-route.test.ts > gatherReadinessFacts with seams > a rejected queue read gives null for both, logged once and scrubbed, and the queue is closed
- packages/server/test/online/1415_money_default_entity.test.ts > online step 1415_money_default_entity > through runOnline > a run stopped on B resumes after A, finishes B and writes nothing twice
- tools/money/test/default-entities.test.ts > tsx tools/money/default-entities.ts --tenant <id> > runs as a command against the test target for one tenant
- packages/server/test/health/queue-lag.test.ts > GET /api/health/ready and the pointers of the queue > stays 200 with a pointer due tomorrow
- packages/server/test/health/queue-lag.test.ts > GET /api/health/ready and the pointers of the queue > answers 503 queue-lag with a pointer due 11 minutes ago, and 200 once it is planned for later
- packages/server/test/health/queue-lag.test.ts > GET /api/health/ready and the pointers of the queue > stays 200 with a pointer due 9 minutes ago
- packages/server/test/health/queue-lag.test.ts > GET /api/health/ready and the pointers of the queue > answers 503 queue-lag when every send throws for more than ten minutes of claims
- packages/server/test/health/queue-lag.test.ts > GET /api/health/ready and the pointers of the queue > stays 200 with a pointer claimed once and sent
- packages/server/test/isolation/not-compared.test.ts > the tables a fingerprint leaves out > no function erp_client reaches names one of them
