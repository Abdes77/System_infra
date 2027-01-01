#!/bin/bash
# lane.sh wait: ends when no run of a lane pull request has a job waiting for a machine (or after 90 min).
# lane.sh done <sha>: ends when GitHub's run on the commit has ended, printing what is not green.
R=repos/Abdes77/System_infra
lanewaits() {
  cd /home/user/System_infra
  # Branches of the pull requests in the lane, read from the board; every keeper branch counts too.
  local prs lanes
  prs=$(node autobuild/coord.mjs lane 2>/dev/null | grep -oE 'pull request [0-9]+' | grep -oE '[0-9]+') || { echo "board not read"; return; }
  lanes=$(for n in $prs; do gh api "$R/pulls/$n" --jq 'select(.state=="open")|.head.ref'; done)
  gh api "$R/actions/runs?per_page=60" --jq '.workflow_runs[]|select(.status!="completed" and .event=="pull_request")|[.id,.head_branch]|@tsv' | while IFS=$'\t' read -r id br; do
    if [[ $br == claude/keeper-* ]] || grep -qxF "$br" <<< "$lanes"; then
      gh api "$R/actions/runs/$id/jobs?per_page=60" --jq '.jobs[]|select(.status=="queued" and .name!="verify" and .name!="e2e")|.name' | sed "s|^|$br |"
    fi
  done
}
case $1 in
wait) for i in $(seq 90); do [ -z "$(lanewaits)" ] && { echo clear; exit 0; }; sleep 60; done; echo "still waiting"; exit 1;;
done) for i in $(seq 200); do x=$(gh api "$R/commits/$2/check-runs?per_page=100" --jq '[.check_runs[]|select(.app.slug=="github-actions")]|"\(length) \([.[]|select(.status!="completed")]|length)"'); set -- "$1" "$2"; n=${x% *}; o=${x#* }; [ "${n:-0}" -ge 15 ] && [ "$o" = 0 ] && break; sleep 45; done
  gh api "$R/commits/$2/check-runs?per_page=100" --jq '.check_runs[]|select(.conclusion!="success")|[.name,.status,.conclusion]|@tsv'; echo "ended $x";;
esac
