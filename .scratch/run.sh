# part <name> <tail lines> <command...> : runs the command, keeps its output in /tmp/parts/<name>.log
mkdir -p /tmp/parts
SUMMARY=""
part() {
  local name="$1" n="$2"; shift 2
  "$@" > "/tmp/parts/$name.log" 2>&1; local code=$?
  SUMMARY="$SUMMARY\n$name: exit $code"
  if [ "$code" != 0 ] || [ "$n" -gt 0 ]; then
    echo "@@@BEGIN"; echo "----- $name (exit $code) -----"
    grep -v "^migrate: \|^selftest: " "/tmp/parts/$name.log" | sed 's/\x1b\[[0-9;]*m//g' | tail -n "${n/#0/60}"
    echo "@@@END"
  fi
}
finish() { echo "@@@BEGIN"; echo -e "===== SUMMARY$SUMMARY"; echo "@@@END"; exit 0; }
mkdir -p /tmp/shots
cp .scratch/shots.spec.ts e2e/zz-shots.spec.ts
part playwright-install 0 pnpm exec playwright install --with-deps chromium
export E2E_BROWSER=bundled
part shots 25 pnpm test:e2e e2e/zz-shots.spec.ts
echo "@@@BEGIN"
for f in /tmp/shots/*.jpg; do echo "SHOT $(basename $f)"; base64 -w 0 "$f"; echo; done
echo "@@@END"
finish
