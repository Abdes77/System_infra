# usage: SIDE_PORT=5435 . /tmp/claude-0/s/794011199913/scratchpad/side-tools/env.sh
: "${SIDE_PORT:?set SIDE_PORT}"; export SIDE_PORT PGPORT=$SIDE_PORT
export NODE_OPTIONS="--require=/tmp/claude-0/s/794011199913/scratchpad/side-tools/port.cjs"
