# The first load of the client: two independent readings (30 December 2026)

By one agent (opus) that did not build it. This file is the builder's record of its two reports.

**First reading, on cf0c21c16a: repairs needed.** (1) The plain message stood behind an open drawer and was hidden from screen readers. (2) The refresh
prompt also came without a network. (3) A message repeated within half a second was put off again and again. (4) It ran out in a hidden tab.
(5) The live region came only with the first message. (6) Dismissing while the library loads, and a sign-in while the code that prints loads, had no test.
(7) `THIRD_PARTY.md` named the wrong file. All repaired in 889e4588bb and 0683d5ca46, each with a test that fails without its repair, but (7).

**Second reading, on 0683d5ca46: approve.** Four low remarks. Three closed in 5354c6a77c: a time limit for the health request; a test of the second try
at the file; a test of a sign-in while the PDF is made. Left: between 384 and 768 px the plain message stands at the end edge, where the library centres it.
The commit 5354c6a77c itself (these repairs and the longer wait in `e2e/pwa/pwa.spec.ts`) was not read by the agent.

Not checked by anyone: Firefox and Safari (whether they ask again for a file that failed once), a real screen reader, a real release under a running page.
