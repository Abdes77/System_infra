#!/bin/bash
set -eu
repo=$ISO_REPO
bin=/usr/lib/postgresql/16/bin
mount --make-rprivate /
python3 - <<'P'
import fcntl,socket,struct
def attr(t,b): return struct.pack('HH',4+len(b),t)+b+b'\0'*(-len(b)%4)
s=socket.socket(); r=struct.pack('16sh',b'lo',0x1|0x40); fcntl.ioctl(s,0x8914,r)
# A second interface without any way out: with `lo` alone Chromium says navigator.onLine is false.
try:
    body=struct.pack('BxHiII',0,0,0,0,0)+attr(3,b'away0\0')+attr(18,attr(1,b'veth'))
    n=socket.socket(socket.AF_NETLINK,socket.SOCK_RAW,0); n.send(struct.pack('IHHII',16+len(body),16,0x605,1,0)+body)
    e=struct.unpack('i',n.recv(4096)[16:20])[0]
    if e: raise OSError(-e,'no second interface')
    names=[x[1].encode() for x in socket.if_nameindex() if x[1]!='lo']
    for name in names: fcntl.ioctl(s,0x8914,struct.pack('16sh',name,0x1|0x40))
    fcntl.ioctl(s,0x8916,struct.pack('16sHH4s8x',b'away0',2,0,socket.inet_aton('10.99.0.2')))
except OSError as e: print('iso: only lo:',e)
P
# A name is refused at once, as with `lo` alone: nothing listens on this port of the namespace.
mkdir -p "$ISO_DIR"; echo "nameserver 127.0.0.1" > "$ISO_DIR/resolv.conf"; mount --bind "$ISO_DIR/resolv.conf" "$(readlink -f /etc/resolv.conf)"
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
