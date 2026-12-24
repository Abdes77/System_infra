f='autobuild/steps/TIMPU1S16.md'; t=open(f).read()
a="**3. An e-mail's two bodies.**"
assert t.count(a)==1
t=t.replace(a,"""**2b. Only what is hidden for certain is left out** (chain session, 24 December 2026). Losing text a person can see is a fault too. Text that TIMPU1S12 leaves out although the reader cannot be sure is given in the way of 2 (marked lines, `hidden_unsure`): text without a stated colour on a black background, and every other such case, in HTML, Word and PDF:
go through the lines `- TIMPU1S12` of docs/DECISIONS.md ("left out although seen", "hides all the same") and list each in the report as certain or not. A case of harden.test.ts that expects such text to be left out now expects the mark; the report names each. In no case does it become ordinary text.
**A dense PDF page.** Measure 240,000 glyphs over 2,000 shapes, and 20,000 colours over 60,000 shapes, again after the work (5 s and 3.2 s before). When telling hidden text by drawing would pass a share of the page's time (chosen, written down, so that a machine half as fast still ends in time), the page is not `page_unread`: its text is given as marked lines with `hidden_unsure` and the `detail` `page too dense to check for hidden text`; no table comes from it. No limit is raised.

"""+a)
b="- compare with the installed Chromium"
assert t.count(b)==1
t=t.replace(b,"- cases for 2b: each kind of unsure text marked in each format, and a dense page (made in the test, small enough for the time budget: the share can be given to the function under test) marked and not unread\n"+b)
open(f,'w').write(t)
