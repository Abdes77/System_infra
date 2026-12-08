# Build report (fixture)

## In short

- Security: 4 findings, 3 closed by a test, 1 accepted, 1 open (F-01).

## Security findings

From `docs/security/findings.json`. One is open, F-01.

| Finding | Severity | Title | State |
| --- | --- | --- | --- |
| F-01 | high | Sign-in tables are open to the client role | open: the owner decided to fix it before launch (docs/HUMAN_TODO.md item 1.1) |
| F-02 | medium | Hand-off token lives too long | closed by T01S03 (`tests/F-02.test.ts`) |
| F-03 | low | Verbose error text | accepted: low and cosmetic |
| F-04 | medium | No body size limit | closed by S090 (`tests/F-04.test.ts`) |
