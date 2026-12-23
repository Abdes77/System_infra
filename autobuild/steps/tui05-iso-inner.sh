#!/bin/bash
set -eu
repo=$ISO_REPO
bin=/usr/lib/postgresql/16/bin
mount --make-rprivate /
python3 - <<'P'
import fcntl,socket,struct
s=socket.socket(); r=struct.pack('16sh',b'lo',0x1|0x40); fcntl.ioctl(s,0x8914,r)
P
rm -rf "$ISO_DIR/up" "$ISO_DIR/work"; mkdir -p "$ISO_DIR/up" "$ISO_DIR/work" "$ISO_DIR/tmp"
mount -t overlay overlay -o "lowerdir=$repo,upperdir=$ISO_DIR/up,workdir=$ISO_DIR/work" $repo
mkdir -p "$ISO_DIR/dottmp" $repo/.tmp; mount --bind "$ISO_DIR/dottmp" $repo/.tmp
data=/var/lib/postgresql/tui05-$ISO_NAME
mount -t tmpfs tmpfs /var/run/postgresql; chown postgres:postgres /var/run/postgresql
rm -rf "$data"; install -d -o postgres -g postgres -m 700 "$data"
cd /
runuser -u postgres -- $bin/initdb -D "$data" -E UTF8 --locale=C.UTF-8 -A scram-sha-256 --auth-local=peer --pwfile=<(echo local) >"$ISO_DIR/initdb.log" 2>&1 || { runuser -u postgres -- $bin/initdb -D "$data" -E UTF8 --locale=C.UTF-8 --auth-local=peer --auth-host=trust >"$ISO_DIR/initdb.log" 2>&1; }
cp /etc/postgresql/16/main/pg_hba.conf "$data/pg_hba.conf"; chown postgres: "$data/pg_hba.conf"
{ grep -hv '^\s*#' /etc/postgresql/16/main/conf.d/*.conf 2>/dev/null || true; echo "unix_socket_directories='/var/run/postgresql'"; } >> "$data/postgresql.conf"
runuser -u postgres -- $bin/pg_ctl -w -D "$data" -l "$data/log" start >/dev/null
cd $repo
node tools/db/setup.mjs >"$ISO_DIR/setup.log" 2>&1
set +e
"$@"; code=$?
cd /; runuser -u postgres -- $bin/pg_ctl -m immediate -D "$data" stop >/dev/null; rm -rf "$data"
exit $code
