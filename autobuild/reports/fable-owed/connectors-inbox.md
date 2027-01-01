# connectors-inbox: stopped early, NOT finished (1 January 2027)

Connector sign-in, inbox, scheduling and knowledge, read on Fable at main 20ffb91152 by a reviewer that did not see the work.
The review was ended by the chain's new bound on the use of Fable, not by a result. Its 13 rows stay on the list
(`autobuild/FABLE_OWED.md`).

- **Verdict so far:** no finding is proven. Two suspicions, neither run nor proven, are with chain E's chain session.
- **Read:** nearly all of what the earlier reading had left: the functions of the connector sign-in, the token store, the
  refresh job and the revoke; the outgoing mail connection and its gate; the send job; the inbox hooks, signals, routes and
  sweep; Calendly's connect flow and hook; the crawl, the extraction, sources and playbooks; the reply options of TUI17.
- **Sound by reading** (weaker than a run): the twelve rows of TOAU, TINB, TSCH and TKNW on the list. TUI17S01 was read and
  not judged.
- **Run:** 10 test files of the connector sign-in, 348 tests, all green. Four planted faults there, four red. Nothing of the
  inbox, scheduling or knowledge was run or planted.
- **Left for the next reader:** the tests and planted faults of all but the connector sign-in; the two suspicions; the
  comparison with the findings lists and the threat model; e-mail fetching, the widget routes and the channel adapters.
