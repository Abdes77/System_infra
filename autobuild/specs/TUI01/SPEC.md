# TUI01: the shared shell, then signing in and one's own account

Part 59, priority 1. Written by the chain session on 23 December 2026; the first step compares it with
the code and corrects it. It wins over the first cut where they differ.

Sources, in this order: the owner's words in `docs/REQUIREMENTS.md` sections 4.1, 21 and 23;
`autobuild/designs/vanyre/BRIEF.md` (his design decisions, colours, the navigation rules of its section 6,
the list of approved mock-ups) and its mock-ups `Shell*`, `Nav*`, `LeadsMobile`, `SignIn`, `DesignClient`,
`Components`; `docs/design/part-59-screens-first-cut.md`, section "TUI01"; `docs/design/part-58.md` 14.5
(on `claude/part-58-design` until it is in main). Part of the brief is built already (tracks TDSN and
others): find out what stands in main, extend it, build nothing twice.

## A. The shell, landed first as a pull request of its own

Every other screen track builds on it: small, quick, no feature of a module in it.

| Id | Requirement |
| --- | --- |
| QU01.1 | Frame and navigation as the mock-ups show them: dark side menu and bottom bar, chosen apart for desktop and phone, a workspace default and the member's own choice (brief, section 6); page tabs; right-to-left. |
| QU01.2 | The entries of the menu, the user menu and Settings are a list a module adds one line to: key, label from the catalog, route or page, feature key, right, order. An entry without the right is not there. Two modules never edit the same line. |
| QU01.3 | After sign-in a user lands on **Today**: a page of blocks from his role's app (section 4.1) or his own setting (section 21, TUP1 builds that setting), with the Ask button as on every page. A new workspace has a sensible Today without anybody building it. |
| QU01.4 | A module that is not in the company's plan stands in the menu with a lock. Opening it says what it does and what it costs to add (plan data, never a fixed price) and, for whoever may buy, leads to the plan page. Showing it locked or hiding it is one setting, so that it can be tested later. |
| QU01.5 | A small number at a menu item, given by the module through one interface and read with data that is loaded anyway (no request per item), with a text for screen readers. |
| QU01.6 | On the phone the main button of a page stands above the bottom bar, with the safe area, as one part of the shell. |
| QU01.7 | A block on Today can carry a filter in its settings ("waiting for you"). |
| QU01.8 | The menu, the lock and the numbers come from the server's answer for this member: the screen computes no right, and a page opened by its address checks again. The K6 limits (first load) hold; the shell's code grows by what it needs only. |

Its closing: verify, the whole browser suite, a11y at desktop and phone width in English and `ar-XB`, K1, K2
(what a locked module shows must not name records or counts), K6, pictures of each state for the owner's
page. An independent review; on Fable, because it decides what a user sees of what he may not use.

## B. Signing in and one's own account

The eleven steps of the first cut, on their procedures in main. Every change that touches sign-in code (not
only its screen) has its independent review on Fable. No message tells a stranger whether an address has
an account.

## Out of scope

Company sign-on (TUI03), the staff console as an app (TUI22), the look of modules' own pages, the member's own
order of the menu (TUP1 of part 47: leave it one place to plug in).
