STATUS: BLOCKED

The step is built and reviewed on the second machine (claude/final-build-tws12-b, 9ac08457f and 0be565838), but the plan protects packages/server/src/sites/host.ts, a file of TWS1, and the step needs one small seam there: `keptSiteHost(hostname)`, which reads the website of a name that is kept already, without asking the database. Without it the numbers of a website would cost one statement more for every made-up host name. The plan has to name this seam or the step has to do without it.
