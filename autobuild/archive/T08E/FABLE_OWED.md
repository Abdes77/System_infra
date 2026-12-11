# Fable reviews owed by track T08E

No agent runs on Fable until the owner says so (`autobuild/CHAIN.md`, "Fable reviews wait for the
owner", 9 December 2026). Each review below ran on Opus at `high` by an agent that did not see the
work; the Fable second look is owed. T08ES15's three reviews were dropped on gate time-outs (the step
is kept as built, listed as not reviewed); its one real finding was rebuilt and reviewed as T08ES16a.

- T08ES01 | Tables: migrations 0820 to 0824, Drizzle descriptions, row factories, client-role lines | commits: 2a42ae1a 5fe21051
- T08ES02 | The principal of a run, startRun with definitions by hash, usage counts, limit defaults and staff limit keys | commits: 5b6838ff 1bec7c23
- T08ES03 | The step job workflows.step: advanceRun and inCommit, runner registry, plans, templates, failures, pause, cancel, retry, the K1 world | commits: 3dbdb6c6 92f8e4a3
- T08ES04 | Record steps condition, createRecord and updateRecord, exactly once under crashes (KW3) | commits: d1f2c542 053633aa
- T08ES05 | Record triggers workflows.trigger, chain depth with commandIdOf, KW5 statement count | commits: d241539c 21354e2a
- T08ES06 | Steps wait, notify and email; the three notification kinds | commits: ea8835de e91501ec
- T08ES07 | Approvals, the engine: the approval step, decideApproval, workflows.escalate | commits: b07bfd0b 9654afc3
- T08ES19 | Approvals, the API: approvals.list, get, decide, me.get approvals, isolation inputs, K1 case 6 | commits: 2405e5af 93f5c7a7
- T08ES08 | Connector steps through callConnector, push through the gate, no credential in any output | commits: acebd1f4 df103b35
- T08ES09 | Schedules: workflows.arm and workflows.fire over workflow_schedules, fake-clock test | commits: 91151abc d0c7943d
- T08ES10 | Incoming calls: the ported signature and POST /api/hooks/:hookId, K1 cases 7 and 8 | commits: d3c11a6b b3f96326
- T08ES20 | Incoming calls: the procedures workflowHooks.list, create, rotate, remove | commits: 69703e2d 4ce0cfca
- T08ES11 | Run procedures workflows.list, runs, runGet, cancel, retry, start; procedure cases 6 to 10; K1 case 5 | commits: 8a4b9d11 95d69993
- T08ES21 | Integrate: the engine run together, combined diff reviewed, seams fixed, later briefs checked | commits: e8a41ef6 09966c29
- T08ES13 | Retention: the daily job workflows.cleanup, with the definition race closed | commits: 23f476a2 083eb09d
- T08ES18 | Open points of T08C: author rights of runAs trigger, hidden trigger fields and value keys at publish, staff paths | commits: b5403604 141145e9
- T08ES14 | Leak, latency and the whole flow at API level: KW2, KW4 and the end-to-end proof; suite readings | commits: de14d751 6a25cee3
- T08ES15 | Harden: every case of design section 5 for T08E, effects, threat model, findings, verify time, the engine read end to end | commits: 5eec2b0b 542d2cb1
- T08ES16a | Repair: a preview as roles never starts a run (workflows.start answers FORBIDDEN, configuration contract 8.3) | commits: 8d827722 4bd02b3d
- T08ES18b | Open point 3 of T08C closed: template upgrades and upgrades.rollback run the workflow checks against what each workflow ran as before (F-19 fixed) | commits: 4dc4d04c 3df531bc
