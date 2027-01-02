# TWS2: review of the plan (2 January 2027)

By an agent (opus, high) that did not write it, on 08afe2ae3f, by reading the code; nothing was run. 15 findings, 10 MUST, all accepted. The order of the steps holds.

| # | Weight | Where | Decided |
| --- | --- | --- | --- |
| 1, 2 | MUST | S02, S03 | A visitor's booking had no command, so a repeat after a cancel booked again and a booking could stand without a lead. The entry's id is now the command; a replay reads the entry first; the job finds by command and looks at failed entries too |
| 3, 4 | MUST | S01, S02 | One address could use up a site's day. Ceilings by address, network and person come before the site's |
| 5 | MUST | S06 | The link: booking id and HMAC, a cancel function of its own, the key in the worker; departs from Q45.205 |
| 6 | MUST | S03 | The jobs run with the key off, in `restricted` and `shut`, and without a binding |
| 7 | MUST | S02 | The hash leaves through no API |
| 8 | MUST | S02 | The record store's own audit row and history are the named exception |
| 9 | MUST | S02 | The outcome may be this same entry's |
| 10 | MUST | S01 | A token for each site; cancelling needs the booking's id |
| 11 | SHOULD | S02 | The door counts sendings, `countDoor` counts bookings |
| 12 | SHOULD | S01, S04 | A plain ticket for another rule |
| 13 | SHOULD | S02 | Refusals that are thrown |
| 14 | SHOULD | S03 | Taking back by a join on the holds, no walk |
| 15 | SHOULD | S06 | The mailbox normalised, counted once a booking |

Of the chain session (13:44 UTC): a suspect attempt is stored for the company and answered with phone and e-mail; the 30 a day is a setting, and the company is told once a day.
