#!/usr/bin/env bash
M=/tmp/claude-0/s/794011199913/scratchpad/merge4
bash $M/checks.sh typecheck lint check frozen validate reset invoicing server2
echo CHAIN END >> $M/results.txt
