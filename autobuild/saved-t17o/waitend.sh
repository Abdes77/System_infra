#!/bin/bash
# waitend.sh <log>: ends when the run ended
until tail -n 1 "$1" | grep -qE "^exit [0-9]+ in"; do sleep 15; done
date -u +%T; tail -n 1 "$1" | cut -c1-200; grep -aE '^ *(❯ \||× |FAIL )' "$1" | sort -u | head -40
