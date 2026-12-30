#!/bin/bash
# waitrun.sh <log>: ends when the run ended, or as soon as a file failed
until tail -n 1 "$1" | grep -qE "^exit [0-9]+ in" || grep -qaE '^ *(❯ \||×|FAIL )' "$1"; do sleep 15; done
date -u +%T; tail -n 1 "$1" | cut -c1-200; grep -aE '^ *(❯ \||× |FAIL )' "$1" | sort -u | head -40
