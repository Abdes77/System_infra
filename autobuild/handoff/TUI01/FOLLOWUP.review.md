# Two follow-ups for bundle 24: what was read independently, and what came of it

Asked for by the reader of bundle 23, built on e54613e700. Read by somebody who had not seen the work.
Verdict: holds with repairs. No open redirect, no session joined with another person's, no button that
stays disabled.

1. `picker.tsx`: the company's own sign-in asks the hand-off anew at the press and takes along only the
   note of that answer. No history entry keeps the note.
2. `settings.network.tsx`: no button that signs out beside the window to sign in again. Support has a
   sentence of its own, because it has no such window.

| Finding | Came to |
| --- | --- |
| Without an answer to the second asking the button was gone; an invited person had nothing left to press | Repaired: the way to the company's page is open all the same, without the note. Three tests |
| The sentence of the network page named no next step | Repaired |
| The platform's session ended before the press: a bare sign-in page, without workspace and wanted page | Left. The wanted page may belong to another person by then; rare, because the tab reads the session at focus |
| Somebody else signed in in another tab just before the press | Left: the same as the list of workspaces beside it |
| The pressed button is disabled and can lose the keyboard's place | Left: as the list beside it; open, low |
| A second press while the page leaves asks again | Left: harmless |

Not checked: a real company sign-in followed by a sign-out; the real window over the network page (its
test does not mount it).
