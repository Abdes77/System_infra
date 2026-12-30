#!/bin/bash
# The gate of ab.mjs until it has a result.
cd /home/user/System_infra
while :; do
  O=$(node autobuild/ab.mjs gate --wait 900)
  grep -q '"result": "running"' <<< "$O" || { echo "$O" | cut -c1-3000; exit 0; }
done
