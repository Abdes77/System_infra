# Build report (sample)

## In short

- Security: 4 findings, 1 closed by a test, 2 accepted, 1 open (F-02).

## Security findings

From `docs/security/findings.json`. One is open, F-02.

| Finding | Severity | Title | State |
| --- | --- | --- | --- |
| F-01 | high | A session of one host accepted on another | closed by S089 (`proofs/session.txt`) |
| F-02 | medium | Hand-off token valid for too long | open: not closed by S090 |
| F-03 | high | Direct access to sign-in tables | accepted: accepted by the spec: tenancy.md §1, residual risk of the direct auth access |
| F-04 | low | Verbose error text | accepted: low and cosmetic |

## Later section

Nothing else here.
