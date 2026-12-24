# Merge 3 rehearsed (66b1b5be3 + 6694df5e0). STATE 24 Dec 16:31 UTC
- `bash M/repeat.sh 6694df5e0` in a clean checkout (its .env.test may differ): merge, resolve.py, after.py, pnpm install, contract:record, frozen; stops before the commit. Tried on a newer head too (crm-template.test.ts and state.json changed, one DECISIONS line more).
- `python3 M/proof.py HEAD MERGE_HEAD`: every line of both sides; what it prints is explained: ab.mjs files ours, kpi.json theirs, counts, titles, contract hashes, one CONTRACT line made a change record, the two part-15 tests moved to part-15-tax.test.ts.
- silent conflict: crm-template.test.ts asked a field for the new optional column service_place (after.py).
- resolved files: M/resolved/. Patches: M/patches.sh; only tools/contract-frozen.json conflicts (08, 06, 10).
- PR 201 (tax repair, head 26a3e26ae) is open: neither in 6694df5e0 nor in origin/main 0255113b2.
- done: typecheck 0, lint 0, `pnpm check`: all single checks ok, stopped in its last part (selftest) on order.
- open: M/checks.sh check reset upgrade db permissions records server1 server2 config restore tools more (logs l-*.log, results.txt); waits for the coordinator's word.
