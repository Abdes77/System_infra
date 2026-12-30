# regate.sh <step>...: issues the current step again (guard set on the tree of now), then gates the steps given
cd /home/user/System_infra; K2=.tmp/tas1/kept2; rm -rf $K2; mkdir -p $K2; cp autobuild/reports/TAS1S*.md $K2/
git diff --quiet HEAD -- . ':!autobuild/reports' || { echo "tree not clean"; git status --short; exit 1; }
node autobuild/ab.mjs takeover --lean | head -c 300; node autobuild/ab.mjs watchdog trig_01VhiJTG4fk4g3ethYBY4pE9 >/dev/null
node autobuild/ab.mjs next | head -c 120; echo
cp $K2/*.md autobuild/reports/; bash .tmp/tas1/gates.sh "$@"
