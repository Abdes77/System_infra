# TWS3 · the third and last merge of main (after S17, before S13)

autobuild/handoff/TWS3/MERGE1.md holds for this merge too, whole, with these differences. The report is autobuild/reports/TWS3-merge-3.md.

- **What main brings:** TOF1's and TOF3's offers (platform migrations 4240 to 4249, 6190 to 6192, tenant 6192), keepers 78 and 79, and whatever else landed until the commit of MERGE_HEAD. Besides, on top, two commits of documents alone: c2b20d2cd1 (KWS9 part e, NOT MEASURED, recorded as it came out) and 5976d246e6 (TOF3's archive). Nothing of them may be lost.
- **Conflicts seen before:** autobuild/FINDINGS.md, autobuild/kpi.json (KWS9: main's side, order 1616; our KWS11 and KWS12 stay as they are, KWS12 NOT MET), docs/DECISIONS.md, docs/KPI_LOG.md (all rows of both, in time), packages/server/test/sites/door/drivers.ts, tools/contract-frozen.json.
- **Where to look without a conflict:** docs/contracts/tenancy.md (main changed it too: our clause 5.1 with `insertBeacon` and the three named functions stays, with every change of main); packages/server/test/sites/gate.test.ts and procedures/sites.test.ts; tools/kpi/sites/kws9-*.ts against our kws11 and kws12, which share helpers; packages/server/src/jobs (lists of jobs and schedules, our `among`); `tenant 6192_no_jit`, which sets how the database plans: does any of our functions or the restore rule depend on it?
- **The restore rule:** ours is 3818, applied on this machine; do not change it unless main now holds 3817 or 4588.
- `packages/server/test/…tenant_present_offer` giving another answer the second time is the known red F-17 of main (order 1631, repaired by keeper-80): name it, do not repair it.
- **Done when**, in addition: `pnpm test packages/server/test/sites packages/server-admin/test/sites packages/server/test/jobs apps/site tools/kpi/test` passes (leave out a folder that does not exist).
